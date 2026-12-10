# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""contextgw: a small, permission-aware context provider for AI agents.

Agents reach it over MCP, REST or A2A, directly or behind any AI gateway."""
from pathlib import Path

# modules/ (contextgw.providers, contextgw.guardrails) installs into contextgw; from a checkout it sits beside src/.
_modules = Path(__file__).resolve().parent.parent / "modules"
if _modules.is_dir():
    __path__.append(str(_modules))

from contextgw.core.model import VERSION as __version__  # noqa: E402

__all__ = ["__version__"]
