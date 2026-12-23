# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Module installs that run in the background: a job record any replica can read, one pip at a time across pods."""
import fcntl
import logging
import os
import socket
import sys
import threading
import uuid
from collections.abc import Callable
from contextlib import suppress
from datetime import UTC, datetime, timedelta
from pathlib import Path

from contextgw.core.model import ContextgwError

log = logging.getLogger("contextgw")
OPERATIONS = ("install", "update", "uninstall")
ACTIVE = ("queued", "running")
STATES = (*ACTIVE, "succeeded", "failed")
HEARTBEAT = 10  # seconds between the updates a live job writes
STALE = 60  # seconds without one after which an unfinished job is taken as lost with its pod
KEEP = timedelta(days=7)  # finished jobs older than this are dropped on the next start
LISTED = 50  # the most jobs a listing returns
CODES = ("unavailable", "invalid_request", "not_found", "forbidden", "lost")  # what a failed job's error can name
PREFIX = "job:"  # job records sit in TENANCY_CONTROL under this and their id


def lock_file() -> Path:
    """The lock beside the installed modules: on the shared /data volume, so two pods never run pip together."""
    return Path(os.environ.get("PYTHONUSERBASE") or sys.prefix) / ".module-job.lock"


def _now() -> datetime:
    return datetime.now(UTC)


def _iso(when: datetime) -> str:
    return when.isoformat(timespec="seconds")


class Busy(Exception):
    """Another module's job is queued or running."""

    def __init__(self, job: dict):
        super().__init__("another module job is running")
        self.job = job


class ModuleJobs:
    def __init__(self, keys, lock_path: Path | None = None):
        self.keys, self.lock_path = keys, lock_path or lock_file()
        self.local = threading.Lock()  # one start at a time in this process, so two posts cannot both begin

    def _all(self) -> dict[str, dict]:
        return {k[len(PREFIX):]: v for k, v in self.keys.load("CONTROL").items() if k.startswith(PREFIX)}

    def _save(self, job: dict) -> dict:
        self.keys.put("CONTROL", {PREFIX + job["job_id"]: job})
        return job

    @staticmethod
    def _seen(job: dict) -> dict:
        """A job as it stands: an unfinished one whose pod stopped writing reads as failed with the code lost."""
        updated = datetime.fromisoformat(job["updated_at"])
        if job["state"] in ACTIVE and (_now() - updated).total_seconds() > STALE:
            return {**job, "state": "failed", "finished_at": job["updated_at"],
                    "error": {"code": "lost", "detail": f"the gateway running it ({job.get('pod')}) stopped"}}
        return job

    def get(self, job_id: str) -> dict:
        found = self.keys.load("CONTROL").get(PREFIX + job_id)
        if found is None:
            raise ContextgwError("not_found", f"no module job '{job_id}'")
        return self._seen(found)

    def jobs(self, state: str | None = None) -> list[dict]:
        """The jobs, newest first, in one state when it is named."""
        found = [self._seen(j) for j in self._all().values()]
        found = [j for j in found if state is None or j["state"] == state]
        return sorted(found, key=lambda j: j["started_at"], reverse=True)[:LISTED]

    def running(self) -> list[dict]:
        return [j for j in self.jobs() if j["state"] in ACTIVE]

    def _prune(self) -> None:
        old = [k for k, j in self._all().items() if j["state"] not in ACTIVE
               and _now() - datetime.fromisoformat(j["started_at"]) > KEEP]
        if old:
            self.keys.drop("CONTROL", [PREFIX + k for k in old])

    def start(self, op: str, extra: str, version: str | None, key: str | None, work: Callable[[], dict],
              told: Callable[[dict], None] | None = None) -> dict:
        """A new job that runs work in this process, or the one already asked for: same key, or same module."""
        if op not in OPERATIONS:
            raise ContextgwError("invalid_request", f"a module job is one of {', '.join(OPERATIONS)}")
        with self.local:
            if key:
                with suppress(ContextgwError):
                    return self.get(key)  # the same request again
            self._prune()
            for job in self.running():
                if job["extra"] == extra:
                    return job  # that module's job is already on its way
                raise Busy(job)
            now = _iso(_now())
            job = self._save({"job_id": key or uuid.uuid4().hex, "operation": op, "extra": extra, "version": version,
                              "state": "queued", "started_at": now, "updated_at": now, "finished_at": None,
                              "result": None, "error": None, "pod": socket.gethostname()})
        if told:
            told(job)
        threading.Thread(target=self._run, args=(job, work, told), name=f"module-job-{job['job_id']}",
                         daemon=True).start()
        return job

    def _run(self, job: dict, work: Callable[[], dict], told: Callable[[dict], None] | None) -> None:
        stop, guard = threading.Event(), threading.Lock()  # guard: a late beat never overwrites the outcome

        def beat() -> None:
            while not stop.wait(HEARTBEAT):
                with guard, suppress(Exception):  # a missed beat is not worth stopping the job for
                    if not stop.is_set():
                        self._save({**self.keys.load("CONTROL").get(PREFIX + job["job_id"], job),
                                    "updated_at": _iso(_now())})

        threading.Thread(target=beat, name=f"module-job-beat-{job['job_id']}", daemon=True).start()
        try:
            self.lock_path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.lock_path, "a") as held:
                fcntl.flock(held, fcntl.LOCK_EX)  # waits while another pod runs pip on the same volume
                try:
                    with guard:
                        job = self._save({**job, "state": "running", "updated_at": _iso(_now())})
                    result = work()
                    job = {**job, "state": "succeeded", "result": result}
                finally:
                    fcntl.flock(held, fcntl.LOCK_UN)
        except ContextgwError as e:
            code = e.code if e.code in CODES else "unavailable"
            job = {**job, "state": "failed", "error": {"code": code, "detail": e.message}}
        except Exception as e:  # whatever pip or the disk did, the job reports it
            log.warning("module job %s failed: %s", job["job_id"], e)
            job = {**job, "state": "failed", "error": {"code": "unavailable", "detail": str(e)[:500]}}
        with guard:
            stop.set()
            now = _iso(_now())
            job = self._save({**job, "updated_at": now, "finished_at": now})
        if told:
            told(job)
