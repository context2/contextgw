# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Decision policies: thresholds and fallbacks per decision type, versioned; the policy owns the final outcome."""
from dataclasses import asdict, dataclass

from contextgw.core.config import INTELLIGENCE_FALLBACKS, INTELLIGENCE_POLICIES
from contextgw.core.model import ContextgwError


@dataclass
class Policy:
    enabled: bool = True
    threshold: float = 0.85  # the least confidence an automated outcome needs
    fallback: str = "human_review"  # what happens below the threshold, or when the provider is down
    minimum_score: float = 0.0  # relevance: candidates scoring below this are dropped

    def as_dict(self) -> dict:
        return asdict(self)


DEFAULTS = {kind: Policy(**spec) for kind, spec in INTELLIGENCE_POLICIES.items()}


def name_of(name: str) -> str:
    """A policy's key: the decision type with underscores, and a space or agent after the colon left as it is."""
    kind, colon, scope = name.partition(":")
    return kind.replace("-", "_") + colon + scope


def parse(raw: dict | None) -> dict[str, Policy]:
    """Policies from configuration or a request, checked; a name is a decision type or `type:space_id`."""
    out = {}
    for name, spec in (raw or {}).items():
        kind = name_of(name).split(":", 1)[0]
        if kind not in DEFAULTS:
            known = ", ".join(DEFAULTS)
            raise ContextgwError("invalid_request", f"policy '{name}': unknown decision type; known: {known}")
        spec = spec or {}
        given = {k: v for k, v in spec.items() if k in Policy.__annotations__}
        policy = Policy(**{**DEFAULTS[kind].as_dict(), **given})
        for field in ("threshold", "minimum_score"):
            if not 0 <= float(getattr(policy, field)) <= 1:
                raise ContextgwError("invalid_request", f"policy '{name}': {field} must be between 0 and 1")
        if policy.fallback not in INTELLIGENCE_FALLBACKS:
            allowed = ", ".join(INTELLIGENCE_FALLBACKS)
            raise ContextgwError("invalid_request", f"policy '{name}': fallback must be one of {allowed}")
        out[name_of(name)] = policy
    return out


def lookup(policies: dict[str, Policy], kind: str, space: str | None = None) -> Policy:
    """The policy for a decision type: the space's own when it has one, else the type's, else the default."""
    return policies.get(f"{kind}:{space}") or policies.get(kind) or DEFAULTS[kind]


def outcome(policy: Policy, confidence: float, provider_failed: bool = False) -> str:
    """accepted, or the policy's fallback when the answer is not confident enough or the provider did not answer."""
    if not policy.enabled:
        return "disabled"
    return policy.fallback if provider_failed or confidence < policy.threshold else "accepted"
