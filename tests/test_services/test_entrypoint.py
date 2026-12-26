# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The image's entrypoint: on TERM the gateway drains before the services stop; one process exiting stops them all."""
import os
import shutil
import signal
import subprocess
import time
from pathlib import Path

import pytest

ENTRYPOINT = Path(__file__).resolve().parents[2] / "deploy" / "image" / "entrypoint.sh"
SERVICE = """#!/bin/bash
[ "$1" = "$DIE" ] && { sleep 1; echo "$1 died" >> "$LOG"; exit 3; }
sleep 1000 & kid=$!
trap 'kill $kid; echo "$1 stopped" >> "$LOG"; exit 0' TERM
wait
"""
GATEWAY = """#!/bin/bash
sleep 1000 & kid=$!
trap 'echo "cx draining" >> "$LOG"; sleep 1; kill $kid; echo "cx drained" >> "$LOG"; exit 143' TERM
echo "cx started" >> "$LOG"
wait
"""

pytestmark = pytest.mark.skipif(not shutil.which("setsid"), reason="needs setsid, as the image has")


@pytest.fixture
def fake(tmp_path):
    """Stand-ins for the bundled services and the gateway, which write what happens to them into a log."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / "service").write_text(SERVICE)
    (bin_dir / "cx").write_text(GATEWAY)
    (bin_dir / "python").write_text(f"#!/bin/bash\necho {tmp_path}/no-modules\n")
    for name in ("valkey-server", "nats-server", "opa"):
        (bin_dir / name).write_text(f"#!/bin/bash\nexec service {name}\n")
    for script in bin_dir.iterdir():
        script.chmod(0o755)
    log = tmp_path / "log"
    log.touch()
    env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "LOG": str(log)}
    env.pop("BLOB_URL", None)
    env.pop("OTLP_ENDPOINT", None)
    return env, log


def wait_for(log: Path, line: str) -> None:
    for _ in range(100):
        if line in log.read_text():
            return
        time.sleep(0.05)
    raise AssertionError(f"{line!r} never appeared in {log.read_text()!r}")


def test_term_drains_the_gateway_before_the_services_stop(fake):
    env, log = fake
    run = subprocess.Popen(["bash", str(ENTRYPOINT), "serve"], env=env)
    wait_for(log, "cx started")
    run.send_signal(signal.SIGTERM)
    assert run.wait(20) == 143  # the gateway's own exit code
    lines = log.read_text().splitlines()
    assert lines.index("cx drained") < min(lines.index(f"{s} stopped") for s in ("valkey-server", "nats-server", "opa"))


def test_a_service_that_exits_stops_the_gateway_and_the_container(fake):
    env, log = fake
    run = subprocess.run(["bash", str(ENTRYPOINT), "serve"], env={**env, "DIE": "nats-server"}, timeout=20)
    assert run.returncode != 0
    lines = log.read_text().splitlines()
    assert lines.index("nats-server died") < lines.index("cx drained") < lines.index("valkey-server stopped")
