# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
.PHONY: help install test lint eval serve smoke console start token
.DEFAULT_GOAL := help

VENV ?= .venv
BIN := $(VENV)/bin
ADMIN ?= me
TTL ?= 28800

help:  ## list the targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  %-10s %s\n", $$1, $$2}'

install:  ## create the virtualenv with development extras
	python3 -m venv $(VENV) && $(BIN)/pip install -e ".[dev]"

test:  ## unit and contract tests
	$(BIN)/pytest -q

lint:  ## ruff
	$(BIN)/ruff check .

eval:  ## retrieval quality gate
	$(BIN)/cx eval --min-recall 0.9 --min-mrr 0.8

serve:  ## REST + MCP on :8080
	$(BIN)/cx serve

smoke:  ## a gateway stack end to end: make smoke GATEWAY=kong
	CXT=$(BIN)/cx scripts/smoke.sh $(or $(GATEWAY),kong)

console:  ## build the web console into console/dist; serve it with console.enabled in cx.yaml
	cd console && pnpm install --frozen-lockfile && pnpm build

start: console  ## install the core only (modules come from the marketplace), build the console, index and serve on :8080
	python3 -m venv $(VENV) && $(BIN)/pip install -e .
	$(BIN)/cx reindex
	$(BIN)/cx serve

token:  ## print a console sign-in token for an admin: make token ADMIN=me TTL=28800
	@$(BIN)/cx token $(ADMIN) --group cx-admins --ttl $(TTL)
