# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""An identity provider whose tokens are still verified beside the gateway's own issuer. Deprecated: the gateway's own
issuer is the only one, and this goes when the gateway becomes the authorization server for MCP and agent apps."""

import logging
from urllib.parse import urlparse

from contextgw.core.config import Config

log = logging.getLogger("contextgw")


def trusted(cfg: Config) -> dict | None:
    """The identity provider the gateway still trusts beside its own issuer, if one is configured."""
    spec = cfg.identity_provider
    return spec if spec and spec.get("issuer") else None


def name(cfg: Config) -> str | None:
    """What the console calls the identity provider."""
    spec = trusted(cfg)
    return None if not spec else str(spec.get("name") or urlparse(spec["issuer"]).hostname or "Identity Provider")


def audiences(cfg: Config) -> list[str]:
    """What `aud` may be in the provider's tokens."""
    return [(trusted(cfg) or {}).get("audience") or cfg.audience]
