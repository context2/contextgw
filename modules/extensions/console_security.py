# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""The guardrails before content, changed from the console: identity, authorization and request limits.

The configuration file only gives their starting values. A change applies at once, is saved with the console's other
settings, and outlasts a restart. Two rules keep it safe:
- a change that would refuse the admin making it (their token, or their admin grant) is rejected, so no one locks
  themselves out;
- secrets and credentialed URLs are only ever `env:NAME` references, never values."""

import logging
import urllib.parse
from dataclasses import replace
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import resolve_env
from contextgw.core.model import ContextgwError
from contextgw.extensions.console_spaces import Grant, Secret, save_setting, setting
from contextgw.guardrails.identity import authenticate
from contextgw.guardrails.request import RateLimiter
from contextgw.providers.resilience import public_url
from contextgw.services.context import Context, operation

KEY = "security"
KEEP = "keep"  # the webhook secret field's value for "leave it as it is", since the console never sees it
EnvOrUrl = Annotated[str, StringConstraints(pattern=r"^(env:[A-Za-z_][A-Za-z0-9_]*|(https?|valkey|redis|rediss)://\S+)$")]


def _no_password(url: str | None) -> None:
    if url and "://" in url and urllib.parse.urlsplit(url).password is not None:
        raise ValueError("a URL with a password must be an env:NAME reference")


class SecuritySettings(rq.Request):
    issuer: Annotated[str, StringConstraints(min_length=1)]
    audience: Annotated[str, StringConstraints(min_length=1)]
    jwks: Annotated[str, StringConstraints(min_length=1)] = "auto"  # a JWKS URL, a key file, or auto (discovery)
    admin: list[Grant] = Field(min_length=1)
    rate_per_minute: int = Field(0, ge=0)
    tokens_per_day: int = Field(0, ge=0)
    rate_store: EnvOrUrl | None = None
    webhook_secret: Secret | Literal["keep"] | None = KEEP

    @model_validator(mode="after")
    def _consistent(self):
        _no_password(self.rate_store)
        return self


def key_set(jwks: str | None) -> tuple[str, str | None]:
    """How the console names a key set: what kind it is, and where, as short as it can be said. A key file inside
    the directory the gateway runs in is shown relative to it; a URL loses any credentials."""
    if not jwks or jwks == "auto":
        return "Discovered from the issuer", None
    if "://" in jwks:
        return "JWKS URL", public_url(jwks)
    path = Path(jwks)
    if path.is_absolute() and path.resolve().is_relative_to(Path.cwd().resolve()):
        path = path.resolve().relative_to(Path.cwd().resolve())
    return "Key file", str(path)


def current(ctx: Context) -> dict:
    """The settings as the console edits them. URLs lose any credentials; the webhook secret is never shown, only
    its env reference when the console set it."""
    cfg, saved = ctx.cfg, setting(ctx, KEY) or {}
    policy = cfg.policy if isinstance(cfg.policy, dict) else {"type": cfg.policy or "grants"}
    shown = lambda key, value: saved.get(key) or (public_url(value) if value else None)  # noqa: E731
    return {"issuer": cfg.issuer, "audience": cfg.audience, "jwks": key_set(cfg.jwks)[1] or "auto",
            "policy": policy["type"], "opa_url": shown("opa_url", policy.get("url")), "admin": list(cfg.admin),
            "rate_per_minute": cfg.rate_per_minute, "tokens_per_day": cfg.tokens_per_day,
            "rate_store": shown("rate_store", cfg.rate_store), "webhook_secret": saved.get("webhook_secret"),
            "webhook_secret_set": bool(cfg.webhook_secret)}


def _keys(jwks: str) -> str:
    """A key set as the identity guardrail reads it: env references resolved, and a key file made absolute, so it
    does not depend on the directory the gateway was started in."""
    jwks = resolve_env(jwks)
    return jwks if jwks == "auto" or "://" in jwks else str(Path(jwks).resolve())


def _apply(ctx: Context, s: dict) -> None:
    """Make settings live. Everything that can fail is built first, so a failure changes nothing."""
    cfg = ctx.cfg
    rate_store = resolve_env(s.get("rate_store"))
    try:
        limiter = RateLimiter(s["rate_per_minute"], rate_store, s["tokens_per_day"], cfg.user_rate_per_minute)
    except Exception as e:  # a missing extra, or a store it cannot reach
        raise ContextgwError("invalid_request", f"cannot apply these settings: {type(e).__name__}") from None
    cfg.issuer, cfg.audience, cfg.jwks = s["issuer"], s["audience"], _keys(s["jwks"])
    cfg.admin = list(s["admin"])
    cfg.rate_per_minute, cfg.tokens_per_day, cfg.rate_store = s["rate_per_minute"], s["tokens_per_day"], rate_store
    ctx.limiter = limiter
    if s.get("webhook_secret", KEEP) != KEEP:
        cfg.webhook_secret = resolve_env(s["webhook_secret"])
    ctx.pipeline.changed()  # cached results were allowed under the old policy


def check_lockout(ctx: Context, s: SecuritySettings, authorization: str | None) -> None:
    """Refuse settings under which the admin making the change could no longer sign in or reach the console."""
    trial = replace(ctx.cfg, issuer=s.issuer, audience=s.audience, jwks=_keys(s.jwks), admin=list(s.admin))
    try:
        p = authenticate(authorization, trial)
    except ContextgwError:
        raise ContextgwError("invalid_request",
                             "your own token would be refused with this issuer, audience and key set; "
                      "change them so you can still sign in") from None
    if not p.can(trial.admin):
        raise ContextgwError("invalid_request",
                             "you would lose admin access; keep a grant you hold in the admin grants")


@operation(SecuritySettings)
def console_set_security(ctx: Context, p, req: SecuritySettings) -> dict:
    """Change the identity, authorization and request-limit guardrails. They apply at once and are saved."""
    ctx.require_admin(p)
    s = req.model_dump()
    previous = setting(ctx, KEY) or {}
    if s["webhook_secret"] == KEEP:  # keep what there is: a reference saved earlier, or the starting secret
        s.pop("webhook_secret")
        if "webhook_secret" in previous:
            s["webhook_secret"] = previous["webhook_secret"]
    _apply(ctx, s)
    save_setting(ctx, KEY, s)
    return current(ctx)


def load(ctx: Context) -> None:
    """At startup: settings saved in the console replace the starting ones. If they no longer apply, the starting
    ones stay, so a bad save never stops the gateway."""
    saved = setting(ctx, KEY)
    if saved:
        try:
            _apply(ctx, saved)
        except ContextgwError as e:
            logging.getLogger("contextgw").warning("saved guardrail settings not applied: %s", e.message)
