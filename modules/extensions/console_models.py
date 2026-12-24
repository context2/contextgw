# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The models Context Gateway uses, chosen from the console."""

import importlib.util
import logging
import os
import sys
import threading
import time
from dataclasses import replace
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from contextgw.api.v1 import schemas as rq
from contextgw.core import plugins
from contextgw.core.config import Config, resolve_env
from contextgw.core.model import ContextgwError
from contextgw.db.models import index_text
from contextgw.extensions.console_spaces import Secret, WebUrl, read_file, save_setting, setting
from contextgw.services import memory
from contextgw.services.context import Context, operation
from contextgw.services.ingest.pipeline import DEFAULT_PARSERS, DOCX, index_version, load_parsers
from contextgw.services.retrieval.models import (
    DEFAULT_EMBEDDER,
    DEFAULT_MODEL,
    DEFAULT_RERANKER,
    EMBEDDERS,
    RERANKERS,
    auto,
    catalogue_key,
)

log = logging.getLogger("contextgw")
KEY = "models"
KEEP = "keep"  # the API key field's value for "leave it as it is", since the console never sees it
ModelId = Annotated[str, StringConstraints(pattern=r"^[\w.\-/]{1,200}$")]  # a model hub id or a local folder


class ModelSettings(rq.Request):
    llm_upstream: WebUrl | None = None  # an OpenAI-compatible base URL, such as https://api.openai.com/v1
    llm_api_key: Secret | Literal["keep"] | None = KEEP
    llm_model: Annotated[str, StringConstraints(min_length=1, max_length=200)] = "gpt-4o-mini"
    # how the console Playground asks the model; the gateway itself never reads these
    playground_system: Annotated[str, StringConstraints(max_length=4000)] | None = None
    playground_temperature: float | None = Field(None, ge=0, le=2)
    playground_max_tokens: int | None = Field(None, ge=1, le=8192)
    playground_knowledge: bool = True  # add context from the spaces the agent may read
    playground_memory: bool = True  # and the memories it holds for the user
    playground_top_k: int = Field(5, ge=1, le=20)
    # "off", a marketplace model by its catalogue key, "default" (the smallest), or "custom" with a model id
    embedder: Annotated[str, StringConstraints(max_length=60)] = "default"
    embedder_model: ModelId | None = None  # for "custom"
    reranker: Annotated[str, StringConstraints(max_length=60)] = "off"
    reranker_model: ModelId | None = None
    tokenizer: Literal["chars", "tiktoken"] = "chars"
    contextualizer: Literal["lead", "none", "llm"] = "lead"
    extractor: Literal["links", "llm"] = "links"
    summarizer: Literal["off", "llm"] = "off"
    rewriter: Literal["conversation", "llm"] = "conversation"
    memory: Literal["verbatim", "llm"] = "verbatim"
    parsing: Literal["built-in", "docling", "docling-serve"] = "built-in"  # how PDF and Word files are read
    docling_url: WebUrl | None = None  # the docling-serve base URL, for "docling-serve"
    docling_ocr: bool = False  # read scanned pages too: much slower

    @model_validator(mode="after")
    def _consistent(self):
        if self.parsing == "docling-serve" and not self.docling_url:
            raise ValueError("give the docling-serve URL")
        for kind, value, catalogue in (("embedding model", self.embedder, EMBEDDERS),
                                       ("reranker", self.reranker, RERANKERS)):
            if value not in ("off", "default", "custom") and value not in catalogue:
                raise ValueError(f"there is no {kind} called {value}")
        if self.embedder == "custom" and not self.embedder_model:
            raise ValueError("name the embedding model")
        if self.reranker == "custom" and not self.reranker_model:
            raise ValueError("name the reranker model")
        uses_llm = [name for name, value in (("contextualizer", self.contextualizer), ("extractor", self.extractor),
                    ("summarizer", self.summarizer), ("rewriter", self.rewriter), ("memory", self.memory))
                    if value == "llm"]
        if uses_llm and not self.llm_upstream:
            raise ValueError(f"set the language model provider first; {', '.join(uses_llm)} use it")
        return self


# Settings <-> the gateway's configuration

def _spec(choice: str, default: dict, catalogue: dict[str, dict], kind: str, model: str | None):
    """A choice as a plugin spec: off, the default, a marketplace model, or a custom model of this kind."""
    if choice == "off":
        return None
    if choice == "default":
        return dict(default)
    if choice in catalogue:
        return dict(catalogue[choice]["spec"])
    return {"type": kind, "model": model}


def _embedder_spec(s: dict):
    return _spec(s["embedder"], DEFAULT_EMBEDDER, EMBEDDERS, "sentence-transformers", s.get("embedder_model"))


def _reranker_spec(s: dict):
    return _spec(s["reranker"], DEFAULT_RERANKER, RERANKERS, "cross-encoder", s.get("reranker_model"))


DOCUMENT_TYPES = ("application/pdf", DOCX)  # the file types the parsing choice covers


def _parsing(cfg: Config) -> dict:
    """The parsing choice as the console shows it, read back from the parser set for PDF files."""
    spec = cfg.parsers.get("application/pdf")
    name = spec.get("type") if isinstance(spec, dict) else spec
    if name == "docling-serve":
        return {"parsing": "docling-serve", "docling_url": spec.get("url"), "docling_ocr": bool(spec.get("ocr"))}
    return {"parsing": "docling" if name == "docling" else "built-in", "docling_url": None, "docling_ocr": False}


def _model(spec) -> str | None:
    """The model a spec names: "auto" is the default embedding model when it can run, else none."""
    if spec == "auto":
        return DEFAULT_MODEL if importlib.util.find_spec("onnxruntime") else None
    if isinstance(spec, dict):
        return spec.get("model")
    return None


def _choice(spec, catalogue: dict[str, dict]) -> tuple[str, str | None]:
    """The console's choice for a spec: off, a marketplace model by its key, or custom with its model id."""
    model = _model(spec)
    if not model:
        return "off", None
    key = catalogue_key(catalogue, {"model": model})
    return (key, None) if key else ("custom", model)


def _listed(catalogue: dict[str, dict]) -> list[dict]:
    return [{"key": key, "title": e["title"], "detail": e["detail"], "mb": e["mb"]} for key, e in catalogue.items()]


def _plain(spec, default: str) -> str:
    return spec.get("type", default) if isinstance(spec, dict) else (spec or default)


def playground(ctx: Context) -> dict:
    """How the Playground asks the model: what the Models page saved, else the defaults."""
    saved = setting(ctx, KEY) or {}
    fields = ModelSettings.model_fields
    return {k: saved.get(k, fields[k].default) for k in fields if k.startswith("playground_")}


def current(ctx: Context) -> dict:
    """The settings as the console edits them, with what is running and what each choice needs."""
    cfg, saved = ctx.cfg, setting(ctx, KEY) or {}
    embedder, embedder_model = _choice(cfg.embedder, EMBEDDERS)
    reranker, reranker_model = _choice(auto("reranker", cfg.reranker), RERANKERS)
    running = ctx.embedder.model_id if ctx.embedder else None
    return {
        "llm_upstream": cfg.llm_upstream, "llm_api_key": saved.get("llm_api_key"),
        "llm_api_key_set": bool(cfg.llm_api_key), "llm_model": cfg.llm_model, **playground(ctx),
        "embedder": embedder, "embedder_model": embedder_model, "reranker": reranker, "reranker_model": reranker_model,
        "tokenizer": _plain(auto("tokenizer", cfg.tokenizer), "chars"),
        "contextualizer": _plain(cfg.contextualizer, "lead"),
        "extractor": _plain(cfg.extractor, "links"), "summarizer": _plain(cfg.summarizer, "off") or "off",
        "rewriter": _plain(cfg.rewriter, "conversation"), "memory": _plain(cfg.memory, "verbatim"),
        **_parsing(cfg),
        "catalogue": {"embedders": _listed(EMBEDDERS), "rerankers": _listed(RERANKERS)},
        "running_embedder": running, "restart_needed": _model(cfg.embedder) != running,
        "installed": {"vector": bool(importlib.util.find_spec("sentence_transformers")),
                      "documents": bool(importlib.util.find_spec("pypdfium2")),
                      "docling": bool(importlib.util.find_spec("docling")),
                      "onnx": bool(importlib.util.find_spec("onnxruntime")),
                      "tiktoken": bool(importlib.util.find_spec("tiktoken"))},
    }


def _configure(cfg: Config, s: dict) -> None:
    """Put settings into a configuration: the API key resolved from its env reference."""
    cfg.llm_upstream, cfg.llm_model = s.get("llm_upstream"), s["llm_model"]
    if s.get("llm_api_key", KEEP) != KEEP:
        cfg.llm_api_key = resolve_env(s["llm_api_key"]) if s["llm_api_key"] else None
    cfg.embedder, cfg.reranker = _embedder_spec(s), _reranker_spec(s)
    cfg.tokenizer = s["tokenizer"]
    cfg.contextualizer, cfg.extractor = s["contextualizer"], s["extractor"]
    cfg.summarizer = None if s["summarizer"] == "off" else s["summarizer"]
    cfg.rewriter, cfg.memory = s["rewriter"], s["memory"]
    parsers = {k: v for k, v in cfg.parsers.items() if k not in DOCUMENT_TYPES}  # a new dict: trials share the old
    choice = s.get("parsing", "built-in")
    if choice == "docling":
        parsers |= dict.fromkeys(DOCUMENT_TYPES, "docling")
    elif choice == "docling-serve":
        parsers |= dict.fromkeys(DOCUMENT_TYPES, {"type": "docling-serve", "url": s["docling_url"],
                                                  "ocr": bool(s.get("docling_ocr"))})
    cfg.parsers = parsers


def _needs(s: dict) -> None:
    chosen = {s["embedder"], s["reranker"]}
    marketplace = chosen & ({"default"} | EMBEDDERS.keys() | RERANKERS.keys())
    if marketplace and not importlib.util.find_spec("onnxruntime"):
        raise ContextgwError("invalid_request", "these models need the Small Models (onnx) module; install it first")
    if "custom" in chosen and not importlib.util.find_spec("sentence_transformers"):
        raise ContextgwError("invalid_request", "custom models need the vector module; install it first")
    if s["tokenizer"] == "tiktoken" and not importlib.util.find_spec("tiktoken"):
        raise ContextgwError("invalid_request", "exact token counts need the tiktoken module; install it first")
    if s.get("parsing") == "docling" and not importlib.util.find_spec("docling"):
        raise ContextgwError("invalid_request",
                             "Docling in the gateway needs the docling module; or use a docling-serve URL")


def _apply(ctx: Context, s: dict) -> bool:
    """Make settings live, except the embedding model (see the module)."""
    _needs(s)
    trial = replace(ctx.cfg)
    _configure(trial, s)
    try:
        built = {kind: plugins.load(kind, getattr(trial, kind), cfg=ctx.cfg)
                 for kind in ("reranker", "tokenizer", "rewriter", "memory", "contextualizer", "extractor",
                              "summarizer")}
    except (ImportError, plugins.MissingSettings) as e:  # a missing module or setting says which, in plain words
        raise ContextgwError("invalid_request", f"These models can't be used: {e}"[:300]) from None
    except Exception:  # a model that will not load: the log has the details, the page a plain reason
        log.exception("models not loaded")
        raise ContextgwError("invalid_request", "These models can't be loaded. Check each model ID and that the "
                             "gateway can download it.") from None
    pipeline, cfg = ctx.pipeline, ctx.cfg
    before = pipeline.version
    _configure(cfg, s)
    ctx.reranker, ctx.tokens = built["reranker"], built["tokenizer"]
    ctx.rewriter, ctx.memory = built["rewriter"], built["memory"]
    parsers = load_parsers({**DEFAULT_PARSERS, **cfg.parsers})
    with pipeline.lock:
        pipeline.parsers = parsers
        pipeline.contextualizer, pipeline.extractor = built["contextualizer"], built["extractor"]
        pipeline.summarizer = built["summarizer"]
        pipeline.version = index_version(cfg)
    pipeline.changed()  # cached answers came from the old models
    return pipeline.version != before


@operation(rq.Empty)
def console_models(ctx: Context, p, req) -> dict:
    """The models in use, as the console edits them."""
    ctx.require(p, "models:edit")
    return current(ctx)


@operation(ModelSettings)
def console_set_models(ctx: Context, p, req: ModelSettings) -> dict:
    """Choose the models. They apply at once (the embedding model at the next restart) and are saved."""
    ctx.require(p, "models:edit")
    s = req.model_dump()
    previous = setting(ctx, KEY) or {}
    if s["llm_api_key"] == KEEP:  # keep what there is: a reference saved earlier, or the starting key
        s.pop("llm_api_key")
        if "llm_api_key" in previous:
            s["llm_api_key"] = previous["llm_api_key"]
    reindex = _apply(ctx, s)
    save_setting(ctx, KEY, s)
    if reindex:  # how documents are indexed changed: every space re-indexes in the background
        threading.Thread(target=ctx.pipeline.sync, kwargs={"force": True}, daemon=True).start()
    return current(ctx) | {"reindexing": reindex}


@operation(rq.Empty)
def console_restart(ctx: Context, p, req) -> dict:
    """Restart this gateway process, so a new embedding model takes effect. The console waits for it to return."""
    ctx.require(p, "models:edit")

    def again() -> None:
        time.sleep(0.5)  # let the response reach the console first
        log.warning("restarting at an admin's request from the console")
        os.execv(sys.executable, [sys.executable, *sys.argv])

    threading.Thread(target=again, daemon=True).start()
    return {"restarting": True}


# Startup

def preload(cfg: Config) -> None:
    """Before the gateway builds its models: models chosen in the console replace the starting ones."""
    saved = read_file(cfg.console_spaces_file).get("settings", {}).get(KEY)
    if not saved:
        return
    try:
        _needs(saved)
        _configure(cfg, saved)
    except ContextgwError as e:
        log.warning("saved model settings not applied: %s", e.message)


def reembed(ctx: Context) -> None:
    """After the embedding model changed: embed every stored chunk again, a whole document at a time."""
    if not ctx.embedder:
        return
    model, before = ctx.embedder.model_id, setting(ctx, "embedded_with")
    replaced = getattr(ctx.store, "replaced", False)  # vectors dropped for a new size
    if before is None and not replaced:  # first start with this record: the stored vectors are taken to be this model's
        save_setting(ctx, "embedded_with", model)
        return
    if before == model and not replaced:
        return
    log.info("re-embedding every space with %s", model)
    for space_id in [*ctx.cfg.spaces, memory.SPACE]:  # memories are vectors too
        documents: dict[str, list] = {}
        for chunk in ctx.store.chunks([space_id], []):  # no grant filter: every chunk
            documents.setdefault(chunk.document_id, []).append(chunk)
        for chunks in documents.values():
            with ctx.pipeline.lock:
                ctx.store.upsert(chunks, ctx.embedder.embed([index_text(c) for c in chunks]))
    ctx.pipeline.changed()
    save_setting(ctx, "embedded_with", model)
    log.info("re-embedded every space with %s", model)
