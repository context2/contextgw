# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Space versions end to end: syncs build versions, rollback pins a space, snapshots survive pruning."""
import shutil
from dataclasses import replace

import pytest

from contextgw.core.model import ContextgwError, Principal
from contextgw.db.crud import open_store
from contextgw.services.context import Context

from ..conftest import DEV, ROOT

ADMIN = Principal("ops-bot", None, role="admin")


@pytest.fixture
def live(cfg, tmp_path):
    """A context whose spaces sync from a writable copy of the sample knowledge."""
    shutil.copytree(ROOT / "examples" / "knowledge", tmp_path / "knowledge")
    spaces = {sid: replace(s, path=s.path and str(tmp_path / "knowledge" / sid)) for sid, s in cfg.spaces.items()}
    return Context(replace(cfg, spaces=spaces), open_store(cfg))


def holidays(ctx) -> bool:
    return any(r["document_id"] == "holidays" for r in ctx.search(DEV, {"query": "winter holidays"})["results"])


def test_syncs_build_versions_and_rollback_pins(live):
    live.pipeline.sync()
    assert live.pipeline.status["company"]["version"] == "v1"
    live.pipeline.sync()
    assert live.pipeline.status["company"]["version"] is None  # nothing changed, so no new version
    with open(f"{live.cfg.spaces['company'].path}/holidays.md", "w") as f:
        f.write("# Holidays\nThe office closes for the winter holidays.")
    live.pipeline.sync()
    assert live.pipeline.status["company"]["version"] == "v2" and live.pipeline.status["engineering"]["version"] is None
    assert holidays(live)

    rolled = live.admin_versions(ADMIN, {"space_id": "company", "action": "rollback", "version": "v1"})
    assert rolled["active"] == "v1" and rolled["pinned"] and not holidays(live)
    live.pipeline.sync()
    assert live.pipeline.status["company"]["pinned"] and not holidays(live)  # syncs leave a pinned space alone

    live.admin_versions(ADMIN, {"space_id": "company", "action": "resume"})
    live.pipeline.sync()
    assert live.pipeline.status["company"]["version"] == "v3" and holidays(live)


def test_snapshots_and_admin_checks(live):
    live.pipeline.sync()
    snap = live.admin_versions(ADMIN, {"space_id": "engineering", "action": "snapshot", "label": "before-migration"})
    assert snap["active"] == "v2" and [v["label"] for v in snap["versions"]] == ["before-migration", None]
    listed = live.admin_versions(ADMIN, {"space_id": "engineering"})
    assert listed["space_id"] == "engineering" and listed["active"] == "v2"
    for req, code in (({"space_id": "nope"}, "not_found"), ({"space_id": "company", "action": "rollback"},
                                                            "invalid_request")):
        with pytest.raises(ContextgwError) as e:
            live.admin_versions(ADMIN, req)
        assert e.value.code == code
    with pytest.raises(ContextgwError) as e:
        live.admin_versions(DEV, {"space_id": "company"})
    assert e.value.code == "forbidden"


def test_versioning_can_be_turned_off(cfg):
    ctx = Context(replace(cfg, versions_keep=0), open_store(cfg))
    ctx.pipeline.sync()
    assert ctx.store.versions("company")["versions"] == [] and ctx.pipeline.status["company"]["version"] is None
    assert ctx.search(DEV, {"query": "onboarding"})["results"]
