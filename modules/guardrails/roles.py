# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Roles for people and what each may manage. A role is a named bundle of permissions; space grants still alone decide
what a person may read, so no role here opens a space."""

OWNER, ADMIN, DEVELOPER, MEMBER = "owner", "admin", "developer", "member"
ROLES = (OWNER, ADMIN, DEVELOPER, MEMBER)  # most to least powerful
ALIASES = {"user": MEMBER}  # the name before roles: tokens and people stored it

MEMBER_CAN = frozenset({"me:view"})
DEVELOPER_CAN = MEMBER_CAN | {"spaces:create", "tokens:issue"}
ADMIN_CAN = DEVELOPER_CAN | {
    "overview:view", "spaces:view", "spaces:manage", "spaces:delete", "spaces:content", "spaces:people",
    "agents:view", "agents:manage", "tokens:manage", "guardrails:view", "guardrails:edit", "access:view",
    "users:view", "users:manage", "audit:read", "traces:view", "quality:view", "models:edit", "runtime:edit",
    "modules:manage", "apps:manage", "orgs:manage", "settings:view", "memories:manage", "events:view",
}
OWNER_CAN = ADMIN_CAN | {"orgs:delete", "users:owners"}

PERMISSIONS: dict[str, frozenset[str]] = {
    OWNER: OWNER_CAN, ADMIN: ADMIN_CAN, DEVELOPER: DEVELOPER_CAN, MEMBER: MEMBER_CAN}

DESCRIPTIONS = {
    OWNER: "Everything an admin can, and may delete organizations and change who owns the gateway.",
    ADMIN: "Manages people, spaces, agents, guardrails, models, modules and the audit log.",
    DEVELOPER: "Creates spaces, connects sources and issues tokens for agents, within their own access.",
    MEMBER: "Searches and asks, keeps their own memories and tokens, and reads the spaces they are given.",
}


def normal(role: str | None) -> str | None:
    """A role by its current name: `user` is a member; anything unknown is none."""
    role = ALIASES.get(role, role)
    return role if role in PERMISSIONS else None


def permissions(role: str | None) -> frozenset[str]:
    return PERMISSIONS.get(normal(role) or "", frozenset())


def outranks(role: str | None, other: str | None) -> bool:
    """Whether the first role is above the second, for who may change whose role."""
    first, second = normal(role), normal(other)
    return first is not None and (second is None or ROLES.index(first) < ROLES.index(second))
