# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Smoke-test the console in demo mode: console_smoke.py URL [--shots DIR] [--only a,b] [--no-axe] [--tenant]."""

import argparse
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
AXE = ROOT / "console/node_modules/axe-core/axe.min.js"
PAGES = ["overview", "spaces", "spaces/new", "spaces/engineering", "skills", "skills/pdf-forms",
         "skills/pdf-forms?tab=files", "skills/pdf-forms?tab=security", "skills/pdf-forms?tab=versions", "skills/new",
         "graph", "agents", "agents/claude", "connect", "apps", "search",
         "access", "groups", "groups/new", "groups/engineering", "users", "orgs", "orgs/acme", "orgs/acme?tab=members",
         "guardrails", "guardrails/manage", "skill-security", "skill-security?tab=rules", "skill-security?tab=accepted",
         "audit", "traces", "quality", "models", "runtime", "intelligence", "marketplace",
         "account", "account?tab=access", "account?tab=security"]
TENANT_PAGES = ["onboarding", "overview", "orgs", "orgs/ada-research", "spaces", "spaces/new", "skills",
                "skills/pdf-forms", "skills/pdf-forms?tab=security", "skills/pdf-forms?tab=versions", "skills/new",
                "skill-security", "skill-security?tab=rules", "skill-security?tab=accepted", "connect", "search",
                "groups", "guardrails", "guardrails/chain", "limits", "limits?tab=usage",
                "account", "account?tab=organizations", "account?tab=security"]  # an owner's pages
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

# The content panel fills the window under the top bar and scrolls by itself, so no band shows under it
FRAME = """() => {
  const main = document.querySelector('.main');
  if (!main) return [];
  const out = [];
  if (document.scrollingElement.scrollHeight > window.innerHeight + 1) out.push('the document scrolls past the window');
  const gap = window.innerHeight - main.getBoundingClientRect().bottom;
  if (Math.abs(gap) > 1) out.push(`the content panel ends ${Math.round(gap)}px from the window's bottom`);
  main.scrollTop = main.scrollHeight;
  const page = main.querySelector('.page');
  const cut = page && page.getBoundingClientRect().bottom > main.getBoundingClientRect().bottom + 1;
  if (cut) out.push('the last card is cut off');
  main.scrollTop = 0;
  return out;
}"""

# The tab a ?tab= address names is the one open
TAB = """(value) => [...document.querySelectorAll('[role=tab][aria-selected=true]')]
  .some((t) => t.id.endsWith('-tab-' + value))"""

# The phone menu: a drawer the height of the window, no wider than it, its page list edge to edge under the logo
DRAWER = """() => {
  const box = document.querySelector('.menu-drawer .MuiDrawer-paper');
  const head = box && box.querySelector('.menu-head');
  const nav = head && head.nextElementSibling;
  if (!box || !nav) return ['the menu did not open'];
  const b = box.getBoundingClientRect(), n = nav.getBoundingClientRect();
  const out = [];
  const inner = box.clientWidth;  // inside the drawer's own border
  if (Math.abs(n.width - inner) > 1) out.push(`the list fills ${Math.round(n.width)} of ${inner}px`);
  if (b.right > window.innerWidth + 1) out.push('the menu is wider than the window');
  if (Math.abs(b.height - window.innerHeight) > 1) out.push('the menu is not the height of the window');
  return out;
}"""
DRAWER_WIDTHS = (360, 390, 768)

AXE_RUN = """() => axe.run({ runOnly: ['wcag2a', 'wcag2aa'] }).then((r) => r.violations
  .filter((v) => v.impact === 'critical' || v.impact === 'serious')
  .map((v) => ({ id: v.id, n: v.nodes.length, first: v.nodes[0].target.join(' ') })))"""


def check_page(page, base: str, name: str, where: str, axe: bool, found: list[str], query: str = "") -> list[str]:
    found.clear()
    page.goto(base + name + (query.replace("?", "&", 1) if "?" in name else query))
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(1500)
    problems = [f"{where}: {f}" for f in dict.fromkeys(found)]
    if wide := page.evaluate(OVERFLOW):
        problems.append(f"{where}: content past the right edge: {', '.join(wide)}")
    problems += [f"{where}: {f}" for f in page.evaluate(FRAME)]
    if "tab=" in name and not page.evaluate(TAB, name.split("tab=", 1)[1]):
        problems.append(f"{where}: the tab in the address is not the open one")
    if axe:
        page.add_script_tag(path=str(AXE))
        found_axe = page.evaluate(AXE_RUN)
        problems += [f"{where}: axe {v['id']} on {v['n']} element(s), first {v['first']}" for v in found_axe]
    return problems


def check_drawer(page, base: str, scheme: str, query: str) -> list[str]:
    """Open the phone menu at each small width and check that it fills the drawer."""
    problems = []
    for width in DRAWER_WIDTHS:
        page.set_viewport_size({"width": width, "height": 800})
        page.goto(base + "overview" + query)
        page.wait_for_load_state("networkidle")
        if not page.locator(".menu-button").count():
            continue  # onboarding has no menu
        page.locator(".menu-button").click()
        page.wait_for_timeout(500)
        problems += [f"menu {width}px {scheme}: {f}" for f in page.evaluate(DRAWER)]
        page.keyboard.press("Escape")
    return problems


def check_no_org(page, base: str) -> list[str]:
    """Before a first organization: no organization switcher in the top bar and no empty organization section."""
    page.goto(base + "account?tenant=new&tab=organizations")
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(1000)
    problems = []
    if page.locator(".org-switch").count():
        problems.append("no organization yet: the top bar shows an organization switcher")
    if page.get_by_text("No organization yet").count():
        problems.append("no organization yet: an empty organization section shows")
    return problems


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("url")
    parser.add_argument("--shots")
    parser.add_argument("--only")
    parser.add_argument("--no-axe", action="store_true")
    parser.add_argument("--tenant", action="store_true", help="as an account owner, its first run included")
    args = parser.parse_args()
    base = args.url.rstrip("/") + "/"
    pages = args.only.split(",") if args.only else TENANT_PAGES if args.tenant else PAGES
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
                page.on("response", lambda r, found=found: r.status == 404 and found.append(f"missing file: {r.url}"))
                for name in pages:
                    where = f"{name} {size} {scheme}"
                    query = ("?tenant=new" if name == "onboarding" else "?tenant") if args.tenant else ""
                    problems += check_page(page, base, name, where, not args.no_axe and scheme == "light", found, query)
                    if shots:
                        shot = name.replace("/", "-").replace("?", "-")
                        page.screenshot(path=str(shots / f"{shot}-{size}-{scheme}.png"), full_page=phone)
                if args.tenant and not phone and scheme == "light":
                    problems += check_no_org(page, base)
                if phone:
                    problems += check_drawer(page, base, scheme, "?tenant" if args.tenant else "")
                context.close()
        browser.close()
    print(json.dumps(problems, indent=2) if problems else "console smoke: no problems")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
