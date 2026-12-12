# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Smoke-test the console in demo mode: every page, a desktop and a phone width, light and dark.

Fails on a script error, a failed request, content wider than the screen, or a serious axe violation.
  python scripts/console_smoke.py http://localhost:4173/console/ [--shots DIR] [--only guardrails,agents]
"""

import argparse
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
AXE = ROOT / "console/node_modules/axe-core/axe.min.js"
PAGES = ["overview", "spaces", "graph", "connect", "agents", "search", "guardrails", "access", "audit", "traces",
         "quality", "organizations", "marketplace", "models", "runtime", "settings"]
SIZES = {"desktop": {"width": 1440, "height": 900}, "phone": {"width": 390, "height": 800}}

# An element past the right edge that no scrolling ancestor contains makes the page scroll sideways
OVERFLOW = """() => {
  const limit = window.innerWidth + 1;
  const scrolls = (el) => {
    for (let n = el.parentElement; n; n = n.parentElement) {
      const x = getComputedStyle(n).overflowX;
      if (x === 'auto' || x === 'scroll' || x === 'hidden' || x === 'clip') return true;
    }
    return false;
  };
  return [...document.querySelectorAll('body *')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.right > limit && getComputedStyle(el).position !== 'fixed' && !scrolls(el);
  }).slice(0, 3).map((el) => el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0]);
}"""

AXE_RUN = """() => axe.run({ runOnly: ['wcag2a', 'wcag2aa'] }).then((r) => r.violations
  .filter((v) => v.impact === 'critical' || v.impact === 'serious')
  .map((v) => ({ id: v.id, n: v.nodes.length, first: v.nodes[0].target.join(' ') })))"""


def check_page(page, base: str, name: str, where: str, axe: bool, found: list[str]) -> list[str]:
    found.clear()
    page.goto(base + name)
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(1500)
    problems = [f"{where}: {f}" for f in dict.fromkeys(found)]
    if wide := page.evaluate(OVERFLOW):
        problems.append(f"{where}: content past the right edge: {', '.join(wide)}")
    if axe:
        page.add_script_tag(path=str(AXE))
        found_axe = page.evaluate(AXE_RUN)
        problems += [f"{where}: axe {v['id']} on {v['n']} element(s), first {v['first']}" for v in found_axe]
    return problems


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("url")
    parser.add_argument("--shots")
    parser.add_argument("--only")
    parser.add_argument("--no-axe", action="store_true")
    args = parser.parse_args()
    base = args.url.rstrip("/") + "/"
    pages = args.only.split(",") if args.only else PAGES
    shots = Path(args.shots) if args.shots else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
    problems: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel=os.environ.get("SMOKE_CHANNEL") or None)
        for size, viewport in SIZES.items():
            for scheme in ("light", "dark"):
                phone = size == "phone"
                context = browser.new_context(viewport=viewport, color_scheme=scheme, is_mobile=phone, has_touch=phone)
                page = context.new_page()
                found: list[str] = []
                page.on("pageerror", lambda e, found=found: found.append(f"script error: {e}"))
                page.on("console", lambda m, f=found: m.type == "error" and f.append(f"console error: {m.text}"))
                page.on("requestfailed", lambda r, found=found: found.append(f"request failed: {r.url}"))
                for name in pages:
                    where = f"{name} {size} {scheme}"
                    problems += check_page(page, base, name, where, not args.no_axe and scheme == "light", found)
                    if shots:
                        page.screenshot(path=str(shots / f"{name}-{size}-{scheme}.png"), full_page=phone)
                context.close()
        browser.close()
    print(json.dumps(problems, indent=2) if problems else "console smoke: no problems")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
