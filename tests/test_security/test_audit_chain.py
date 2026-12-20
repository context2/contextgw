# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The audit log's hash chain, and no indexing context in results."""
from pathlib import Path

from contextgw.guardrails.audit import verify

from ..conftest import DEV, OUTSIDER


def test_the_chain_detects_an_edited_or_removed_line(ctx, cfg):
    for _ in range(3):
        ctx.search(DEV, {"query": "deploy"})
    log = Path(cfg.audit)
    lines = log.read_text().splitlines(keepends=True)
    assert verify(cfg.audit) == (len(lines), None)
    log.write_text("".join([lines[0].replace("dev-assistant", "someone-else"), *lines[1:]]))
    assert verify(cfg.audit)[1] == 2
    log.write_text("".join([lines[0], *lines[2:]]))
    assert verify(cfg.audit)[1] == 2


def test_results_never_carry_the_indexing_context(ctx):
    hits = ctx.search(OUTSIDER, {"query": "legacy billing api key", "top_k": 10})["results"]
    assert hits and all("context" not in h["metadata"] for h in hits)
    assert "51HxQabcdef0123456789" not in str(hits)
    document = ctx.fetch_document(OUTSIDER, {"document_id": "legacy-billing"})
    assert "51HxQabcdef0123456789" not in str(document) and "51Hx" not in str(document["metadata"])
