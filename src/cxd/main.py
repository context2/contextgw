# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Command line: serve, reindex, eval, train, token."""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from cxd.core import config, security
from cxd.core.config import Config


def serve(cfg: Config, args) -> None:
    import uvicorn

    from cxd.gateway.main import build_app
    uvicorn.run(build_app(cfg), host=args.host, port=args.port)


def reindex(cfg: Config, args) -> None:
    from cxd.db.crud import open_store
    from cxd.services.ingest.pipeline import sync
    from cxd.services.retrieval.embed import load_embedder
    embedder = load_embedder(cfg)
    print(f"indexed {sync(open_store(cfg, embedder and embedder.dimensions), cfg, embedder)} chunks")


def evaluate(cfg: Config, args) -> None:
    from cxd.services.quality.evaluate import evaluate_with, load_cases, passed
    from cxd.services.retrieval.embed import load_embedder
    report = evaluate_with(cfg, load_embedder(cfg), load_cases(args.golden or cfg.golden), args.k)
    print(json.dumps(report, indent=2))
    sys.exit(0 if passed(report, args.min_recall, args.min_mrr) else 1)


def train(cfg: Config, args) -> None:
    from cxd.db.crud import open_store
    from cxd.services.ingest.pipeline import sync
    from cxd.services.quality.evaluate import evaluate_with, load_cases
    from cxd.services.quality.train import finetune, training_pairs
    from cxd.services.retrieval.embed import SentenceEmbedder

    store = open_store(cfg)
    sync(store, cfg)
    pairs = training_pairs(store, list(cfg.spaces))
    print(f"training on {len(pairs)} pairs from {len(cfg.spaces)} spaces")
    finetune(pairs, args.base, args.out, args.epochs, args.batch_size)
    if golden := args.golden or cfg.golden:
        cases, k = load_cases(golden), args.k
        candidates = {"keyword only": None, args.base: SentenceEmbedder(args.base),
                      args.out: SentenceEmbedder(args.out)}
        for name, embedder in candidates.items():
            r = evaluate_with(cfg, embedder, cases, k)
            print(f"{name:<48} recall@{k}={r[f'recall@{k}']:.3f}  mrr={r['mrr']:.3f}  leaks={len(r['leaks'])}")
    print(f"to use it, set pipeline.embedder: {args.out}")


def token(cfg: Config, args) -> None:
    if "://" in cfg.jwks:
        sys.exit("token minting needs a local JWKS file (identity.jwks)")
    print(security.mint(Path(cfg.jwks).parent, args.sub, groups=args.group, act=args.act, aud=cfg.audience,
                        iss=cfg.issuer, ttl=args.ttl))


def main() -> None:
    ap = argparse.ArgumentParser(prog="cx", description="Context Gateway")
    ap.add_argument("-c", "--config", default=os.environ.get("CX_CONFIG", "cx.yaml"))
    sub = ap.add_subparsers(dest="cmd")

    p = sub.add_parser("serve", help="run the REST + MCP server (default)")
    p.add_argument("--host", default=os.environ.get("HOST", "0.0.0.0"))
    p.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8080)))
    p.set_defaults(run=serve)

    sub.add_parser("reindex", help="sync knowledge into the store and exit").set_defaults(run=reindex)

    p = sub.add_parser("eval", help="score retrieval on the golden set; non-zero exit on leaks or low scores")
    p.add_argument("--golden")
    p.add_argument("--k", type=int, default=5)
    p.add_argument("--min-recall", type=float, default=0.0)
    p.add_argument("--min-mrr", type=float, default=0.0)
    p.set_defaults(run=evaluate)

    p = sub.add_parser("train", help="fine-tune the embedding model on your knowledge, then compare")
    p.add_argument("--base", default="sentence-transformers/all-MiniLM-L6-v2")
    p.add_argument("--out", default="models/cx-embedder")
    p.add_argument("--epochs", type=int, default=1)
    p.add_argument("--batch-size", type=int, default=16)
    p.add_argument("--golden")
    p.add_argument("--k", type=int, default=5)
    p.set_defaults(run=train)

    p = sub.add_parser("token", help="mint a development token (local key set only)")
    p.add_argument("sub")
    p.add_argument("--group", action="append", default=[])
    p.add_argument("--act", help="end user the agent acts for")
    p.add_argument("--ttl", type=int, default=3600)
    p.set_defaults(run=token)

    args = ap.parse_args(sys.argv[1:] or ["serve"])
    cfg = config.load(args.config)
    if "://" not in cfg.jwks and not Path(cfg.jwks).exists():
        security.ensure_dev_keys(Path(cfg.jwks).parent)
    args.run(cfg, args)
