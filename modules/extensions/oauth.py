# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The gateway as an OAuth 2.1 authorization server for MCP clients and agent apps; people sign in through SSO."""

import base64
import hashlib
import hmac
import json
import re
import secrets
import time
import urllib.parse
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from limits import RateLimitItemPerMinute
from pydantic import Field

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import console_url
from contextgw.core.model import ContextgwError, Principal
from contextgw.extensions import sso
from contextgw.guardrails import identity
from contextgw.providers.users import table
from contextgw.services.context import Context, operation

CODE_SECONDS = 60
ACCESS_SECONDS = 3600
REFRESH_SECONDS = 30 * 86400
REQUEST_SECONDS = 600
MAX_CLIENTS = 500
SCOPES = list(sso.USER_SCOPES)
DEFAULT_SCOPES = ["cx:search"]  # what an app gets when it names no scope: the least
UNUSED_DAYS = 7  # an app that never asked for a token is dropped after this
REGISTER_PER_DAY = 100  # new apps a gateway takes in a day
GRACE_SECONDS = 20  # a refresh token used twice this close together is a retry, not a leak
CONSENT_DAYS = 90
SWEEP_SECONDS = 300
CHALLENGE = re.compile(r"[A-Za-z0-9_\-]{43,128}")
CORS = {"Access-Control-Allow-Origin": "*"}  # browser-based MCP clients read the metadata and use these endpoints
LOOPBACK = {"127.0.0.1", "localhost", "::1", "[::1]"}
DEVICE = "urn:ietf:params:oauth:grant-type:device_code"
DEVICE_SECONDS = 600
DEVICE_INTERVAL = 5
BUILTIN = {"cx-cli": {"name": "cx command line", "redirect_uris": [], "device": True}}  # no registration needed
LETTERS = "BCDFGHJKLMNPQRSTVWXZ"  # no vowels, so a code never spells a word


def redirect_ok(uri: str) -> bool:
    """A redirect URI a client may register: https, or http on the loopback (RFC 8252); never a fragment."""
    parts = urllib.parse.urlsplit(uri)
    if parts.fragment or not parts.hostname or parts.username or parts.password:
        return False
    return parts.scheme == "https" or (parts.scheme == "http" and parts.hostname in LOOPBACK)


def redirect_matches(registered: list[str], uri: str) -> bool:
    """Exactly a registered URI; on the loopback the port may differ, since native apps pick one at random."""
    if uri in registered:
        return True
    want = urllib.parse.urlsplit(uri)
    if want.scheme != "http" or want.hostname not in LOOPBACK:
        return False
    for known in registered:
        have = urllib.parse.urlsplit(known)
        if (have.scheme, have.hostname, have.path, have.query) == (want.scheme, want.hostname, want.path, want.query):
            return True
    return False


def error(code: str, description: str, status: int = 400) -> JSONResponse:
    return JSONResponse({"error": code, "error_description": description}, status_code=status,
                        headers={**CORS, "Cache-Control": "no-store"})


def digest(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def pkce(verifier: str, challenge: str) -> bool:
    computed = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return hmac.compare_digest(computed, challenge)


_swept = [0.0]


def mount(app: FastAPI, ctx: Context, P) -> None:
    """The authorization server's endpoints. They sit beside the console's, which signs the person in."""
    cfg = ctx.cfg
    clients, codes, refresh = table(cfg, "oauth_clients"), table(cfg, "oauth_codes"), table(cfg, "oauth_refresh")
    users, devices = table(cfg, "users"), table(cfg, "oauth_devices")
    consents = table(cfg, "oauth_consents")

    def record(op: str, who: str | None, client: str = "", scope: list[str] | None = None, error: str | None = None,
               consent: str | None = None) -> None:
        """One audit line for an OAuth step the operations do not cover, with the app, scopes and consent."""
        extra = {k: v for k, v in {"client_id": client, "scopes": scope, "consent": consent}.items() if v}
        ctx._audit("req_oauth", Principal(who or "unknown", kind="oauth"), op, [], error=error, extra=extra)

    async def json_body(r: Request) -> dict:
        try:
            body = json.loads(await r.body() or b"{}")
        except ValueError:
            return {}
        return body if isinstance(body, dict) else {}

    def sweep() -> None:
        """Expired refresh tokens and used markers are dropped, at most every few minutes."""
        now = time.time()
        if now - _swept[0] < SWEEP_SECONDS:
            return
        _swept[0] = now
        for key, entry in list(refresh.all().items()):
            if entry.get("expires_at", 0) < now:
                refresh.take(key)

    def client_of(client_id: str) -> dict | None:
        return BUILTIN.get(client_id) or (clients.get(client_id) if client_id else None)

    def base(r: Request) -> str:
        return (cfg.resource or str(r.base_url)).rstrip("/")

    def limited(r: Request, key: str, per_minute: int) -> bool:
        host = r.client.host if r.client else "unknown"
        return not ctx.limiter.sliding.hit(RateLimitItemPerMinute(per_minute), f"contextgw-oauth-{key}", host)

    def preflight(methods: str):
        return Response(status_code=204, headers={**CORS, "Access-Control-Allow-Methods": methods,
                                                  "Access-Control-Allow-Headers": "content-type, authorization",
                                                  "Access-Control-Max-Age": "86400"})

    # Discovery and registration

    @app.get("/.well-known/oauth-authorization-server", include_in_schema=False)
    @app.get("/.well-known/oauth-authorization-server/{path:path}", include_in_schema=False)
    def metadata(r: Request, path: str = ""):
        root = base(r)
        return JSONResponse({
            "issuer": root, "authorization_endpoint": f"{root}/cx/v1/oauth/authorize",
            "token_endpoint": f"{root}/oauth/token",
            "registration_endpoint": f"{root}/oauth/register", "revocation_endpoint": f"{root}/oauth/revoke",
            "device_authorization_endpoint": f"{root}/oauth/device_authorization",
            "jwks_uri": f"{root}/.well-known/jwks.json", "authorization_response_iss_parameter_supported": True,
            "response_types_supported": ["code"],
            "grant_types_supported": ["authorization_code", "refresh_token", DEVICE],
            "code_challenge_methods_supported": ["S256"], "token_endpoint_auth_methods_supported": ["none"],
            "scopes_supported": SCOPES}, headers=CORS)

    @app.options("/.well-known/oauth-authorization-server", include_in_schema=False)
    @app.options("/oauth/register", include_in_schema=False)
    @app.options("/oauth/token", include_in_schema=False)
    @app.options("/oauth/revoke", include_in_schema=False)
    @app.options("/oauth/device_authorization", include_in_schema=False)
    def options():
        return preflight("GET, POST, OPTIONS")

    @app.post("/oauth/register", include_in_schema=False)
    async def register(r: Request):
        if limited(r, "register", 10):
            return error("temporarily_unavailable", "too many registrations from this address", 429)
        try:
            body = json.loads(await r.body() or b"{}")
        except ValueError:
            return error("invalid_client_metadata", "the body is not JSON")
        uris = body.get("redirect_uris") if isinstance(body, dict) else None
        name = str(body.get("client_name") or "").strip()[:100] if isinstance(body, dict) else ""
        if not isinstance(uris, list) or not 0 < len(uris) <= 5 or not all(isinstance(u, str) and redirect_ok(u)
                                                                            for u in uris):
            return error("invalid_redirect_uri", "give up to five https or loopback http redirect_uris, no fragments")
        if body.get("token_endpoint_auth_method", "none") != "none":
            return error("invalid_client_metadata", "only public clients (token_endpoint_auth_method none) with PKCE")
        now = int(time.time())
        for known_id, known in list(clients.all().items()):  # apps nobody ever signed in through make room
            if known.get("last_used_at") is None and known["created_at"] < now - UNUSED_DAYS * 86400:
                clients.take(known_id)
        kept = clients.all().values()
        if len(kept) >= MAX_CLIENTS or sum(1 for c in kept if c["created_at"] > now - 86400) >= REGISTER_PER_DAY:
            return error("temporarily_unavailable", "this gateway has registered as many apps as it takes", 503)
        client_id = "client_" + secrets.token_urlsafe(16)
        clients.put(client_id, {"name": name or "An app", "redirect_uris": uris, "created_at": now,
                                "last_used_at": None})
        record("oauth_register", f"client:{client_id}", client_id)
        return JSONResponse({"client_id": client_id, "client_id_issued_at": int(time.time()), "client_name": name,
                             "redirect_uris": uris, "grant_types": ["authorization_code", "refresh_token"],
                             "response_types": ["code"], "token_endpoint_auth_method": "none"},
                            status_code=201, headers={**CORS, "Cache-Control": "no-store"})

    # Authorization: the person signs in (SSO), then agrees on a consent screen

    def stop(reason: str) -> RedirectResponse:
        return RedirectResponse(f"{console_url(cfg, 'denied')}?reason={reason}", status_code=303)

    def back(uri: str, **query) -> str:
        parts = urllib.parse.urlsplit(uri)
        kept = dict(urllib.parse.parse_qsl(parts.query))
        joined = urllib.parse.urlencode({**kept, **{k: v for k, v in query.items() if v}})
        return urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, joined, ""))

    @app.get("/cx/v1/oauth/authorize", include_in_schema=False)
    def authorize(r: Request, response_type: str = "", client_id: str = "", redirect_uri: str = "", scope: str = "",
                  state: str = "", code_challenge: str = "", code_challenge_method: str = ""):
        known = client_of(client_id)
        if not known or not redirect_matches(known["redirect_uris"], redirect_uri):
            return stop("oauth-client")  # never sent on to a redirect URI that was not registered
        issuer = base(r)
        if response_type != "code":
            return RedirectResponse(back(redirect_uri, error="unsupported_response_type", state=state, iss=issuer),
                                    status_code=303)
        if code_challenge_method != "S256" or not CHALLENGE.fullmatch(code_challenge):
            return RedirectResponse(back(redirect_uri, error="invalid_request", state=state, iss=issuer,
                                         error_description="PKCE with S256 is required"), status_code=303)
        wanted = scope.split() or DEFAULT_SCOPES
        if not set(wanted) <= set(SCOPES):
            return RedirectResponse(back(redirect_uri, error="invalid_scope", state=state, iss=issuer),
                                    status_code=303)
        found = sso.signed_in(cfg, r)
        if not found:
            query = urllib.parse.urlencode({"response_type": response_type, "client_id": client_id,
                                            "redirect_uri": redirect_uri, "scope": scope, "state": state,
                                            "code_challenge": code_challenge, "code_challenge_method": "S256"})
            here = urllib.parse.quote(f"/cx/v1/oauth/authorize?{query}", safe="")
            return RedirectResponse(f"{console_url(cfg, 'login')}?next={here}", status_code=303)
        pending = sso.seal(cfg, {"client": client_id, "redirect": redirect_uri, "scope": wanted, "state": state,
                                 "challenge": code_challenge, "user": found[1]["user"],
                                 "exp": time.time() + REQUEST_SECONDS})
        asking = urllib.parse.quote(pending, safe="")
        return RedirectResponse(f"{console_url(cfg, 'authorize')}?request={asking}", status_code=303)

    def pending_for(r: Request, token: str):
        found, asked = sso.signed_in(cfg, r), sso.unseal(cfg, token)
        if not found or not asked or asked.get("user") != found[1]["user"]:
            return None, None
        return found, asked

    @app.get("/cx/v1/console/authorize", include_in_schema=False)
    def consent_details(r: Request, request: str = ""):
        found, asked = pending_for(r, request)
        known = client_of(asked["client"]) if asked else None
        if not found or not known:
            return JSONResponse({"detail": "this request has expired; start again from the app"}, status_code=400)
        return {"client_name": known["name"], "redirect_host": urllib.parse.urlsplit(asked["redirect"]).netloc,
                "scopes": asked["scope"], "person": found[1].get("email") or found[0].agent,
                "verified": asked["client"] in BUILTIN, "registered_at": known.get("created_at")}

    @app.post("/cx/v1/console/authorize", include_in_schema=False)
    async def consent(r: Request):
        if "x-cx-console" not in r.headers:
            return JSONResponse({"detail": "not from the console"}, status_code=403)
        body = await json_body(r)
        found, asked = pending_for(r, str(body.get("request", "")))
        known = client_of(asked["client"]) if asked else None
        if not found or not known:
            return JSONResponse({"detail": "this request has expired; start again from the app"}, status_code=400)
        who, issuer = found[1].get("email") or found[0].agent, base(r)
        if body.get("decision") != "allow":
            record("oauth_consent", who, asked["client"], asked["scope"], error="denied")
            return {"redirect": back(asked["redirect"], error="access_denied", state=asked["state"], iss=issuer)}
        chosen = body.get("scopes", asked["scope"])  # the person may allow fewer scopes than the app asked for
        if not isinstance(chosen, list) or not chosen or not set(chosen) <= set(asked["scope"]):
            return JSONResponse({"detail": "choose at least one of the scopes the app asked for"}, status_code=400)
        chosen = [s for s in asked["scope"] if s in chosen]
        now = int(time.time())
        grant = f"{asked['user']}:{asked['client']}"
        consents.put(grant, {"user": asked["user"], "client": asked["client"], "scope": chosen, "granted_at": now,
                             "expires_at": now + CONSENT_DAYS * 86400})
        record("oauth_consent", who, asked["client"], chosen, consent=grant)
        code = secrets.token_urlsafe(32)
        codes.put(digest(code), {"client": asked["client"], "redirect": asked["redirect"],
                                 "challenge": asked["challenge"], "scope": chosen, "user": asked["user"],
                                 "expires_at": time.time() + CODE_SECONDS})
        return {"redirect": back(asked["redirect"], code=code, state=asked["state"], iss=issuer)}

    # Tokens

    def person_of(uid: str) -> dict | None:
        person = users.get(uid)
        return person if person and person.get("status") == "active" else None

    def tokens_for(uid: str, person: dict, client: str, scopes: list[str], family: str) -> dict:
        subject = person.get("subject") or person.get("email") or person["sub"]
        access, _ = identity.issue(
            Path(cfg.jwks).parent, subject, groups=[g.removeprefix("group:") for g in person.get("roles", [])],
            aud=cfg.audience, iss=cfg.issuer, ttl=ACCESS_SECONDS, scopes=scopes, reg=identity.registry(cfg),
            extra={"kind": "oauth", "user": uid, "client": client, "family": family, "role": "user"},
            org=person.get("org"))  # a tenant's person acts inside their own organization
        renewal = secrets.token_urlsafe(32)
        refresh.put(digest(renewal), {"client": client, "user": uid, "scope": scopes, "family": family,
                                      "expires_at": time.time() + REFRESH_SECONDS})
        return {"access_token": access, "token_type": "Bearer", "expires_in": ACCESS_SECONDS,
                "refresh_token": renewal, "scope": " ".join(scopes)}

    def end_family(family: str) -> None:
        registry = identity.registry(cfg)
        for jti, entry in registry.all().items():
            if entry.get("family") == family and not entry["revoked_at"]:
                identity.revoke(registry, jti)
        for key, entry in refresh.all().items():
            if entry.get("family") == family:
                refresh.take(key)

    # The device flow (RFC 8628): a command line shows a code, and the person approves it in the browser

    def user_code() -> str:
        letters = [secrets.choice(LETTERS) for _ in range(8)]
        return "".join(letters[:4]) + "-" + "".join(letters[4:])

    @app.post("/oauth/device_authorization", include_in_schema=False)
    async def device_authorization(r: Request):
        if limited(r, "device", 20):
            return error("temporarily_unavailable", "too many requests from this address", 429)
        form = {k: v[0] for k, v in urllib.parse.parse_qs((await r.body()).decode(errors="replace")).items()}
        known = client_of(form.get("client_id", ""))
        if not known or not known.get("device"):
            return error("invalid_client", "this client cannot use a device code", 401)
        wanted = form.get("scope", "").split() or DEFAULT_SCOPES
        if not set(wanted) <= set(SCOPES):
            return error("invalid_scope", "ask for cx:search, cx:read or cx:write")
        for key, entry in list(devices.all().items()):  # codes nobody answered are dropped as new ones are made
            if entry["expires_at"] < time.time():
                devices.take(key)
        device, shown = secrets.token_urlsafe(32), user_code()
        until = time.time() + DEVICE_SECONDS
        devices.put(digest(device), {"client": form["client_id"], "scope": wanted, "status": "pending",
                                     "user_code": shown, "expires_at": until, "last_poll": 0})
        devices.put("code:" + shown.replace("-", ""), {"device": digest(device), "expires_at": until})
        page = base(r) + console_url(cfg, "device")
        return JSONResponse({"device_code": device, "user_code": shown, "verification_uri": page,
                             "verification_uri_complete": f"{page}?user_code={shown}",
                             "expires_in": DEVICE_SECONDS, "interval": DEVICE_INTERVAL},
                            headers={**CORS, "Cache-Control": "no-store"})

    def device_of(shown: str):
        found = devices.get("code:" + shown.upper().replace("-", "").replace(" ", ""))
        entry = devices.get(found["device"]) if found and found["expires_at"] > time.time() else None
        return (found["device"], entry) if entry and entry["status"] == "pending" else (None, None)

    @app.get("/cx/v1/console/device", include_in_schema=False)
    def device_details(r: Request, user_code: str = ""):
        if limited(r, "device-verify", 10):
            return JSONResponse({"detail": "too many codes tried; wait a minute"}, status_code=429)
        found, (_, entry) = sso.signed_in(cfg, r), device_of(user_code)
        if not found or not entry:
            return JSONResponse({"detail": "that code is wrong or has expired; run the command again"}, status_code=400)
        return {"client_name": client_of(entry["client"])["name"], "scopes": entry["scope"],
                "person": found[1].get("email") or found[0].agent}

    @app.post("/cx/v1/console/device", include_in_schema=False)
    async def device_answer(r: Request):
        if "x-cx-console" not in r.headers:
            return JSONResponse({"detail": "not from the console"}, status_code=403)
        if limited(r, "device-verify", 10):
            return JSONResponse({"detail": "too many codes tried; wait a minute"}, status_code=429)
        body = await json_body(r)
        found, (key, entry) = sso.signed_in(cfg, r), device_of(str(body.get("user_code", "")))
        if not found or not entry:
            return JSONResponse({"detail": "that code is wrong or has expired; run the command again"}, status_code=400)
        allowed = body.get("decision") == "allow"
        devices.update(key, status="approved" if allowed else "denied", user=found[1]["user"])
        record("oauth_device", found[1].get("email") or found[0].agent, entry["client"], entry["scope"],
               error=None if allowed else "denied")
        return {"status": "approved" if allowed else "denied"}

    def device_token(client_id: str, device: str):
        key = digest(device)
        entry = devices.get(key)
        if not entry or entry["client"] != client_id:
            return error("invalid_grant", "unknown device code")
        if entry["expires_at"] < time.time():
            devices.take(key)
            return error("expired_token", "the code expired; run the command again")
        now = time.time()
        if now - entry["last_poll"] < DEVICE_INTERVAL - 0.5:
            devices.update(key, last_poll=now)
            return error("slow_down", "poll no faster than the interval")
        devices.update(key, last_poll=now)
        if entry["status"] == "pending":
            return error("authorization_pending", "the person has not answered yet")
        devices.take(key)  # the answer is read once
        if entry["status"] == "denied":
            return error("access_denied", "the person said no")
        person = person_of(entry["user"])
        if not person:
            return error("invalid_grant", "this person cannot sign in")
        return JSONResponse(tokens_for(entry["user"], person, client_id, entry["scope"], secrets.token_hex(8)),
                            headers={**CORS, "Cache-Control": "no-store"})

    @app.post("/oauth/token", include_in_schema=False)
    async def token(r: Request):
        if limited(r, "token", 60):
            return error("temporarily_unavailable", "too many requests from this address", 429)
        form = {k: v[0] for k, v in urllib.parse.parse_qs((await r.body()).decode(errors="replace")).items()}
        client_id, kind = form.get("client_id", ""), form.get("grant_type")
        known = client_of(client_id)
        if not known:
            return error("invalid_client", "unknown client", 401)
        if client_id not in BUILTIN:
            clients.update(client_id, last_used_at=int(time.time()))
        if kind == "authorization_code":
            made = codes.take(digest(form.get("code", "")))  # single use: a replayed code finds nothing
            if not made or made["expires_at"] < time.time() or made["client"] != client_id \
                    or made["redirect"] != form.get("redirect_uri") or not pkce(form.get("code_verifier", ""),
                                                                                made["challenge"]):
                return error("invalid_grant", "the code is wrong, used, expired, or not for this client")
            person = person_of(made["user"])
            if not person:
                return error("invalid_grant", "this person cannot sign in")
            record("oauth_token", person.get("email") or person["sub"], client_id, made["scope"])
            return JSONResponse(tokens_for(made["user"], person, client_id, made["scope"], secrets.token_hex(8)),
                                headers={**CORS, "Cache-Control": "no-store"})
        if kind == "refresh_token":
            sweep()
            key, now = digest(form.get("refresh_token", "")), time.time()
            used = refresh.get("used:" + key)
            if used and used.get("client") == client_id and now - used.get("at", 0) <= GRACE_SECONDS:
                held = {k: used[k] for k in ("client", "user", "scope", "family", "expires_at")}  # a retry
            elif used:  # a refresh token seen twice means it leaked: nothing from its family works any more
                end_family(used["family"])
                record("oauth_refresh", None, client_id, error="reuse")
                return error("invalid_grant", "this refresh token was already used; sign in again")
            else:
                held = refresh.take(key)
                if not held or held["expires_at"] < now or held["client"] != client_id:
                    record("oauth_refresh", None, client_id, error="invalid")
                    return error("invalid_grant", "the refresh token is wrong, expired, or not for this client")
                refresh.put("used:" + key, {**held, "at": now})
            person = person_of(held["user"])
            if not person:
                end_family(held["family"])
                return error("invalid_grant", "this person cannot sign in")
            narrower = form.get("scope", "").split() or held["scope"]  # a refresh may ask for fewer scopes, never more
            if not set(narrower) <= set(held["scope"]):
                return error("invalid_scope", "a refresh cannot widen what the person allowed")
            record("oauth_refresh", person.get("email") or person["sub"], client_id, narrower)
            return JSONResponse(tokens_for(held["user"], person, client_id, narrower, held["family"]),
                                headers={**CORS, "Cache-Control": "no-store"})
        if kind == DEVICE:
            return device_token(client_id, form.get("device_code", ""))
        return error("unsupported_grant_type", "use authorization_code, refresh_token or a device code")

    @app.post("/oauth/revoke", include_in_schema=False)
    async def revoke(r: Request):
        form = {k: v[0] for k, v in urllib.parse.parse_qs((await r.body()).decode(errors="replace")).items()}
        secret = form.get("token", "")
        held = refresh.get(digest(secret)) if secret else None
        client_id, done = form.get("client_id", ""), False
        if held and held["client"] == client_id:
            end_family(held["family"])
            done = True
        elif secret.startswith(identity.PREFIX):
            registry = identity.registry(cfg)
            found = registry.by_hash(digest(secret))
            if found and found[1].get("client") == client_id:
                identity.revoke(registry, found[0])
                done = True
        record("oauth_revoke", f"client:{client_id}", client_id, error=None if done else "no_match")
        return Response(status_code=200, headers=CORS)

    # Administration: the apps registered here


class AppRef(rq.Request):
    id: str = Field(pattern=r"^client_[\w\-]{10,40}$")


@operation(rq.Empty)
def console_oauth_apps(ctx: Context, p, req) -> dict:
    """Every app registered here, with how many tokens of it are live."""
    ctx.require(p, "apps:manage")
    live: dict[str, int] = {}
    for entry in identity.registry(ctx.cfg).all().values():
        if entry.get("kind") == "oauth" and not entry["revoked_at"] and entry["expires_at"] > time.time():
            live[entry["client"]] = live.get(entry["client"], 0) + 1
    apps = [{"id": cid, "name": c["name"], "redirect_uris": c["redirect_uris"], "created_at": c["created_at"],
             "last_used_at": c.get("last_used_at"), "tokens": live.get(cid, 0)}
            for cid, c in table(ctx.cfg, "oauth_clients").all().items()]
    return {"apps": sorted(apps, key=lambda a: a["created_at"], reverse=True)}


@operation(AppRef)
def console_oauth_app_remove(ctx: Context, p, req: AppRef) -> dict:
    """Remove an app: it cannot sign anyone in again, and every token it holds stops working."""
    ctx.require(p, "apps:manage")
    if table(ctx.cfg, "oauth_clients").take(req.id) is None:
        raise ContextgwError("not_found", "no such app")
    registry, ended = identity.registry(ctx.cfg), 0
    for jti, entry in registry.all().items():
        if entry.get("client") == req.id and not entry["revoked_at"]:
            identity.revoke(registry, jti)
            ended += 1
    renewals = table(ctx.cfg, "oauth_refresh")
    for key, entry in renewals.all().items():
        if entry.get("client") == req.id:
            renewals.take(key)
    return {"id": req.id, "tokens_ended": ended}



def _person(ctx: Context, p) -> str | None:
    """The person this caller is, by their session."""
    entry = identity.registry(ctx.cfg).get(p.token) if p.token else None
    return entry.get("user") if entry else None


@operation(rq.Empty)
def console_my_apps(ctx: Context, p, req) -> dict:
    """The apps the signed-in person has allowed, with the scopes each was given."""
    ctx.require(p, "me:view")
    uid, clients = _person(ctx, p), table(ctx.cfg, "oauth_clients")
    mine = []
    for entry in table(ctx.cfg, "oauth_consents").all().values():
        if entry["user"] != uid or entry["expires_at"] < time.time():
            continue
        app = clients.get(entry["client"]) or BUILTIN.get(entry["client"])
        if app:
            mine.append({"id": entry["client"], "name": app["name"], "scopes": entry["scope"],
                         "granted_at": entry["granted_at"], "expires_at": entry["expires_at"],
                         "last_used_at": app.get("last_used_at")})
    return {"apps": sorted(mine, key=lambda a: a["granted_at"], reverse=True)}


@operation(AppRef)
def console_my_app_revoke(ctx: Context, p, req: AppRef) -> dict:
    """Take back what an app was allowed: its tokens for this person stop working at once."""
    ctx.require(p, "me:view")
    uid = _person(ctx, p)
    if not uid or table(ctx.cfg, "oauth_consents").take(f"{uid}:{req.id}") is None:
        raise ContextgwError("not_found", "you have not allowed that app")
    registry, ended = identity.registry(ctx.cfg), 0
    for jti, entry in registry.all().items():
        if entry.get("client") == req.id and entry.get("user") == uid and not entry["revoked_at"]:
            identity.revoke(registry, jti)
            ended += 1
    renewals = table(ctx.cfg, "oauth_refresh")
    for key, entry in renewals.all().items():
        if entry.get("client") == req.id and entry.get("user") == uid:
            renewals.take(key)
    return {"id": req.id, "tokens_ended": ended}
