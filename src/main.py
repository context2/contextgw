# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Command line: serve, reindex, eval, train, token, store checks and marketplace modules."""
import json
import os
import sys
from pathlib import Path
from typing import Annotated

import truststore
import typer

from contextgw.core import config
from contextgw.core.config import Config
from contextgw.core.model import ContextgwError
from contextgw.extensions import key_commands, login_commands
from contextgw.guardrails import identity as security

app = typer.Typer(help="Context Gateway", add_completion=False)
state: dict[str, Config] = {}
ConfigFile = Annotated[str | None, typer.Option("-c", "--config", envvar="GATEWAY_VALUES")]


# -c and GATEWAY_VALUES take a file or the YAML text itself; with neither, config.load reads ./values.yaml.
@app.callback(invoke_without_command=True)
def main(ctx: typer.Context, config_path: ConfigFile = None):  # none: ./values.yaml if present, else built-in defaults
    truststore.inject_into_ssl()  # every outbound TLS call trusts the OS certificate store, as company proxies need
    if ctx.invoked_subcommand == "conformance":  # checks a remote provider: no local configuration
        return
    try:
        cfg = state["cfg"] = config.load(config_path)
    except config.ConfigError as e:
        typer.echo(f"error: {e}", err=True)
        raise typer.Exit(1) from None
    if cfg.jwks not in (None, "auto") and "://" not in cfg.jwks and not Path(cfg.jwks).exists():
        security.ensure_dev_keys(Path(cfg.jwks).parent)
    if ctx.invoked_subcommand is None:  # bare `cx` serves
        serve()


@app.command()
def check():
    """Read the configuration and exit: 0 when it is valid. Deploys run it before replacing a running gateway."""
    typer.echo("configuration ok")


@app.command()
def serve(host: str = os.environ.get("HOST", "0.0.0.0"), port: int = int(os.environ.get("PORT", 8080))):
    """Run the REST + MCP server (the default)."""
    import uvicorn

    from contextgw.gateway.main import build_app
    uvicorn.run(build_app(state["cfg"]), host=host, port=port)


def opened(embed: bool = True):
    """The configured store and embedder (none: keyword only); the store is made for the embedder's dimensions."""
    from contextgw.db.crud import open_store
    from contextgw.services.retrieval.models import load_embedder
    embedder = load_embedder(state["cfg"]) if embed else None
    return open_store(state["cfg"], embedder and embedder.dimensions), embedder


def synced(embed: bool = True):
    """The configured store, synced."""
    from contextgw.services.ingest.pipeline import sync
    store, embedder = opened(embed)
    return store, sync(store, state["cfg"], embedder)


@app.command()
def reindex():
    """Sync knowledge into the store and exit."""
    print(f"indexed {synced()[1]} chunks")


@app.command("eval")
def evaluate(golden: str | None = None, k: int = 5, min_recall: float = 0.0, min_mrr: float = 0.0,
             compare: Annotated[str | None, typer.Option(help="setting=a,b e.g. contextualizer=none,lead")] = None):
    """Score retrieval on the golden set; non-zero exit on leaks or low scores."""
    from contextgw.extensions.quality import evaluate_with, load_cases, passed
    from contextgw.services.retrieval.models import load_embedder
    cfg = state["cfg"]
    if compare:
        from contextgw.extensions.quality import compare_settings
        sys.exit(compare_settings(cfg, compare, load_cases(golden or cfg.golden), k))
    report = evaluate_with(cfg, load_embedder(cfg), load_cases(golden or cfg.golden), k)
    print(json.dumps(report, indent=2))
    sys.exit(0 if passed(report, min_recall, min_mrr) else 1)


@app.command()
def train(base: str = "sentence-transformers/all-MiniLM-L6-v2", out: str = "models/contextgw-embedder", epochs: int = 1,
          batch_size: int = 16, golden: str | None = None, k: int = 5):
    """Fine-tune the embedding model on your knowledge, then compare."""
    from contextgw.extensions.quality import evaluate_with, finetune, load_cases, training_pairs
    from contextgw.models.embedders import SentenceEmbedder
    cfg = state["cfg"]
    store, _ = synced(embed=False)
    pairs = training_pairs(store, list(cfg.spaces))
    print(f"training on {len(pairs)} pairs from {len(cfg.spaces)} spaces")
    finetune(pairs, base, out, epochs, batch_size)
    golden = golden or cfg.golden
    if not golden:
        return
    compared = {"keyword only": None, base: SentenceEmbedder(base), out: SentenceEmbedder(out)}
    for name, embedder in compared.items():
        r = evaluate_with(cfg, embedder, load_cases(golden), k)
        print(f"{name:<48} recall@{k}={r[f'recall@{k}']:.3f}  mrr={r['mrr']:.3f}  leaks={len(r['leaks'])}")
    print(f"to use it, set pipeline.embedder: {out}")


def versioned(space: str, action: str, *args) -> None:
    """Run one version action on a space through the configured store, and print its registry."""
    if space not in state["cfg"].spaces:
        sys.exit(f"unknown space '{space}'")
    try:
        print(json.dumps(getattr(opened()[0], action)(space, *args), indent=2))
    except ContextgwError as e:
        sys.exit(e.message)


@app.command()
def versions(space: str):
    """List a space's versions and which one is active."""
    versioned(space, "versions")


@app.command()
def snapshot(space: str, label: str = "snapshot"):
    """Freeze a space's current content as a labelled version that is never pruned."""
    versioned(space, "snapshot", label)


@app.command()
def rollback(space: str, to: Annotated[str, typer.Option(help="version to serve, e.g. v3")]):
    """Serve an earlier version again; the space is pinned (syncs skip it) until `cx resume`."""
    versioned(space, "rollback", to)


@app.command()
def resume(space: str):
    """Let syncs update a rolled-back space again."""
    versioned(space, "resume")


@app.command()
def token(sub: str, group: Annotated[list[str] | None, typer.Option(help="repeatable")] = None,
          act: Annotated[str | None, typer.Option(help="end user the agent acts for")] = None, ttl: int = 3600,
          scope: Annotated[list[str] | None,
                           typer.Option(help="cx:search|read|write|spaces|admin|*, repeatable")] = None,
          org: Annotated[str | None, typer.Option(help="organization the token belongs to; default root")] = None,
          signed: Annotated[bool, typer.Option("--jwt", help="a signed JWT, for gateways that verify it")] = False,
          rate: Annotated[int | None, typer.Option(help="this token's requests per minute")] = None):
    """Issue a token: short and opaque (cx_...), or with --jwt a signed JWT (local key set only)."""
    cfg = state["cfg"]
    if "://" in cfg.jwks:
        sys.exit("token minting needs a local JWKS file (identity.jwks)")
    print(security.mint(Path(cfg.jwks).parent, sub, groups=group or [], act=act, aud=cfg.audience, iss=cfg.issuer,
                        ttl=ttl, scopes=scope or [], org=org, signed=signed, rate=rate, reg=security.registry(cfg)))


@app.command("console-link")
def console_link(name: Annotated[str, typer.Option(help="who it signs in, as shown in the audit log")] = "admin",
                 ttl: Annotated[int, typer.Option(help="seconds it can be used")] = 300):
    """Print a single-use URL that signs one admin in to the console, for the first install or when SSO is down."""
    from contextgw.extensions.sso import make_link
    print(make_link(state["cfg"], name, ttl))


app.add_typer(key_commands.build(state), name="keys")
login_commands.register(app, state)


module = typer.Typer(help="Marketplace modules: list, install, update and uninstall them.", no_args_is_help=True)
app.add_typer(module, name="module")
Market = Annotated[str | None, typer.Option(envvar="MARKETPLACE_URL", help="default console.marketplace")]
Key = Annotated[str | None, typer.Option(envvar="MARKETPLACE_PUBLIC_KEY", help="the index's public key (PEM or file)")]


def replace_market(marketplace: str | None, key: str | None) -> Config:
    """This configuration, with the marketplace and key given on the command line taking precedence."""
    from dataclasses import replace
    cfg = state["cfg"]
    key = Path(key).read_text() if key and Path(key).is_file() else key
    return replace(cfg, console_marketplace=marketplace or cfg.console_marketplace,
                   console_marketplace_key=key or cfg.console_marketplace_key)


def modules(action: str, *args, marketplace: str | None = None, key: str | None = None) -> None:
    """Run one marketplace action and print its result as JSON."""
    from contextgw.extensions import marketplace as market
    cfg = replace_market(marketplace, key)
    try:
        print(json.dumps(getattr(market, action)(cfg, *args), indent=2))
    except ContextgwError as e:
        print(e.message, file=sys.stderr)
        raise typer.Exit(1) from None


@module.command("list")
def module_list(marketplace: Market = None, key: Key = None, as_json: Annotated[bool, typer.Option("--json")] = False):
    """Every module: the version installed here, the newest that fits, and where it is in use."""
    if as_json:
        return modules("overview", marketplace=marketplace, key=key)
    from contextgw.extensions import marketplace as market
    print(f"{'MODULE':<14} {'INSTALLED':<10} {'LATEST':<8} IN USE")
    for row in market.overview(replace_market(marketplace, key)):
        installed = row["version"] or ("yes" if row["installed"] else "-")
        print(f"{row['name']:<14} {installed:<10} {row['latest'] or '-':<8} {', '.join(row['uses']) or '-'}")


@module.command("install")
def module_install(name: str, version: str | None = None, marketplace: Market = None, key: Key = None):
    """Install a module from the marketplace: the newest version that fits, or --version."""
    modules("install", name, version, marketplace=marketplace, key=key)


@module.command("update")
def module_update(name: str, marketplace: Market = None, key: Key = None):
    """Update an installed module to the newest version that fits this gateway."""
    modules("update", name, marketplace=marketplace, key=key)


@module.command("uninstall")
def module_uninstall(name: str):
    """Uninstall a module nothing uses, with the packages only it needed."""
    modules("uninstall", name)


store = typer.Typer(help="The store: check Qdrant against PostgreSQL.", no_args_is_help=True)
app.add_typer(store, name="store")


@store.command("check")
def store_check(repair: Annotated[bool, typer.Option(help="delete stray points, re-embed missing rows")] = False):
    """Compare Qdrant with PostgreSQL; non-zero exit on drift left unrepaired."""
    found, embedder = opened()
    report = found.check(embedder, repair)
    print(json.dumps(report, indent=2))
    sys.exit(0 if repair or not (report["stray"] or report["missing"] or report["stale"]) else 1)


@app.command("audit-verify")
def audit_verify():
    """Check the audit log's hash chain; non-zero exit when a line was changed, removed or reordered."""
    from contextgw.guardrails.audit import verify
    checked, broken = verify(state["cfg"].audit)
    print(f"{checked} lines verified" if broken is None else f"chain broken at line {broken}")
    raise typer.Exit(0 if broken is None else 1)


@app.command()
def conformance(url: str, token: Annotated[str, typer.Option(envvar="GATEWAY_TOKEN")],
                restricted_token: Annotated[str | None, typer.Option(envvar="GATEWAY_RESTRICTED_TOKEN")] = None):
    """Check a context provider at URL: discovery, schemas, errors, auth and isolation (`conformance` extra)."""
    from contextgw.extensions.conformance import report, run

    checks = run(url, token, restricted_token)
    print(report(checks))
    raise typer.Exit(0 if all(c.passed for c in checks) else 1)
