# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Store benchmark: seed N synthetic chunks, then time searches, a version copy and an unchanged sync check.

Usage:
  python scripts/bench.py --chunks 100000 --dsn "$DB_DSN" --qdrant "$QDRANT_URL"
Each run uses its own schema and collection, dropped afterwards.
Targets: search p95 under 50 ms at 100k chunks on Postgres; an unchanged sync check under 1 s.
"""
import argparse
import random
import statistics
import time
from dataclasses import replace

from contextgw.core import config
from contextgw.core.model import Chunk
from contextgw.db.crud import open_store
from contextgw.providers.sql import scratch

WORDS = [f"term{i}" for i in range(5000)]
DIMS = 64


def timed(fn, runs: int = 1) -> list[float]:
    out = []
    for _ in range(runs):
        start = time.perf_counter()
        fn()
        out.append((time.perf_counter() - start) * 1000)
    return out


def report(name: str, ms: list[float]) -> None:
    ms = sorted(ms)
    p95 = ms[min(len(ms) - 1, int(len(ms) * 0.95))]
    print(f"{name:<34} p50 {statistics.median(ms):9.1f} ms   p95 {p95:9.1f} ms   n={len(ms)}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--chunks", type=int, default=20_000)
    ap.add_argument("--docs-per-batch", type=int, default=500)
    ap.add_argument("--queries", type=int, default=200)
    ap.add_argument("--dsn", required=True)
    ap.add_argument("--qdrant", required=True)
    args = ap.parse_args()
    with scratch(replace(config.load(), dsn=args.dsn, qdrant_url=args.qdrant)) as cfg:
        run(args, open_store(cfg, DIMS))


def run(args, store) -> None:
    rng = random.Random(7)
    principals = [["agent:bench", "*"]]

    def vec() -> list[float]:
        return [rng.random() - 0.5 for _ in range(DIMS)]

    seeded, start = 0, time.perf_counter()
    while seeded < args.chunks:
        batch = []
        for i in range(min(args.docs_per_batch, args.chunks - seeded)):
            n = seeded + i
            acl = ["*"] if n % 10 else ["group:secret"]  # every tenth chunk is hidden from the caller
            batch.append(Chunk(f"c{n}", f"d{n // 4}", "bench", " ".join(rng.choices(WORDS, k=60)),
                               {"source": "bench", "content_hash": str(n), "last_updated": "2026-01-01T00:00:00Z"},
                               {"read": acl}, n % 4))
        store.upsert(batch, [vec() for _ in batch])
        seeded += len(batch)
    print(f"seeded {seeded} chunks in {time.perf_counter() - start:.1f} s")

    queries = [" ".join(rng.choices(WORDS, k=3)) for _ in range(args.queries)]
    report("keyword search", [timed(lambda q=q: store.search(q, None, ["bench"], principals, {}, 10))[0]
                              for q in queries])
    report("vector search", [timed(lambda: store.search("", vec(), ["bench"], principals, {}, 10))[0]
                             for _ in queries])
    report("hybrid search", [timed(lambda q=q: store.search(q, vec(), ["bench"], principals, {}, 10))[0]
                             for q in queries])
    report("unchanged sync check (hashes)", timed(lambda: store.hashes("bench"), 5))
    store.begin("bench")
    report("version copy (copy-on-write)", timed(lambda: store._write("bench")))
    store.finish("bench", ok=True, keep=5)
    report("search after versioning", [timed(lambda q=q: store.search(q, None, ["bench"], principals, {}, 10))[0]
                                       for q in queries[:50]])


if __name__ == "__main__":
    main()
