# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Module installs in the background: a job a control plane polls, one at a time, lost when its pod stops."""
import threading
import time
from datetime import UTC, datetime, timedelta

import pytest

from contextgw.core import plugins
from contextgw.core.model import ContextgwError
from contextgw.extensions import marketplace as market
from contextgw.tenancy import jobs as jobs_
from contextgw.tenancy.jobs import Busy, ModuleJobs
from contextgw.tenancy.store import FileKeys

BASE = "/cx/v1/control"
ASYNC = {"Prefer": "respond-async"}
NAME = next(iter(plugins.MODULES))  # a module the marketplace knows


def settled(get, job_id: str, seconds: float = 5) -> dict:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        job = get(job_id)
        if job["state"] in ("succeeded", "failed"):
            return job
        time.sleep(0.02)
    raise AssertionError(f"job {job_id} did not finish")


@pytest.fixture
def held(monkeypatch, tmp_path):
    """market.install waits until released, so a test sees the job while it runs."""
    gate = threading.Event()
    monkeypatch.setattr(jobs_, "lock_file", lambda: tmp_path / ".module-job.lock")

    def install(cfg, name, version=None):
        gate.wait(5)
        return {"extra": name, "version": version or "1.0.0", "installed": True, "restart_required": True}

    monkeypatch.setattr(market, "install", install)
    yield gate
    gate.set()


@pytest.fixture
def jobs(tmp_path):
    return ModuleJobs(FileKeys(tmp_path), tmp_path / ".module-job.lock")


def test_a_job_runs_in_the_background_and_reports_its_result(jobs):
    gate = threading.Event()
    job = jobs.start("install", "vector", "1.2.0", None, lambda: gate.wait(5) and {"restart_required": True})
    assert job["state"] == "queued" and job["finished_at"] is None and job["pod"]
    time.sleep(0.1)
    assert jobs.get(job["job_id"])["state"] == "running"
    assert [j["job_id"] for j in jobs.jobs("running")] == [job["job_id"]]
    gate.set()
    done = settled(jobs.get, job["job_id"])
    assert done["state"] == "succeeded" and done["result"] == {"restart_required": True} and done["finished_at"]


def test_a_failure_names_its_code(jobs):
    def broken():
        raise ContextgwError("unavailable", "pip failed: no network")

    job = settled(jobs.get, jobs.start("install", "vector", None, None, broken)["job_id"])
    assert job["state"] == "failed" and job["error"] == {"code": "unavailable", "detail": "pip failed: no network"}
    crash = settled(jobs.get, jobs.start("update", "vector", None, None, lambda: 1 / 0)["job_id"])
    assert crash["error"]["code"] == "unavailable" and "division" in crash["error"]["detail"]


def test_the_same_key_or_module_is_the_same_job_and_another_module_waits(jobs):
    gate = threading.Event()
    first = jobs.start("install", "vector", None, "key-1", lambda: gate.wait(5) and {})
    assert jobs.start("install", "vector", None, "key-1", dict)["job_id"] == first["job_id"] == "key-1"
    assert jobs.start("install", "vector", None, "key-2", dict)["job_id"] == "key-1"
    with pytest.raises(Busy) as e:
        jobs.start("install", "ocr", None, None, dict)
    assert e.value.job["job_id"] == "key-1"
    gate.set()
    settled(jobs.get, "key-1")
    assert jobs.start("install", "ocr", None, None, dict)["extra"] == "ocr"


def test_a_job_whose_pod_stopped_beating_is_lost(jobs):
    old = (datetime.now(UTC) - timedelta(seconds=jobs_.STALE + 5)).isoformat(timespec="seconds")
    jobs.keys.put("CONTROL", {"job:gone": {"job_id": "gone", "operation": "install", "extra": "vector",
                                           "version": None, "state": "running", "started_at": old,
                                           "updated_at": old, "finished_at": None, "result": None, "error": None,
                                           "pod": "gateway-1"}})
    lost = jobs.get("gone")
    assert lost["state"] == "failed" and lost["error"]["code"] == "lost"
    assert jobs.start("install", "ocr", None, None, dict)["extra"] == "ocr"  # a lost job does not hold the queue


def test_old_finished_jobs_are_dropped_on_the_next_start(jobs):
    old = (datetime.now(UTC) - timedelta(days=8)).isoformat(timespec="seconds")
    jobs.keys.put("CONTROL", {"job:old": {"job_id": "old", "operation": "install", "extra": "x", "version": None,
                                          "state": "succeeded", "started_at": old, "updated_at": old,
                                          "finished_at": old, "result": {}, "error": None, "pod": "p"}})
    settled(jobs.get, jobs.start("install", "vector", None, None, dict)["job_id"])
    with pytest.raises(ContextgwError):
        jobs.get("old")


def test_the_control_plane_installs_a_module_in_the_background(plane, held):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    reply = plane.post(f"{BASE}/modules/install", json={"extra": NAME, "version": "1.2.0"},
                       headers={**ASYNC, "Idempotency-Key": "job-1"})
    assert reply.status_code == 202 and reply.headers["location"] == f"{BASE}/modules/jobs/job-1"
    job = reply.json()
    assert job["job_id"] == "job-1" and job["operation"] == "install" and job["extra"] == NAME
    again = plane.post(f"{BASE}/modules/install", json={"extra": NAME}, headers={**ASYNC, "Idempotency-Key": "job-1"})
    assert again.status_code == 202 and again.json()["job_id"] == "job-1"
    other = next(n for n in plugins.MODULES if n != NAME)
    busy = plane.post(f"{BASE}/modules/install", json={"extra": other}, headers=ASYNC)
    assert busy.status_code == 409 and busy.json() == {"detail": "another module job is running", "job_id": "job-1"}
    time.sleep(0.1)
    assert plane.get(f"{BASE}/modules/jobs/job-1").json()["state"] == "running"
    assert [j["job_id"] for j in plane.get(f"{BASE}/modules/jobs", params={"state": "running"}).json()["jobs"]] \
        == ["job-1"]
    held.set()
    done = settled(lambda i: plane.get(f"{BASE}/modules/jobs/{i}").json(), "job-1")
    assert done["state"] == "succeeded" and done["result"]["restart_required"] is True
    assert plane.get(f"{BASE}/modules/jobs/nope").status_code == 404
    assert plane.post(f"{BASE}/modules/install", json={"extra": "no-such-module"}, headers=ASYNC).status_code == 404
    assert plane.post(f"{BASE}/modules/install", json={"extra": NAME},
                      headers={**ASYNC, "Idempotency-Key": "bad key!"}).status_code == 400


def test_without_prefer_the_control_install_answers_when_done(plane, held):
    plane.post(f"{BASE}/connect", json={"name": "plane"})
    held.set()
    reply = plane.post(f"{BASE}/modules/install", json={"extra": NAME})
    assert reply.status_code == 200 and reply.json()["installed"] is True and "job_id" not in reply.json()
