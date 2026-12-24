# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Roles for people and what each may manage; a role never opens a space, grants alone decide what is read."""

ADMIN, DEVELOPER, MEMBER = "admin", "developer", "member"
ROLES = (ADMIN, DEVELOPER, MEMBER)  # most to least powerful
ALIASES = {"user": MEMBER, "owner": ADMIN}  # names stored before: `user`, and `owner`, which is an admin

MEMBER_CAN = frozenset({"me:view", "tokens:issue", "agents:own"})  # a member issues tokens and runs their own agents
DEVELOPER_CAN = MEMBER_CAN | {
    "spaces:create", "spaces:view", "spaces:manage", "spaces:content", "spaces:people",  # only where they may write
    "agents:view", "agents:manage", "memories:manage",  # every agent and what it remembers, not only their own
    "apps:manage", "skills:publish", "traces:view",  # traces of their own organization only
}
ADMIN_CAN = DEVELOPER_CAN | {
    "overview:view", "spaces:view", "spaces:manage", "spaces:delete", "spaces:content", "spaces:people",
    "agents:impersonate", "tokens:manage", "guardrails:view", "guardrails:edit", "access:view",
    "users:view", "users:manage", "audit:read", "traces:view", "quality:view", "models:edit", "runtime:edit",
    "modules:manage", "settings:view", "events:view",
}
PERMISSIONS: dict[str, frozenset[str]] = {ADMIN: ADMIN_CAN, DEVELOPER: DEVELOPER_CAN, MEMBER: MEMBER_CAN}


def normal(role: str | None) -> str | None:
    """A role by its current name: `user` is a member and `owner` an admin; anything unknown is none."""
    role = ALIASES.get(role, role)
    return role if role in PERMISSIONS else None


def permissions(role: str | None) -> frozenset[str]:
    return PERMISSIONS.get(normal(role) or "", frozenset())
