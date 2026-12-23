# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The console copy check: it passes today and refuses long, computed or actionless empty states."""
import importlib.util

import pytest

from ..conftest import ROOT


def script():
    spec = importlib.util.spec_from_file_location("contextgw_check_copy", ROOT / "scripts" / "check_copy.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_console_passes_its_copy_check():
    assert script().main() == 0


@pytest.mark.parametrize("part, fault", [
    ('<EmptyBlock title="No spaces yet" description="Spaces hold what agents read." action={x} />', None),
    ('<EmptyBlock title="Nothing" description="Spaces hold what agents read." action={x} />', "title"),
    ('<EmptyBlock title="No spaces yet." description="Spaces hold what agents read." action={x} />', "title"),
    ('<EmptyBlock title="No spaces yet" description="Create a space, add files and choose readers." action={x} />',
     "description"),
    ('<EmptyBlock title="No spaces yet" description="Two here. Two more." action={x} />', "description"),
    ('<EmptyBlock title="No spaces yet" description="Spaces hold what agents read." />', "no action"),
    ('<EmptyBlock title={name} description="Spaces hold what agents read." action={x} />', "computed"),
    ('<EmptyBlock title={a ? \'No files yet\' : \'Empty folder\'} description="Upload one." action={x} />', None),
])
def test_an_empty_state_is_judged_by_the_rule(part, fault):
    problems: list[str] = []
    script().judge("x.tsx:1", part, problems)
    assert (not problems) if fault is None else (len(problems) == 1 and fault in problems[0])
