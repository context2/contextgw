# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""No admin operation is left unguarded: each console and admin operation checks a permission first."""
import ast
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GUARDS = {"require", "require_admin", "require_space", "require_agent", "_require_spaces", "_require_write",
          "_session_person", "_allowed"}
OPEN: set[str] = set()  # an operation that is open on purpose is named here, with the reason beside it


def operations():
    for path in [*(ROOT / "modules").rglob("*.py"), *(ROOT / "src").rglob("*.py")]:
        for node in ast.walk(ast.parse(path.read_text())):
            if not isinstance(node, ast.FunctionDef) or not node.name.startswith(("console_", "admin_")):
                continue
            decorated = any("operation" in ast.unparse(d) for d in node.decorator_list)
            if decorated:
                yield path.relative_to(ROOT), node


def calls(node):
    for inner in ast.walk(node):
        if isinstance(inner, ast.Call):
            target = inner.func
            yield target.attr if isinstance(target, ast.Attribute) else getattr(target, "id", "")


def test_every_console_and_admin_operation_checks_a_permission():
    found = list(operations())
    assert len(found) > 40  # the scan reaches the operations
    unguarded = [f"{path}:{node.name}" for path, node in found
                 if node.name not in OPEN and not GUARDS & set(calls(node))]
    assert not unguarded, f"operations without a permission check: {unguarded}"
