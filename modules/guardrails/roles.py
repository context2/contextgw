# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Roles for people and what each may manage; a role never opens a space, grants alone decide what is read."""

ADMIN, DEVELOPER, MEMBER = "admin", "developer", "member"
ROLES = (ADMIN, DEVELOPER, MEMBER)  # most to least powerful
ALIASES = {"user": MEMBER, "owner": ADMIN}  # names stored before: `user`, and `owner`, which is an admin

MEMBER_CAN = frozenset({"me:view"})
DEVELOPER_CAN = MEMBER_CAN | {"spaces:create", "tokens:issue"}
ADMIN_CAN = DEVELOPER_CAN | {
    "overview:view", "spaces:view", "spaces:manage", "spaces:delete", "spaces:content", "spaces:people",
    "agents:view", "agents:manage", "tokens:manage", "guardrails:view", "guardrails:edit", "access:view",
    "users:view", "users:manage", "audit:read", "traces:view", "quality:view", "models:edit", "runtime:edit",
    "modules:manage", "apps:manage", "settings:view", "memories:manage", "events:view",
}
PERMISSIONS: dict[str, frozenset[str]] = {ADMIN: ADMIN_CAN, DEVELOPER: DEVELOPER_CAN, MEMBER: MEMBER_CAN}

DESCRIPTIONS = {
    ADMIN: "Manages people, spaces, agents, guardrails, models, modules and the audit log.",
    DEVELOPER: "Creates spaces, connects sources and issues tokens for agents, within their own access.",
    MEMBER: "Searches and asks, keeps their own memories and tokens, and reads the spaces they are given.",
}


def normal(role: str | None) -> str | None:
    """A role by its current name: `user` is a member and `owner` an admin; anything unknown is none."""
    role = ALIASES.get(role, role)
    return role if role in PERMISSIONS else None


def permissions(role: str | None) -> frozenset[str]:
    return PERMISSIONS.get(normal(role) or "", frozenset())
