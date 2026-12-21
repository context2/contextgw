# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
from dataclasses import replace

import pytest

from contextgw.core.model import ContextgwError
from tests.test_intelligence.conftest import ADMIN, DEV, OUTSIDER, context

RUNBOOK = ("# Production Kubernetes runbook\nStep by step procedure to deploy, restart and roll back a service in "
           "production. On-call engineers operate the incident rollback. Updated 2026-01-10.")


def ingest(ctx, doc_id, content=RUNBOOK, **extra):
    return ctx.ingest(DEV, {"space_id": "engineering", "document_id": doc_id, "content": content, **extra})


def test_an_ingested_document_gets_a_suggested_category_and_metadata(ictx):
    got = ingest(ictx, "prod-runbook")["intelligence"]
    assert got["category"] == "runbook" and got["suggested_space"] == "engineering"
    stored = ictx.fetch_document(DEV, {"document_id": "prod-runbook"})
    assert stored["space_id"] == "engineering"  # the suggestion never moves a document


def test_a_caller_chosen_metadata_is_never_overwritten(ictx):
    ingest(ictx, "own", metadata={"suggested_category": "mine"})
    chunks = ictx.store.chunks(["engineering"], [["*"]], document_id="own")
    assert chunks[0].metadata["suggested_category"] == "mine"


def test_a_near_duplicate_is_reported(ictx):
    ingest(ictx, "first")
    again = ingest(ictx, "second", RUNBOOK + " Reviewed.")["intelligence"]
    assert "engineering/first" in again["duplicates"]
    assert ingest(ictx, "other", "# Lunch menu\nsoup and salad on fridays")["intelligence"]["duplicates"] == []


def test_a_low_confidence_classification_goes_to_the_review_queue(ictx):
    got = ictx.intelligence_classify(DEV, {"kind": "document", "text": "zzqx wibble", "space_id": "engineering",
                                           "document_id": "odd"})
    assert got["result"]["review_required"] and got["policy"]["outcome"] == "human_review"
    queue = ictx.intelligence_reviews(ADMIN, {})["reviews"]
    assert [r["subject"] for r in queue] == ["engineering/odd"]
    resolved = ictx.intelligence_review(ADMIN, {"review_id": queue[0]["review_id"], "action": "reject"})
    assert resolved["status"] == "rejected"
    assert ictx.intelligence_usage(ADMIN)["accuracy"]["document_classification"]["accuracy"] == 0.0
    with pytest.raises(ContextgwError, match="no pending review"):
        ictx.intelligence_review(ADMIN, {"review_id": queue[0]["review_id"], "action": "approve"})


def test_only_admins_see_or_resolve_reviews(ictx):
    for call in (lambda: ictx.intelligence_reviews(DEV, {}),
                 lambda: ictx.intelligence_review(DEV, {"review_id": "rev_1", "action": "approve"})):
        with pytest.raises(ContextgwError) as e:
            call()
        assert e.value.code == "forbidden"


def test_a_document_is_classified_only_into_spaces_the_caller_may_write(ictx):
    got = ictx.intelligence_classify(DEV, {"kind": "document", "text": "budget forecast payroll for next year",
                                           "space_id": "engineering"})
    assert got["result"]["suggested_space"] == "engineering"  # finance is not writable by this caller
    with pytest.raises(ContextgwError) as e:
        ictx.intelligence_classify(OUTSIDER, {"kind": "document", "text": "x", "space_id": "engineering"})
    assert e.value.code == "forbidden"


def test_secrets_are_redacted_before_a_document_is_sent_to_the_provider(icfg):
    seen = []

    class Spy:
        name, model = "spy", None

        def ask(self, state, questions):
            seen.append(state)
            from contextgw.intelligence.provider import RulesProvider
            return RulesProvider().ask(state, questions)

    ctx = context(icfg)
    ctx.intelligence.engine.provider = Spy()
    ctx.intelligence_classify(DEV, {"kind": "document", "space_id": "engineering",
                                    "text": "deploy key AKIAIOSFODNN7EXAMPLE for the service"})
    assert seen and "AKIAIOSFODNN7EXAMPLE" not in seen[0]


def test_stale_documents_are_flagged_by_the_dates_they_carry(ictx):
    old = ictx.intelligence_classify(DEV, {"kind": "document", "text": "Runbook last reviewed 2019-03-01",
                                           "space_id": "engineering"})
    assert old["result"]["stale"] is True
    assert ictx.intelligence_classify(DEV, {"kind": "document", "text": "Runbook", "space_id": "engineering"}
                                      )["result"]["stale"] is False


def test_retrievals_are_counted_and_old_superseded_documents_are_recommended_for_review(icfg):
    ctx = context(replace(icfg, intelligence_stale_after_days=30))
    guide = "# Kubernetes deployment guide\nDeploy a service to the cluster with the rollout command and verify it."
    ctx.ingest(DEV, {"space_id": "engineering", "document_id": "guide-v1", "content": guide,
                     "metadata": {"last_updated": "2024-01-01T00:00:00Z"}})
    ctx.ingest(DEV, {"space_id": "engineering", "document_id": "guide-v3", "content": guide + " Canary first."})
    got = ctx.intelligence_lifecycle(ADMIN, {"space_id": "engineering"})
    old = next(r for r in got["recommendations"] if r["document_id"] == "guide-v1")
    assert old["newer_version"] == "guide-v3" and "superseded" in old["signals"]
    assert old["recommendation"] == "archive_after_review"
    assert ctx.search(DEV, {"query": "deployment guide"})["results"]  # still there: nothing was archived
    pending = ctx.intelligence_reviews(ADMIN, {})["reviews"]
    assert any(r["decision_type"] == "lifecycle" and r["subject"] == "engineering/guide-v1" for r in pending)
    with pytest.raises(ContextgwError):
        ctx.intelligence_lifecycle(DEV, {})
