# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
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
from dataclasses import replace
from functools import lru_cache
from pathlib import Path
from typing import Annotated

import httpx
import jwt
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, StringConstraints

from contextgw.core.config import ORG_ID, TENANCY_STARTER, Config, console_prefix, console_url, resolve_env
from contextgw.core.model import ContextgwError, Principal, request_id
from contextgw.extensions import console_members as members
from contextgw.guardrails import identity
from contextgw.guardrails import roles as roles_
from contextgw.providers.resilience import CircuitOpen, request
from contextgw.providers.users import table, user_id
from contextgw.services.context import Context

log = logging.getLogger("contextgw")
LOGIN = "contextgw_login"  # the state of a sign-in in progress, signed, on the way to the provider and back
LOGIN_SECONDS = 600
LINK_SECONDS = 300
USER_SCOPES = ("cx:search", "cx:read", "cx:write")
SESSION = 8 * 3600  # how long a console session lasts
KEPT = ("created_at", "org", "org_role", "tenant_owner", "onboarded_at", "invited_by", "home",
        "terms_accepted_at", "default_org")  # kept across sign-ins
API = {"cx", ".well-known", "mcp", "a2a", "v1"}  # first path segments that are never console pages


def reserved(path: str) -> bool:
    """Whether a path belongs to the API, so a console served at the root never answers it."""
    return path.lstrip("/").split("/", 1)[0].split("?", 1)[0] in API


@lru_cache(maxsize=8)
def paths(prefix: str) -> re.Pattern:
    """The paths a sign-in may return to: the console's pages under prefix ("" at the root)."""
    page = r"(/[\w\-./~%@:+=,]*)?" if prefix else r"/[\w\-./~%@:+=,]*"
    return re.compile(rf"{re.escape(prefix)}{page}(\?[\w\-./~%@:+=,&]*)?")


def settings(cfg: Config) -> dict | None:
    """`identity.sso` with its secrets resolved, or None when single sign-on is off."""
    spec = cfg.sso
    if not spec or not spec.get("enabled", True) or not spec.get("issuer"):
        return None
    spec = resolve_env(spec)
    if not spec.get("client_id"):
        raise ContextgwError("invalid_request", "identity.sso needs issuer and client_id")
    return spec


def tenants(spec: dict | None) -> dict | None:
    """`identity.sso.tenants` when it is on, with its starter plan checked: else None, and no one gets a tenant."""
    found = (spec or {}).get("tenants") or {}
    if not isinstance(found, dict) or not found.get("enabled"):
        return None
    from contextgw.tenancy.control import plan_checked  # imported late: it needs the API schemas

    return {"plan": plan_checked(found.get("plan") or TENANCY_STARTER)}


def tenant_view(ctx: Context, uid: str | None, record: dict | None) -> dict | None:
    """What the console knows of a person's account: that they own it, how many organizations it has and may."""
    if not record or not record.get("org"):
        return None
    top = (ctx.tenancy.home_of(uid) if uid else None) or ctx.tenancy.tenant_of(record["org"])
    org = ctx.cfg.orgs.get(top) if top else None
    if org is None or not org.owner:
        return None
    held = members.memberships(ctx, uid) if uid else []
    return {"owner": org.owner == uid, "onboarded": bool(record.get("onboarded_at")),
            "limit_orgs": ctx.tenancy.org_cap(top), "orgs": ctx.tenancy.tenant_size(top), "needs_org": not held}


def settle(ctx: Context, top: str | None) -> str | None:
    """A tenant's root is always hidden; what it holds moves to the person's first organization, made if need be."""
    org = ctx.cfg.orgs.get(top or "")
    if org is None or org.parent is not None or not org.owner:
        return None
    reg, now = identity.registry(ctx.cfg), time.time()
    tokens = [jti for jti, e in (reg.all().items() if reg else ()) if e.get("org") == top
              and e.get("kind") != "session" and not e.get("revoked_at") and (e.get("expires_at") or now + 1) > now]
    held = [sid for sid, s in ctx.cfg.spaces.items() if s.org == top]
    if org.hidden is not True:
        ctx.tenancy.put(replace(org, hidden=True))  # first, so the root never counts against the cap
    if not tokens and not held:
        return None
    from contextgw.extensions import console_orgs, console_spaces  # imported late: they need the API schemas

    own = sorted((o for o in ctx.cfg.orgs.values() if o.parent == top), key=lambda o: (o.created_at, o.org_id))
    if own:
        target = own[0].org_id
    else:
        person = table(ctx.cfg, "users").get(org.owner) or {}
        first = (person.get("name") or "").split(" ")[0] or (person.get("email") or "").split("@")[0]
        old = (org.name or "").replace(" workspace", " organization").replace(" Workspace", " organization")
        name = old if old and old != org.org_id else f"{first[:60]}'s organization" if first else "My organization"
        target = console_orgs.create_first(ctx, Principal(org.owner), top, name)
    for space_id in held:
        console_spaces.move_space(ctx, space_id, target)
    for jti in tokens:
        reg.update(jti, org=target)  # the same token and secret, now inside the organization
    log.info("tenant %s: %d spaces and %d tokens moved to %s", top, len(held), len(tokens), target)
    return target


class OrgChoice(BaseModel):
    model_config = {"extra": "forbid"}
    org_id: Annotated[str, StringConstraints(pattern=ORG_ID)]


class Onboarding(BaseModel):
    model_config = {"extra": "forbid"}
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None = None
    done: bool = False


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


def safe_next(target: str | None, prefix: str = "/console") -> str:
    """Only a path inside the console (under prefix, "" at the root): never another site.

    A page whose query is not plain still opens: the page is kept and the query dropped.
    """
    home = f"{prefix}/"

    def inside(candidate: str) -> bool:
        where = candidate.split("?", 1)[0]  # `//` and `..` in a path leave the console; in a query they are only text
        return (bool(paths(prefix).fullmatch(candidate)) and "//" not in where and ".." not in where
                and (bool(prefix) or not reserved(where)))

    target = target or home
    if inside(target):
        return target
    page = target.split("?", 1)[0]
    return page if page != target and inside(page) else home


def roles_of(claims: dict):
    """The person's roles: the `roles` claim, or a namespaced one such as `https://example.com/roles` (Auth0)."""
    if "roles" in claims:
        return claims["roles"]
    return next((v for k, v in claims.items() if k.endswith("/roles")), None)


def listed(value) -> list[str]:
    if isinstance(value, str):
        value = [v.strip() for v in value.split(",")]
    return [v for v in (value or []) if isinstance(v, str) and v]


GATEWAY_ROLES = {f"{prefix}{name}": roles_.normal(name) for prefix in ("group:", "role:")
                 for name in (*roles_.ROLES, *roles_.ALIASES) if roles_.normal(name) != roles_.MEMBER}
# a provider role named admin or developer (or owner, an admin) gives that role, and is not a group of its own


def group(name: str) -> str:
    return name if name.startswith(("group:", "role:")) else f"group:{name}"


def decide(spec: dict, existing: dict | None, email: str | None, verified: bool,
           roles: list[str]) -> tuple[str, str | None, str]:
    """What a sign-in gets, as (status, role, reason): the top provider role named like a gateway role, else member."""
    access, mode = spec.get("access") or {}, (spec.get("access") or {}).get("mode", "auto")
    domains = [d.lower() for d in access.get("allowed_domains") or []]
    if domains and not (email and verified and email.rsplit("@", 1)[-1].lower() in domains):
        return "denied", None, "domain"
    if (need := {group(g) for g in access.get("require_roles") or []}) and not need & {group(g) for g in roles}:
        return "denied", None, "group"
    if existing and existing.get("status") == "disabled":
        return "denied", None, "disabled"
    given = [GATEWAY_ROLES[g] for g in map(group, roles) if g in GATEWAY_ROLES]
    role = min(given, key=roles_.ROLES.index, default=None)
    explicit = role is not None
    if role is None:
        if mode == "deny" and not existing:
            return "denied", None, "not-allowed"
        role = roles_.MEMBER
    if existing and existing.get("status") == "active" or mode != "approval" or explicit:
        return "active", role, "ok"
    return "pending", role, "pending"


def session(ctx: Context, subject: str, groups: list[str], role: str, ttl: int, extra: dict,
            org: str | None = None) -> str:
    """The person's session: a token issued here, revocable and short-lived, with what their role allows."""
    cfg = ctx.cfg
    scopes = list(USER_SCOPES) if role == roles_.MEMBER else []  # the other roles are limited by their permissions
    token, _ = identity.issue(Path(cfg.jwks).parent, subject, groups=groups, aud=cfg.audience, iss=cfg.issuer, ttl=ttl,
                              scopes=scopes, reg=identity.registry(cfg),
                              extra={"kind": "session", "role": role, **extra}, org=org)
    return token


def named(email: str | None, subject: str) -> str:
    """How a person is named in grants, audit records and tokens: their verified email, else the provider's subject."""
    return email or subject


def full_name(claims: dict) -> str | None:
    """The person's name: the `name` claim, else their given and family names."""
    joined = " ".join(str(claims[k]).strip() for k in ("given_name", "family_name") if claims.get(k))
    return claims.get("name") or joined or None


def person(existing: dict | None, issuer: str, claims: dict, roles: list[str], role: str | None,
           status: str) -> dict:
    """What the gateway keeps of a person: what the provider said at their last sign-in, and its own decisions."""
    kept = {k: existing[k] for k in KEPT if existing and existing.get(k)}
    first = {} if existing else {"terms_accepted_at": int(time.time())}  # signing up accepted the terms
    return {"iss": issuer, "sub": claims["sub"], "email": claims.get("email"),
            "name": full_name(claims), "roles": roles, "role": role, "status": status, **first,
            "subject": named(claims.get("email") if claims.get("email_verified", True) is not False else None,
                             claims["sub"]),
            "created_at": int(time.time()), "last_login_at": int(time.time())} | kept


def end_sessions(ctx: Context, uid: str) -> int:
    """End every console session a person has; their personal and app tokens are theirs to revoke."""
    registry, ended = identity.registry(ctx.cfg), 0
    for jti, entry in registry.all().items():
        if entry.get("kind") == "session" and entry.get("user") == uid and not entry["revoked_at"]:
            identity.revoke(registry, jti)
            ended += 1
    return ended


def make_link(cfg: Config, name: str = "admin", ttl: int = LINK_SECONDS) -> str:
    """A single-use URL that signs one admin in: for the first install, and when the provider is down."""
    secret = secrets.token_urlsafe(32)
    table(cfg, "console_links").put(hashlib.sha256(secret.encode()).hexdigest(), {
        "subject": name, "expires_at": int(time.time()) + ttl})
    base = (cfg.resource or "http://localhost:8080").rstrip("/")
    return f"{base}{console_url(cfg, 'link')}?token={secret}"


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
    """The sign-in routes. They are registered before the console's own, which answers every other console path."""
    from contextgw.extensions.console import COOKIE  # imported late: the console mounts this module

    cfg = ctx.cfg
    prefix = console_prefix(cfg)  # "/console", or "" when the console is at the root
    jar = prefix or "/"  # the path the login cookie is sent on
    spec = settings(cfg)
    users, links, seen = table(cfg, "users"), table(cfg, "console_links"), table(cfg, "sso_logouts")
    if spec and not identity.registry(cfg):
        log.error("identity.sso needs the gateway's own key set (identity.jwks as a file) to issue sessions: off")
        spec = None
    tenancy = tenants(spec)

    def place(uid: str, record: dict, explicit: bool) -> None:
        """Every person has a tenant of their own; they work in it, or in an organization they joined."""
        if explicit:
            for k in ("org", "org_role", "tenant_owner", "invited_by", "home"):
                record.pop(k, None)  # an operator, whose provider role names a gateway role, works across them
            return
        if record.get("org"):
            ctx.tenancy.refresh(record["org"])
        top = ctx.tenancy.create_tenant(uid, record, tenancy["plan"])  # the same hidden root at every sign-in
        settle(ctx, top.org_id)
        held = {m["org_id"]: m for m in members.memberships(ctx, uid)}
        current = held.get(record.get("default_org") or "") or held.get(record.get("org") or "") \
            or next(iter(held.values()), None) \
            or {"org_id": top.org_id, "role": roles_.MEMBER}  # no organization yet: onboarding makes the first
        record.update(org=current["org_id"], org_role=current["role"], role=current["role"], tenant_owner=True,
                      home=top.org_id)

    def base(r: Request) -> str:
        return (cfg.resource or str(r.base_url)).rstrip("/")

    def audit(op: str, who: str, error: str | None = None) -> None:
        ctx._audit(request_id(), Principal(who, kind="session"), op, [], error=error)  # a person signing in or out

    def stop(where: str, reason: str) -> RedirectResponse:
        out = RedirectResponse(f"{prefix}/{where}?reason={urllib.parse.quote(reason)}", status_code=303)
        out.delete_cookie(LOGIN, path=jar)
        return out

    def again() -> RedirectResponse:
        out = RedirectResponse(f"{prefix}/login?retry=1", status_code=303)  # the provider asks who is signing in
        out.delete_cookie(LOGIN, path=jar)
        return out

    def meta() -> dict:
        found = identity.metadata(spec["issuer"])
        if not found.get("authorization_endpoint") or not found.get("token_endpoint"):
            raise httpx.HTTPError("the provider's metadata has no authorization or token endpoint")
        return found

    def cookie(out: Response, r: Request, token: str, ttl: int) -> None:
        out.set_cookie(COOKIE, token, httponly=True, samesite="lax", path="/cx/v1", max_age=ttl,
                       secure=r.url.scheme == "https")

    @app.get(f"{prefix}/login", include_in_schema=False)
    def login(r: Request, next: str | None = None, retry: bool = False):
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
            or f"{base(r)}{prefix}/callback", "scope": "openid profile email",
            "state": state, "nonce": nonce, "code_challenge": challenge, "code_challenge_method": "S256",
            **({"prompt": "login"} if retry else {})})
        out = RedirectResponse(f"{endpoint}{'&' if '?' in endpoint else '?'}{query}", status_code=303)
        out.set_cookie(LOGIN, seal(cfg, {"state": state, "nonce": nonce, "verifier": verifier,
                                         "next": safe_next(next, prefix), "exp": time.time() + LOGIN_SECONDS}),
                       httponly=True, samesite="lax", path=jar, max_age=LOGIN_SECONDS,
                       secure=r.url.scheme == "https")
        return out

    def exchange(r: Request, code: str, verifier: str) -> dict:
        form = {"grant_type": "authorization_code", "code": code, "code_verifier": verifier,
                "redirect_uri": spec.get("redirect_uri") or f"{base(r)}{prefix}/callback"}
        secret = spec.get("client_secret")
        answer = request("POST", meta()["token_endpoint"], attempts=1, timeout=15,
                         data=form | ({} if secret else {"client_id": spec["client_id"]}),
                         auth=(spec["client_id"], secret) if secret else None, headers={"Accept": "application/json"})
        return answer.json()

    def decoded(token: str, required: list[str]) -> dict:
        """A token's claims, signed by one of the provider's keys, issued by it and for this client."""
        found = meta()
        kid = jwt.get_unverified_header(token).get("kid")
        error: Exception = jwt.InvalidTokenError("no key")
        for key in identity._keys(found.get("jwks_uri"), kid, spec["issuer"]):
            try:
                return jwt.decode(token, key, algorithms=identity.ALGORITHMS, audience=spec["client_id"],
                                  issuer=found.get("issuer") or spec["issuer"], options={"require": required})
            except jwt.InvalidSignatureError as e:
                error = e
        raise error

    def verified(token: str, nonce: str) -> dict:
        claims = decoded(token, ["exp", "sub"])
        audience = claims.get("aud")
        if isinstance(audience, list) and len(audience) > 1 and claims.get("azp") != spec["client_id"]:
            raise jwt.InvalidTokenError("azp is not this client")
        if not hmac.compare_digest(str(claims.get("nonce", "")), nonce):
            raise jwt.InvalidTokenError("nonce does not match")
        return claims

    def logout_claims(token: str) -> dict:
        """A logout token from the provider, checked as the specification asks: signed, ours, an event and no nonce."""
        claims = decoded(token, ["iat", "jti", "events"])
        if "http://schemas.openid.net/event/backchannel-logout" not in (claims.get("events") or {}):
            raise jwt.InvalidTokenError("not a logout event")
        if "nonce" in claims or not claims.get("sub"):
            raise jwt.InvalidTokenError("a logout token has no nonce and names a subject")
        if abs(time.time() - claims["iat"]) > 600:
            raise jwt.InvalidTokenError("too old")
        return claims

    @app.get(f"{prefix}/callback", include_in_schema=False)
    def callback(r: Request, code: str | None = None, state: str | None = None, error: str | None = None):
        if not spec:
            return stop("unavailable", "not-set-up")
        began = unseal(cfg, r.cookies.get(LOGIN))
        if error or not began or not code or not state or not hmac.compare_digest(state, began["state"]):
            audit("sso_login", "unknown", "invalid_request")
            return again()
        try:
            got = exchange(r, code, began["verifier"])
            claims = verified(got["id_token"], began["nonce"])
            info = {}
            if (not roles_of(claims) or not claims.get("email")) and found_userinfo(got):
                info = userinfo(got)
        except (httpx.HTTPError, CircuitOpen, jwt.PyJWTError, KeyError, ValueError) as e:
            log.warning("sso sign-in failed: %s", type(e).__name__)
            audit("sso_login", "unknown", "unauthenticated")
            return again()
        merged = {**info, **claims}
        subject, issuer = claims["sub"], found_issuer(spec)
        email, uid = merged.get("email"), user_id(issuer, claims["sub"])
        roles = listed(roles_of(merged))
        existing = users.get(uid)
        trusted = merged.get("email_verified", True) is not False
        status, role, reason = decide(spec, existing, email, trusted, roles)
        who = named(email if trusted else None, subject)  # an email the provider says is unverified names nobody
        if status == "denied":
            audit("sso_denied", who, reason)
            return again()
        record = person(existing, issuer, merged, roles, role, status)
        if tenancy and status == "active":
            explicit = any(g in GATEWAY_ROLES for g in map(group, roles))
            try:
                place(uid, record, explicit)
            except ContextgwError as e:
                log.warning("sso sign-in found no organization: %s", e.message)
                audit("sso_denied", who, "tenant")
                return again()
            if record.get("org") and record.get("org") != (existing or {}).get("org"):
                audit("sso_tenant", who)  # placed in an organization: their own new tenant, or one they joined
        users.put(uid, record)
        if status == "pending":
            audit("sso_pending", who)
            return stop("pending", reason)
        ttl = SESSION
        shown = [g.removeprefix("group:") for g in map(group, roles) if g not in GATEWAY_ROLES]
        token = session(ctx, who, shown, record["role"], ttl,
                        {"user": uid, "email": email, "name": record["name"]}, org=record.get("org"))
        audit("sso_login", who)
        out = RedirectResponse(began["next"], status_code=303)
        cookie(out, r, token, ttl)
        out.delete_cookie(LOGIN, path=jar)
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

    def billing_url(org_id: str | None) -> str | None:
        """Where the owner manages this organization's plan: the control plane's account pages."""
        base_url = (ctx.tenancy.connection.get("console_url") or "").rstrip("/")
        if not base_url or not org_id or not ctx.tenancy.managed:
            return None
        gateway = ctx.tenancy.connection.get("gateway")  # the control plane's name for this gateway, when it said
        key = f"{gateway}:{org_id}" if gateway else org_id
        return f"{base_url}/account?org={urllib.parse.quote(key)}"

    def reissue(p: Principal, entry: dict, org: str, role: str) -> tuple[str, int]:
        """A new session inside another organization, for the rest of this one's time; the old one ends."""
        ttl = max(60, int(entry["expires_at"] - time.time()))
        token = session(ctx, p.agent, list(entry.get("groups") or []), role, ttl,
                        {k: entry.get(k) for k in ("user", "email", "name")}, org=org)
        identity.revoke(identity.registry(cfg), p.token)
        return token, ttl

    @app.get("/cx/v1/console/me", include_in_schema=False)
    def me(r: Request):
        found = who(r)
        if not found:
            return JSONResponse({"detail": "not signed in"}, status_code=401)
        p, entry = found
        uid = entry.get("user")
        record = users.get(uid) if uid else None
        root = ctx.tenancy.home_of(uid) if uid and tenancy else None
        settle(ctx, root)
        held = members.memberships(ctx, uid) if uid and tenancy else []
        renewed = None
        back = held[0] if held else {"org_id": root, "role": roles_.MEMBER} if root and p.org != root else None
        if back and p.org and p.org not in {m["org_id"] for m in held}:  # removed, gone, or the hidden root
            renewed = reissue(p, entry, back["org_id"], back["role"])
            users.update(uid, org=back["org_id"], org_role=back["role"])
            p = identity.authenticate(f"Bearer {renewed[0]}", cfg)
            entry = identity.registry(cfg).get(p.token)
        chosen = (record or {}).get("default_org")
        body = {"sub": p.agent, "uid": uid, "email": entry.get("email"), "name": entry.get("name"),
                "role": roles_.normal(p.role), "admin": identity.is_admin(p), "jti": p.token,
                "org": None if ctx.tenancy.hidden(p.org or "") else p.org,  # the hidden root is never named
                "permissions": sorted(x for x in roles_.permissions(p.role) if identity.has(p, x)),
                "expires_at": entry["expires_at"], "sso": bool(spec),
                "tenant": tenant_view(ctx, uid, users.get(uid) if uid else None),
                "home": next((m["org_id"] for m in held if m["relation"] == "owner"), None),
                "default_org": chosen if chosen in {m["org_id"] for m in held} else None,
                "memberships": held, "invitations": len(members.invitations(ctx, record)) if tenancy else 0,
                "billing_url": billing_url(p.org) if any(m["org_id"] == p.org and m["relation"] == "owner"
                                                         for m in held) else None}
        out = JSONResponse(body)
        if renewed:
            cookie(out, r, *renewed)
        return out

    def person_of(r: Request) -> tuple[Principal, dict, str, dict | None] | JSONResponse:
        """The signed-in person on a console write: refused without the console's header or a session."""
        if "x-cx-console" not in r.headers:  # a cross-site page cannot send this header
            return JSONResponse({"detail": "not from the console"}, status_code=403)
        found = who(r)
        if not found or not found[1].get("user"):
            return JSONResponse({"detail": "not signed in"}, status_code=401)
        uid = found[1]["user"]
        return found[0], found[1], uid, users.get(uid)

    @app.post("/cx/v1/console/switch", include_in_schema=False)
    def switch(r: Request, req: OrgChoice):
        """Work inside another organization of one's own: the session is issued again, bound to it."""
        got = person_of(r)
        if isinstance(got, JSONResponse):
            return got
        p, entry, uid, _ = got
        chosen = next((m for m in members.memberships(ctx, uid) if m["org_id"] == req.org_id), None) \
            if tenancy else None
        if chosen is None:
            audit("sso_switch", p.agent, "forbidden")
            return JSONResponse({"detail": "you are not a member of this organization"}, status_code=403)
        token, ttl = reissue(p, entry, chosen["org_id"], chosen["role"])
        users.update(uid, org=chosen["org_id"], org_role=chosen["role"])
        audit("sso_switch", p.agent)
        out = JSONResponse({"org_id": chosen["org_id"], "role": chosen["role"]})
        cookie(out, r, token, ttl)
        return out

    @app.post("/cx/v1/console/default-org", include_in_schema=False)
    def default_org(r: Request, req: OrgChoice):
        """The organization the console opens at sign-in, for this person only; switching does not change it."""
        got = person_of(r)
        if isinstance(got, JSONResponse):
            return got
        p, _, uid, _ = got
        if tenancy is None or not any(m["org_id"] == req.org_id for m in members.memberships(ctx, uid)):
            audit("sso_default_org", p.agent, "forbidden")
            return JSONResponse({"detail": "you are not a member of this organization"}, status_code=403)
        users.update(uid, default_org=req.org_id)
        audit("sso_default_org", p.agent)
        return {"default_org": req.org_id}

    @app.get("/cx/v1/console/invitations", include_in_schema=False)
    def invitations(r: Request):
        found = who(r)
        if not found:
            return JSONResponse({"detail": "not signed in"}, status_code=401)
        uid = found[1].get("user")
        return {"invitations": members.invitations(ctx, users.get(uid) if uid else None) if tenancy else []}

    @app.post("/cx/v1/console/invitations/accept", include_in_schema=False)
    def accept(r: Request, req: OrgChoice):
        got = person_of(r)
        if isinstance(got, JSONResponse):
            return got
        p, _, uid, record = got
        try:
            row = members.accept(ctx, uid, record, req.org_id)
        except ContextgwError as e:
            audit("sso_invite_accept", p.agent, e.code)
            return JSONResponse({"detail": e.message}, status_code=e.status)
        audit("sso_invite_accept", p.agent)
        return {"org_id": row["org"], "role": row["role"], "relation": "member", "joined_at": row["joined_at"]}

    @app.post("/cx/v1/console/invitations/decline", include_in_schema=False)
    def decline(r: Request, req: OrgChoice):
        got = person_of(r)
        if isinstance(got, JSONResponse):
            return got
        p, _, _, record = got
        try:
            members.decline(ctx, record, req.org_id)
        except ContextgwError as e:
            return JSONResponse({"detail": e.message}, status_code=e.status)
        audit("sso_invite_decline", p.agent)
        return {"org_id": req.org_id, "declined": True}

    @app.get("/cx/v1/console/config", include_in_schema=False)
    def public_config():
        """What the sign-in pages need before anyone signs in: where the identity provider answers."""
        if not spec:
            return {"sso": False, "identity_url": None, "console_app_id": None}
        parts = urllib.parse.urlsplit(spec["issuer"])
        return {"sso": True, "identity_url": f"{parts.scheme}://{parts.netloc}",
                "console_app_id": spec.get("app_id") or spec["client_id"]}

    @app.post("/cx/v1/console/onboarding", include_in_schema=False)
    def onboarding(r: Request, req: Onboarding):
        """Step one makes a person's first organization and binds the session to it; later a name renames it."""
        got = person_of(r)
        if isinstance(got, JSONResponse):
            return got
        p, entry, uid, record = got
        view, root = tenant_view(ctx, uid, record), ctx.tenancy.home_of(uid)
        if not view or not view["owner"] or not root:
            return JSONResponse({"detail": "only the owner of an account sets it up"}, status_code=403)
        renewed, made = None, None
        own = {m["org_id"] for m in members.memberships(ctx, uid) if m["relation"] == "owner"}
        if req.name is not None and not own:
            from contextgw.extensions.console_orgs import create_first  # imported late: it needs the API schemas

            try:
                made = create_first(ctx, p, root, req.name)
            except ContextgwError as e:
                return JSONResponse({"detail": e.message, "code": e.code}, status_code=e.status)
            users.update(uid, org=made, org_role="admin", role="admin")
            renewed = reissue(p, entry, made, "admin")
        elif req.name is not None and p.org in own:
            ctx.tenancy.put(replace(cfg.orgs[p.org], name=req.name))
        if req.done:
            users.update(uid, onboarded_at=int(time.time()))
        audit("sso_onboarding", p.agent)
        out = JSONResponse({**tenant_view(ctx, uid, users.get(uid)), "org_id": made or p.org})
        if renewed:
            cookie(out, r, *renewed)
        return out

    @app.post(f"{prefix}/backchannel-logout", include_in_schema=False)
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
        for key, entry in list(seen.all().items()):  # a replay window of an hour is enough
            if entry["expires_at"] < time.time():
                seen.take(key)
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
        target = f"{prefix}/"  # the console sends a signed-out visitor on to the provider's sign-in page
        if spec:
            try:
                ended = identity.metadata(spec["issuer"]).get("end_session_endpoint")
            except (httpx.HTTPError, CircuitOpen, ValueError, jwt.PyJWTError):
                ended = None
            if ended:
                target = f"{ended}{'&' if '?' in ended else '?'}" + urllib.parse.urlencode({
                    "client_id": spec["client_id"], "post_logout_redirect_uri": f"{base(r)}{prefix}/"})
        out = JSONResponse({"redirect": target})
        out.delete_cookie(COOKIE, path="/cx/v1")
        return out

    @app.get(f"{prefix}/link", include_in_schema=False)
    def link(r: Request, token: str = ""):
        entry = links.take(hashlib.sha256(token.encode()).hexdigest()) if token else None
        if not entry or entry["expires_at"] < time.time():
            audit("console_link", "unknown", "unauthenticated")
            return again()
        ttl = SESSION
        session_token = session(ctx, entry["subject"], [], roles_.ADMIN, ttl, {"via": "console-link"})
        audit("console_link", entry["subject"])
        out = RedirectResponse(f"{prefix}/", status_code=303)
        cookie(out, r, session_token, ttl)
        return out
