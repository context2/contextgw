# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Single sign-on for people: an OpenID Connect application signs them in, and the gateway issues their session."""

import base64
import hashlib
import hmac
import json
import logging
import re
import secrets
import time
import urllib.parse
from pathlib import Path

import httpx
import jwt
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse

from contextgw.core.config import Config, resolve_env
from contextgw.core.model import ContextgwError, Principal, request_id
from contextgw.guardrails import identity
from contextgw.providers.resilience import CircuitOpen, request
from contextgw.providers.users import table, user_id
from contextgw.services.context import Context

log = logging.getLogger("contextgw")
LOGIN = "contextgw_login"  # the state of a sign-in in progress, signed, on the way to the provider and back
LOGIN_SECONDS = 600
LINK_SECONDS = 300
ROLES = {"admin": 2, "user": 1}  # a person with several mapped roles gets the highest
USER_SCOPES = ("cx:search", "cx:read", "cx:write")
UNITS = {"s": 1, "m": 60, "h": 3600, "d": 86400}
PATH = re.compile(r"(/console(/[\w\-./~%@:+=,]*)?|/cx/v1/oauth/authorize)(\?[\w\-./~%@:+=,&]*)?")


def settings(cfg: Config) -> dict | None:
    """`identity.sso` with its secrets resolved, or None when single sign-on is off."""
    spec = cfg.sso
    if not spec or not spec.get("enabled", True) or not spec.get("issuer"):
        return None
    spec = resolve_env(spec)
    if not spec.get("client_id"):
        raise ContextgwError("invalid_request", "identity.sso needs issuer and client_id")
    return spec


def seconds(value, default: int) -> int:
    """`8h`, `30m`, `1d`, or a number of hours."""
    if value is None:
        return default
    if isinstance(value, int | float):
        return int(value * 3600)
    found = re.fullmatch(r"(\d+)\s*([smhd])", str(value).strip())
    return int(found[1]) * UNITS[found[2]] if found else default


def _key(cfg: Config) -> bytes:
    """What signs the login cookie: derived from the gateway's private key, so every replica agrees."""
    return hashlib.sha256(b"contextgw-sso" + (Path(cfg.jwks).parent / "private.pem").read_bytes()).digest()


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def seal(cfg: Config, payload: dict) -> str:
    body = _b64(json.dumps(payload).encode())
    return f"{body}.{_b64(hmac.new(_key(cfg), body.encode(), hashlib.sha256).digest())}"


def unseal(cfg: Config, value: str | None) -> dict | None:
    if not value or "." not in value:
        return None
    body, _, mac = value.partition(".")
    if not hmac.compare_digest(mac, _b64(hmac.new(_key(cfg), body.encode(), hashlib.sha256).digest())):
        return None
    try:
        payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except ValueError:
        return None
    return payload if payload.get("exp", 0) > time.time() else None


def safe_next(target: str | None) -> str:
    """Only a path inside the console: never another site."""
    target = target or "/console/"
    return target if PATH.fullmatch(target) and "//" not in target and ".." not in target else "/console/"


def claim(claims: dict, path: str | None):
    """A claim by its exact name (Auth0's are URLs, with dots), else by a dotted path (`realm_access.roles`)."""
    if path in claims:
        return claims[path]
    value = claims
    for part in (path or "").split("."):
        value = value.get(part) if isinstance(value, dict) else None
    return value


def listed(value) -> list[str]:
    if isinstance(value, str):
        value = [v.strip() for v in value.split(",")]
    return [v for v in (value or []) if isinstance(v, str) and v]


def group(name: str) -> str:
    return name if name.startswith(("group:", "role:")) else f"group:{name}"


def decide(spec: dict, existing: dict | None, sub: str, email: str | None, verified: bool,
           roles: list[str]) -> tuple[str, str | None, str]:
    """What a sign-in gets, as (status, role, reason): from the access rules, the role mapping and what is known."""
    access, mode = spec.get("access") or {}, (spec.get("access") or {}).get("mode", "auto")
    domains = [d.lower() for d in access.get("allowed_domains") or []]
    if domains and not (email and verified and email.rsplit("@", 1)[-1].lower() in domains):
        return "denied", None, "domain"
    if (need := {group(g) for g in access.get("require_roles") or []}) and not need & {group(g) for g in roles}:
        return "denied", None, "group"
    if existing and existing.get("status") == "disabled":
        return "denied", None, "disabled"
    mapping = {group(k): v for k, v in (spec.get("roles") or {}).items()}
    mapped = [mapping[g] for g in map(group, roles) if g in mapping and mapping[g] in ROLES]
    admins = {a.lower() for a in spec.get("admins") or []}
    if sub.lower() in admins or (verified and email and email.lower() in admins):
        mapped.append("admin")
    role = (existing or {}).get("role_override") or max(mapped, key=ROLES.get, default=None)
    explicit = role is not None
    if role is None:
        if mode == "deny" and not existing:
            return "denied", None, "not-allowed"
        role = access.get("default_role", "user")
    if existing and existing.get("status") == "active" or mode != "approval" or explicit:
        return "active", role, "ok"
    return "pending", role, "pending"


def session(ctx: Context, subject: str, groups: list[str], role: str, ttl: int, extra: dict) -> str:
    """The person's session: a token issued here, revocable and short-lived, with what their role allows."""
    cfg = ctx.cfg
    scopes = [] if role == "admin" else list(USER_SCOPES)
    token, _ = identity.issue(Path(cfg.jwks).parent, subject, groups=groups, aud=cfg.audience, iss=cfg.issuer, ttl=ttl,
                              scopes=scopes, reg=identity.registry(cfg),
                              extra={"kind": "session", "role": role, **extra})
    return token


def person(existing: dict | None, issuer: str, claims: dict, names: dict, roles: list[str], role: str | None,
           status: str) -> dict:
    """What the gateway keeps of a person: what the provider said at their last sign-in, and its own decisions."""
    kept = {k: existing[k] for k in ("created_at", "role_override") if existing and existing.get(k)}
    return {"iss": issuer, "sub": claims["sub"], "email": claims.get(names.get("email", "email")),
            "name": claims.get(names.get("name", "name")), "roles": roles, "role": role, "status": status,
            "created_at": int(time.time()), "last_login_at": int(time.time())} | kept


def end_sessions(ctx: Context, uid: str) -> int:
    """End every console session a person has; their personal and app tokens are theirs to revoke."""
    registry, ended = identity.registry(ctx.cfg), 0
    for jti, entry in registry.all().items():
        if entry.get("kind") == "session" and entry.get("user") == uid and not entry["revoked_at"]:
            identity.revoke(registry, jti)
            ended += 1
    return ended


def admin_groups(cfg: Config) -> list[str]:
    return [g.removeprefix("group:") for g in cfg.admin if g.startswith("group:")]


def make_link(cfg: Config, name: str = "admin", ttl: int = LINK_SECONDS) -> str:
    """A single-use URL that signs one admin in: for the first install, and when the provider is down."""
    secret = secrets.token_urlsafe(32)
    table(cfg, "console_links").put(hashlib.sha256(secret.encode()).hexdigest(), {
        "subject": name, "groups": admin_groups(cfg), "expires_at": int(time.time()) + ttl})
    base = (cfg.resource or "http://localhost:8080").rstrip("/")
    return f"{base}/console/link?token={secret}"


def signed_in(cfg: Config, r: Request) -> tuple[Principal, dict] | None:
    """The signed-in person: their session token's principal and its record."""
    from contextgw.extensions.console import COOKIE  # imported late: the console mounts this module

    token = r.cookies.get(COOKIE)
    if not token:
        return None
    try:
        p = identity.authenticate(f"Bearer {token}", cfg)
    except ContextgwError:
        return None
    entry = identity.registry(cfg).get(p.token) if p.token else None
    return (p, entry) if entry and entry.get("kind") == "session" else None


def mount(app: FastAPI, ctx: Context) -> None:
    """The sign-in routes. They are registered before the console's own, which answers every other /console path."""
    from contextgw.extensions.console import COOKIE  # imported late: the console mounts this module

    cfg = ctx.cfg
    spec = settings(cfg)
    users, links, seen = table(cfg, "users"), table(cfg, "console_links"), table(cfg, "sso_logouts")
    if spec and not identity.registry(cfg):
        log.error("identity.sso needs the gateway's own key set (identity.jwks as a file) to issue sessions: off")
        spec = None

    def base(r: Request) -> str:
        return (cfg.resource or str(r.base_url)).rstrip("/")

    def audit(op: str, who: str, error: str | None = None) -> None:
        ctx._audit(request_id(), Principal(who), op, [], error=error)

    def stop(where: str, reason: str) -> RedirectResponse:
        out = RedirectResponse(f"/console/{where}?reason={urllib.parse.quote(reason)}", status_code=303)
        out.delete_cookie(LOGIN, path="/console")
        return out

    def meta() -> dict:
        found = identity.metadata(spec["issuer"])
        if not found.get("authorization_endpoint") or not found.get("token_endpoint"):
            raise httpx.HTTPError("the provider's metadata has no authorization or token endpoint")
        return found

    def cookie(out: Response, r: Request, token: str, ttl: int) -> None:
        out.set_cookie(COOKIE, token, httponly=True, samesite="lax", path="/cx/v1", max_age=ttl,
                       secure=r.url.scheme == "https")

    @app.get("/console/login", include_in_schema=False)
    def login(r: Request, next: str | None = None):
        if not spec:
            return stop("unavailable", "not-set-up")
        try:
            endpoint = meta()["authorization_endpoint"]
        except (httpx.HTTPError, CircuitOpen, ValueError, jwt.PyJWTError):
            return stop("unavailable", "provider")
        state, nonce, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(24), secrets.token_urlsafe(48)
        challenge = _b64(hashlib.sha256(verifier.encode()).digest())
        query = urllib.parse.urlencode({
            "response_type": "code", "client_id": spec["client_id"], "redirect_uri": spec.get("redirect_uri")
            or f"{base(r)}/console/callback", "scope": " ".join(spec.get("scopes") or ["openid", "profile", "email"]),
            "state": state, "nonce": nonce, "code_challenge": challenge, "code_challenge_method": "S256"})
        out = RedirectResponse(f"{endpoint}{'&' if '?' in endpoint else '?'}{query}", status_code=303)
        out.set_cookie(LOGIN, seal(cfg, {"state": state, "nonce": nonce, "verifier": verifier, "next": safe_next(next),
                                         "exp": time.time() + LOGIN_SECONDS}),
                       httponly=True, samesite="lax", path="/console", max_age=LOGIN_SECONDS,
                       secure=r.url.scheme == "https")
        return out

    def exchange(r: Request, code: str, verifier: str) -> dict:
        form = {"grant_type": "authorization_code", "code": code, "code_verifier": verifier,
                "redirect_uri": spec.get("redirect_uri") or f"{base(r)}/console/callback"}
        secret = spec.get("client_secret")
        answer = request("POST", meta()["token_endpoint"], attempts=1, timeout=15,
                         data=form | ({} if secret else {"client_id": spec["client_id"]}),
                         auth=(spec["client_id"], secret) if secret else None, headers={"Accept": "application/json"})
        return answer.json()

    def verified(token: str, nonce: str) -> dict:
        found = meta()
        kid = jwt.get_unverified_header(token).get("kid")
        error: Exception = jwt.InvalidTokenError("no key")
        for key in identity._keys(found.get("jwks_uri"), kid, spec["issuer"]):
            try:
                claims = jwt.decode(token, key, algorithms=identity.ALGORITHMS, audience=spec["client_id"],
                                    issuer=found.get("issuer") or spec["issuer"], options={"require": ["exp", "sub"]})
            except jwt.InvalidSignatureError as e:
                error = e
                continue
            audience = claims.get("aud")
            if isinstance(audience, list) and len(audience) > 1 and claims.get("azp") != spec["client_id"]:
                raise jwt.InvalidTokenError("azp is not this client")
            if not hmac.compare_digest(str(claims.get("nonce", "")), nonce):
                raise jwt.InvalidTokenError("nonce does not match")
            return claims
        raise error

    def logout_claims(token: str) -> dict:
        """A logout token from the provider, checked as the specification asks: signed, ours, an event and no nonce."""
        found = meta()
        kid = jwt.get_unverified_header(token).get("kid")
        error: Exception = jwt.InvalidTokenError("no key")
        for key in identity._keys(found.get("jwks_uri"), kid, spec["issuer"]):
            try:
                claims = jwt.decode(token, key, algorithms=identity.ALGORITHMS, audience=spec["client_id"],
                                    issuer=found.get("issuer") or spec["issuer"],
                                    options={"require": ["iat", "jti", "events"]})
            except jwt.InvalidSignatureError as e:
                error = e
                continue
            if "http://schemas.openid.net/event/backchannel-logout" not in (claims.get("events") or {}):
                raise jwt.InvalidTokenError("not a logout event")
            if "nonce" in claims or not claims.get("sub"):
                raise jwt.InvalidTokenError("a logout token has no nonce and names a subject")
            if abs(time.time() - claims["iat"]) > 600:
                raise jwt.InvalidTokenError("too old")
            return claims
        raise error

    @app.get("/console/callback", include_in_schema=False)
    def callback(r: Request, code: str | None = None, state: str | None = None, error: str | None = None):
        if not spec:
            return stop("unavailable", "not-set-up")
        began = unseal(cfg, r.cookies.get(LOGIN))
        if error or not began or not code or not state or not hmac.compare_digest(state, began["state"]):
            audit("sso_login", "unknown", "invalid_request")
            return stop("denied", "sign-in" if not error else "provider")
        try:
            got = exchange(r, code, began["verifier"])
            claims = verified(got["id_token"], began["nonce"])
            info = {}
            if (not claim(claims, (spec.get("claims") or {}).get("roles", "roles")) or not claims.get("email")) \
                    and found_userinfo(got):
                info = userinfo(got)
        except (httpx.HTTPError, CircuitOpen, jwt.PyJWTError, KeyError, ValueError) as e:
            log.warning("sso sign-in failed: %s", type(e).__name__)
            audit("sso_login", "unknown", "unauthenticated")
            return stop("denied", "token")
        merged = {**info, **claims}
        names = spec.get("claims") or {}
        subject, issuer = claims["sub"], found_issuer(spec)
        email, uid = merged.get(names.get("email", "email")), user_id(issuer, claims["sub"])
        roles = listed(claim(merged, names.get("roles", "roles")))
        existing = users.get(uid)
        status, role, reason = decide(spec, existing, subject, email, merged.get("email_verified", True) is not False,
                                      roles)
        who = email or subject
        if status == "denied":
            audit("sso_denied", who, reason)
            return stop("denied", reason)
        record = person(existing, issuer, merged, names, roles, role, status)
        users.put(uid, record)
        if status == "pending":
            audit("sso_pending", who)
            return stop("pending", reason)
        ttl = seconds(spec.get("session_ttl"), 8 * 3600)
        token = session(ctx, who, [g.removeprefix("group:") for g in map(group, roles)]
                        + (admin_groups(cfg) if role == "admin" else []), role, ttl,
                        {"user": uid, "email": email, "name": record["name"]})
        audit("sso_login", who)
        out = RedirectResponse(began["next"], status_code=303)
        cookie(out, r, token, ttl)
        out.delete_cookie(LOGIN, path="/console")
        return out

    def found_issuer(s: dict) -> str:
        return identity.metadata(s["issuer"]).get("issuer") or s["issuer"]

    def found_userinfo(got: dict) -> bool:
        return bool(got.get("access_token") and identity.metadata(spec["issuer"]).get("userinfo_endpoint"))

    def userinfo(got: dict) -> dict:
        answer = request("GET", identity.metadata(spec["issuer"])["userinfo_endpoint"], attempts=1, timeout=15,
                         headers={"Authorization": f"Bearer {got['access_token']}", "Accept": "application/json"})
        return answer.json() if isinstance(answer.json(), dict) else {}

    def who(r: Request) -> tuple[Principal, dict] | None:
        return signed_in(cfg, r)

    @app.get("/cx/v1/console/me", include_in_schema=False)
    def me(r: Request):
        found = who(r)
        if not found:
            return JSONResponse({"detail": "not signed in"}, status_code=401)
        p, entry = found
        return {"sub": p.agent, "email": entry.get("email"), "name": entry.get("name"), "groups": list(p.groups),
                "role": entry.get("role"), "admin": identity.is_admin(p, cfg.admin), "jti": p.token,
                "expires_at": entry["expires_at"], "sso": bool(spec)}

    @app.post("/console/backchannel-logout", include_in_schema=False)
    async def backchannel(r: Request):
        """OpenID Connect Back-Channel Logout: the provider says a person signed out, so their sessions end here."""
        if not spec:
            return JSONResponse({"error": "invalid_request"}, status_code=400)
        form = urllib.parse.parse_qs((await r.body()).decode(errors="replace"))
        try:
            claims = logout_claims(form.get("logout_token", [""])[0])
        except (httpx.HTTPError, CircuitOpen, jwt.PyJWTError, KeyError, ValueError) as e:
            log.warning("back-channel logout refused: %s", type(e).__name__)
            return JSONResponse({"error": "invalid_request"}, status_code=400, headers={"Cache-Control": "no-store"})
        if not seen.put_if_absent(claims["jti"], {"expires_at": time.time() + 3600}):
            return JSONResponse({"error": "invalid_request", "error_description": "replayed"}, status_code=400)
        for uid, person in users.all().items():
            if person.get("iss") == found_issuer(spec) and person.get("sub") == claims.get("sub"):
                end_sessions(ctx, uid)
        audit("sso_backchannel_logout", claims.get("sub", "unknown"))
        return Response(status_code=200, headers={"Cache-Control": "no-store"})

    @app.post("/cx/v1/console/logout", include_in_schema=False)
    def logout(r: Request):
        if "x-cx-console" not in r.headers:  # a cross-site page cannot send this header
            return JSONResponse({"detail": "not from the console"}, status_code=403)
        found = who(r)
        if found:
            identity.revoke(identity.registry(cfg), found[0].token)
            audit("sso_logout", found[0].agent)
        target = "/console/signed-out"
        if spec and spec.get("logout", "provider") == "provider":
            try:
                ended = identity.metadata(spec["issuer"]).get("end_session_endpoint")
            except (httpx.HTTPError, CircuitOpen, ValueError, jwt.PyJWTError):
                ended = None
            if ended:
                target = f"{ended}{'&' if '?' in ended else '?'}" + urllib.parse.urlencode({
                    "client_id": spec["client_id"], "post_logout_redirect_uri": f"{base(r)}/console/signed-out"})
        out = JSONResponse({"redirect": target})
        out.delete_cookie(COOKIE, path="/cx/v1")
        return out

    @app.get("/console/link", include_in_schema=False)
    def link(r: Request, token: str = ""):
        if spec and not spec.get("console_link"):
            return stop("unavailable", "link-off")
        entry = links.take(hashlib.sha256(token.encode()).hexdigest()) if token else None
        if not entry or entry["expires_at"] < time.time():
            audit("console_link", "unknown", "unauthenticated")
            return stop("denied", "link")
        ttl = seconds((spec or {}).get("session_ttl"), 8 * 3600)
        session_token = session(ctx, entry["subject"], entry["groups"], "admin", ttl, {"via": "console-link"})
        audit("console_link", entry["subject"])
        out = RedirectResponse("/console/", status_code=303)
        cookie(out, r, session_token, ttl)
        return out
