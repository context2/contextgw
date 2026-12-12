# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
.PHONY: help hooks check install doctor test test-local lint eval serve smoke console console-lint console-smoke release start token modules modules-upload package-check
.DEFAULT_GOAL := help

VENV ?= .venv
BIN := $(VENV)/bin
ADMIN ?= me
STAMP := $(VENV)/.installed
PWFLAGS ?=
TTL ?= 28800
PYTHON := $(if $(wildcard $(BIN)/python),$(BIN)/python,python3)
UPLOAD ?=

help:  ## list the targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  %-15s %s\n", $$1, $$2}'

hooks:  ## install the git hooks: commit message, secrets, lint, comments, modules and console checks, fast tests on push
	$(BIN)/pip install -q pre-commit && $(BIN)/pre-commit install --hook-type pre-commit --hook-type commit-msg --hook-type pre-push

check:  ## the quick checks CI runs first
	$(BIN)/ruff check .
	$(PYTHON) scripts/check_comments.py
	$(PYTHON) scripts/check_version.py
	$(PYTHON) scripts/modules.py check
	$(PYTHON) scripts/catalog.py && git diff --exit-code docs/website/src/data/catalog.json

install:  ## create the virtualenv with development extras
	python3 -m venv $(VENV) && $(BIN)/pip install -e ".[dev]" && touch $(STAMP)

$(STAMP): pyproject.toml
	test -x $(BIN)/pip || python3 -m venv $(VENV)
	$(BIN)/pip install -q -e ".[dev]" && touch $(STAMP)

doctor: $(STAMP)  ## bring the virtualenv up to date with pyproject.toml, and say which services the tests can reach
	@$(BIN)/python -c "import socket; [print(f'  {n:<11}', 'up' if not socket.socket().connect_ex(('localhost', p)) else 'not running') for n, p in (('PostgreSQL', 5432), ('Qdrant', 6333), ('NATS', 4222), ('Valkey', 6379))]"
	@echo "without PostgreSQL and Qdrant the tests run on an in-process store; make test-local starts the real ones"

test: $(STAMP)  ## unit and contract tests (on an in-process store when PostgreSQL and Qdrant are down, CX_TEST_STORE=memory forces it)
	$(BIN)/pytest -q

test-local:  ## start PostgreSQL, Qdrant, NATS and Valkey with Docker, run every test, stop them
	docker compose -f deploy/compose.test.yaml up -d --wait
	$(BIN)/pytest -q; status=$$?; docker compose -f deploy/compose.test.yaml down; exit $$status

lint:  ## ruff
	$(BIN)/ruff check .

package-check:  ## build the contextgw wheel, check it ships no module code, stays in its size budget, and loads modules
	$(PYTHON) scripts/check_package.py

eval:  ## retrieval quality gate
	$(BIN)/cx eval --min-recall 0.9 --min-mrr 0.8

serve:  ## REST + MCP on :8080
	$(BIN)/cx serve

smoke:  ## a gateway stack end to end: make smoke GATEWAY=kong
	CXT=$(BIN)/cx scripts/smoke.sh $(or $(GATEWAY),kong)

console:  ## build the web console into console/dist; serve it with console.enabled in values.yaml
	cd console && pnpm install --frozen-lockfile && pnpm build

console-lint:  ## the console's type check, oxlint and stylelint
	cd console && pnpm exec tsc --noEmit && pnpm exec oxlint src && pnpm exec stylelint "src/**/*.css"

console-smoke: $(STAMP)  ## every console page, desktop and phone, light and dark, in demo mode: errors, overflow and accessibility
	$(BIN)/playwright install $(PWFLAGS) chromium
	cd console && VITE_DEMO=1 pnpm exec vite build --outDir dist-demo --emptyOutDir
	(cd console && exec node_modules/.bin/vite preview --outDir dist-demo --port 4173 --strictPort) & pid=$$!; sleep 3; \
	$(BIN)/python scripts/console_smoke.py http://localhost:4173/console/; status=$$?; kill $$pid; exit $$status

release:  ## cut a release from the CHANGELOG's Unreleased notes: make release VERSION=0.4.8
	$(PYTHON) scripts/release.py $(VERSION)

start: console  ## install the core only (modules come from the marketplace), build the console, index and serve on :8080
	python3 -m venv $(VENV) && $(BIN)/pip install -e .
	$(BIN)/cx reindex
	$(BIN)/cx serve

console-link:  ## print a single-use link that signs an admin in to the console: make console-link NAME=me
	@$(BIN)/cx console-link --name $(or $(NAME),admin)

modules:  ## build marketplace modules into dist/modules, then ask before uploading them to R2 (UPLOAD=yes|no skips the question)
	$(PYTHON) scripts/modules.py build
	@answer="$(UPLOAD)"; \
	if [ -z "$$answer" ]; then printf "Upload these modules to Cloudflare R2? [y/N] "; read answer; fi; \
	case "$$answer" in [yY]|[yY][eE][sS]) $(MAKE) --no-print-directory modules-upload ;; *) echo "Not uploaded." ;; esac

modules-upload:  ## publish dist/modules to R2: needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
	@$(PYTHON) -c "import boto3" 2>/dev/null || $(PYTHON) -m pip install -q "boto3>=1.34"
	$(PYTHON) scripts/modules.py upload
