# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
.PHONY: install test lint eval serve smoke console

VENV ?= .venv
BIN := $(VENV)/bin

install:  ## create the virtualenv with development extras
	python3 -m venv $(VENV) && $(BIN)/pip install -e ".[dev]"

test:  ## unit and contract tests
	$(BIN)/pytest -q

lint:
	$(BIN)/ruff check .

eval:  ## retrieval quality gate
	$(BIN)/cx eval --min-recall 0.9 --min-mrr 0.8

serve:  ## REST + MCP on :8080
	$(BIN)/cx serve

smoke:  ## a gateway stack end to end: make smoke GATEWAY=kong
	CXT=$(BIN)/cx scripts/smoke.sh $(or $(GATEWAY),kong)

console:  ## build the web console into console/dist; serve it with console.enabled in cx.yaml
	cd console && pnpm install --frozen-lockfile && pnpm build
