# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Control adapter 3: people and their tenants, the agent tokens issued here, and the gateway's intelligence."""
import re
from dataclasses import replace
from datetime import UTC, datetime

from contextgw.api.v1 import schemas as rq
from contextgw.core.config import INTELLIGENCE_OPT_IN
from contextgw.core.model import ContextgwError, Principal, lineage
from contextgw.extensions import console_members as members
from contextgw.guardrails import identity
from contextgw.providers.users import table as users_table
from contextgw.services.context import Context
from contextgw.tenancy.control import _stamp, extension

PERSON = r"^u_[0-9a-f]{24}$"  # a person's key in the users table


class Features(rq.Request):
    features: dict[str, bool]


class Policies(rq.Request):
    policies: dict[str, dict]


def registered(ctx: Context, org: str | None) -> list[dict]:
    """The agent tokens issued on this gateway, one row per agent and organization, revoked ones counted."""
    from contextgw.guardrails.identity import tokens

    reg = identity.registry(ctx.cfg)
    found: dict[tuple[str, str], dict] = {}
    now = datetime.now(UTC).timestamp()
    for entry in (tokens(reg).values() if reg is not None else ()):
        if entry.get("kind") in ("session", "personal", "oauth"):
            continue
        where = ctx.tenancy.first_visible(entry.get("org") or ctx.cfg.default_org)  # never a hidden root
        if org and where != org:
            continue
        row = found.setdefault((entry["subject"], where), {
            "subject": entry["subject"], "org": where, "owner": entry.get("owner"), "tokens_active": 0,
            "tokens_total": 0, "issued_at": None, "expires_at": None, "last_used_at": None, "revoked": True})
        live = not entry.get("revoked_at") and entry.get("expires_at", 0) > now
        row["tokens_total"] += 1
        row["tokens_active"] += live
        row["revoked"] = row["revoked"] and bool(entry.get("revoked_at"))
        for field, pick in (("issued_at", max), ("expires_at", max), ("last_used_at", max)):
            values = [v for v in (row[field], _stamp(entry.get(field))) if v]
            row[field] = pick(values) if values else None
    return sorted(found.values(), key=lambda r: (r["org"], r["subject"]))


def mount(api, ctx: Context, C, audited, need_connection) -> None:
    """Add the people and intelligence routes to the control API."""
    cfg, tenancy = ctx.cfg, ctx.tenancy

    def person(uid: str) -> dict:
        if not re.match(PERSON, uid):
            raise ContextgwError("not_found", "no such person")
        found = users_table(cfg, "users").get(uid)
        if found is None:
            raise ContextgwError("not_found", "no such person")
        return found

    @api.get("/people/{uid}")
    def get_person(claims: C, uid: str):
        """What one person sees: their own tenant's organizations, those they joined, and invites waiting."""
        need_connection()
        found = person(uid)

        audited(claims, "people")
        return {"uid": uid, "sub": found.get("sub"), "iss": found.get("iss"), "email": found.get("email"),
                "name": found.get("name"), "home": tenancy.home_of(uid), "memberships": members.memberships(ctx, uid),
                "invites": [{**i, "expires_at": _stamp(i["expires_at"])}
                            for i in members.invitations_for(ctx, members.verified_email(found))]}

    @api.delete("/people/{uid}")
    def delete_person(claims: C, uid: str, purge: bool = False):
        """Delete a person and their tenant: its organizations, memberships, invites, sessions and tokens."""
        need_connection()
        try:
            found = person(uid)
        except ContextgwError:
            return {"uid": uid, "deleted": False}
        home = tenancy.home_of(uid)
        tree = [home, *tenancy.descendants(home)] if home else []
        held = [sid for sid, s in cfg.spaces.items() if s.org in tree]
        if held and not purge:
            raise ContextgwError("conflict", f"this person's organizations hold {len(held)} spaces: send purge=true")
        order = sorted(tree, key=lambda o: -len(lineage(cfg.orgs, o) or ()))  # children before their parents
        owner = Principal(f"control:{claims['sub']}", role="admin")
        for org_id in order:
            for space_id in [sid for sid, s in cfg.spaces.items() if s.org == org_id]:
                extension("console_spaces").console_delete_space(ctx, replace(owner, org=org_id),
                                                                 {"space_id": space_id})
            tenancy.remove(org_id, 0)
        gone = set(tree)
        joined = users_table(cfg, "members")
        for key, m in joined.all().items():
            if m.get("uid") == uid or m.get("org") in gone:
                joined.take(key)

        email = members.verified_email(found) or (found.get("email") or "").lower()
        for i in members.invites(ctx).values():
            if i["email"] == email or i["org"] in gone:
                users_table(cfg, "invites").take(i["key"])
        reg, revoked = identity.registry(cfg), 0
        for jti, entry in (reg.all().items() if reg is not None else ()):
            mine = entry.get("user") == uid or entry.get("owner") == uid or entry.get("org") in gone
            if mine and not entry.get("revoked_at"):
                identity.revoke(reg, jti)
                revoked += 1
        users_table(cfg, "users").take(uid)
        audited(claims, "delete_person", home, detail=f"{len(tree)} organizations, {len(held)} spaces, "
                                                      f"{revoked} tokens")
        return {"uid": uid, "deleted": True, "orgs": order, "purged_spaces": held, "revoked_tokens": revoked}

    @api.get("/intelligence")
    def intelligence(claims: C):
        """The gateway's intelligence: on or off, its provider, features and policies; for the operator only."""
        need_connection()
        engine = ctx.intelligence.engine
        described = engine.describe()
        spec = cfg.intelligence_provider
        kind = spec if isinstance(spec, str) else (spec or {}).get("type", "rules")
        model = getattr(engine.provider, "model", None) if engine.provider is not None else None
        usage = engine.store.usage(cfg.intelligence_price_per_million)
        return {"enabled": engine.enabled, "provider": {"type": kind or "rules", "model": model},
                "features": dict(engine.features), "opt_in": list(INTELLIGENCE_OPT_IN),
                "policy_version": described["policy_version"], "policies": described["policies"],
                "by_type": usage["by_type"],
                "settings": {"cache_ttl": cfg.intelligence_cache_ttl, "max_candidates": cfg.intelligence_max_candidates,
                             "price_per_million": cfg.intelligence_price_per_million,
                             "snippet_chars": cfg.intelligence_snippet_chars}}

    @api.put("/intelligence/features")
    def intelligence_features(claims: C, req: Features):
        need_connection()
        try:
            out = ctx.intelligence.engine.set_features(req.features, f"control:{claims['sub']}")
        except ContextgwError as e:
            audited(claims, "intelligence", error=e.code, detail="features")
            raise
        audited(claims, "intelligence", detail="features")
        return {"features": out}

    @api.put("/intelligence/policies")
    def intelligence_policies(claims: C, req: Policies):
        need_connection()
        try:
            version = ctx.intelligence.engine.set_policies(req.policies, f"control:{claims['sub']}")
        except ContextgwError as e:
            audited(claims, "intelligence", error=e.code, detail="policies")
            raise
        audited(claims, "intelligence", detail="policies")
        return {"version": version["version"], "policies": version["policies"]}
