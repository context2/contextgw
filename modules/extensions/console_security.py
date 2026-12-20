# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The guardrails before content, changed from the console: identity, authorization and request limits."""

import logging
import urllib.parse
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import resolve_env
from contextgw.core.model import ContextgwError
from contextgw.extensions.console_spaces import Secret, save_setting, setting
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
    rate_per_minute: int = Field(0, ge=0)
    tokens_per_day: int = Field(0, ge=0)
    rate_store: EnvOrUrl | None = None
    webhook_secret: Secret | Literal["keep"] | None = KEEP

    @model_validator(mode="after")
    def _consistent(self):
        _no_password(self.rate_store)
        return self


def key_set(jwks: str | None) -> tuple[str, str | None]:
    """How the console names a key set: what kind it is, and where, as short as it can be said."""
    if not jwks or jwks == "auto":
        return "Discovered from the issuer", None
    if "://" in jwks:
        return "JWKS URL", public_url(jwks)
    path = Path(jwks)
    if path.is_absolute() and path.resolve().is_relative_to(Path.cwd().resolve()):
        path = path.resolve().relative_to(Path.cwd().resolve())
    return "Key file", str(path)


def current(ctx: Context) -> dict:
    """The settings as the console edits them. URLs lose any credentials."""
    cfg, saved = ctx.cfg, setting(ctx, KEY) or {}
    policy = cfg.policy if isinstance(cfg.policy, dict) else {"type": cfg.policy or "grants"}
    shown = lambda key, value: saved.get(key) or (public_url(value) if value else None)  # noqa: E731
    return {"issuer": cfg.issuer, "audience": cfg.audience, "jwks": key_set(cfg.jwks)[1] or "auto",
            "policy": policy["type"], "opa_url": shown("opa_url", policy.get("url")),
            "rate_per_minute": cfg.rate_per_minute, "tokens_per_day": cfg.tokens_per_day,
            "rate_store": shown("rate_store", cfg.rate_store), "webhook_secret": saved.get("webhook_secret"),
            "webhook_secret_set": bool(cfg.webhook_secret)}


def _apply(ctx: Context, s: dict) -> None:
    """Make settings live. Everything that can fail is built first, so a failure changes nothing."""
    cfg = ctx.cfg
    rate_store = resolve_env(s.get("rate_store"))
    try:
        limiter = RateLimiter(s["rate_per_minute"], rate_store, s["tokens_per_day"], cfg.user_rate_per_minute,
                              cfg.agent_tokens_per_day, cfg.agent_rate_per_minute)
    except Exception as e:  # a missing extra, or a store it cannot reach
        raise ContextgwError("invalid_request", f"cannot apply these settings: {type(e).__name__}") from None
    cfg.rate_per_minute, cfg.tokens_per_day, cfg.rate_store = s["rate_per_minute"], s["tokens_per_day"], rate_store
    ctx.limiter = limiter
    if s.get("webhook_secret", KEEP) != KEEP:
        cfg.webhook_secret = resolve_env(s["webhook_secret"])
    ctx.pipeline.changed()  # cached results were allowed under the old policy


@operation(SecuritySettings)
def console_set_security(ctx: Context, p, req: SecuritySettings) -> dict:
    """Change the identity, authorization and request-limit guardrails. They apply at once and are saved."""
    ctx.require(p, "guardrails:edit")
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
    """At startup: settings saved in the console replace the starting ones."""
    saved = setting(ctx, KEY)
    if saved:
        try:
            _apply(ctx, saved)
        except ContextgwError as e:
            logging.getLogger("contextgw").warning("saved guardrail settings not applied: %s", e.message)
