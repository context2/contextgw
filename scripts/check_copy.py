# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Console copy: empty states with one action, the product title, the Organizations table; no workspace or Main."""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "console" / "src"
ELSEWHERE = ("gate/", "pages/Onboarding.tsx", "ui/GettingStarted.tsx")  # the sign-in pages check their own copy
STRING = re.compile(r"""(['"`])((?:\\.|(?!\1).)*)\1""")
OK = "copy-ok:"
LONGEST = 8  # words in a description, hint or info line, so it never wraps
JARGON = re.compile(r"\b(principals?|scopes?|tenants?|isolation|embeddings?|retrieval|ACLs?|grants?|namespaces?|TTL|"
                    r"idle days)\b", re.IGNORECASE)
OPERATOR = re.compile(r"values\.yaml|\benv:|\bhelm\b|kubectl|cx link|\bpip\b|presidio|\bmodules?\b|typesafe|\bjev\b|"
                      r"identity\.sso|deploy/", re.IGNORECASE)
TENANT_PAGES = ("pages/Overview.tsx", "pages/Spaces.tsx", "pages/SpaceView.tsx", "pages/SpaceForm.tsx",
                "pages/SpaceFiles.tsx", "pages/SpaceGuardrails.tsx", "pages/Graph.tsx", "pages/Agents.tsx",
                "pages/Connect.tsx", "pages/Search.tsx", "pages/Guardrails.tsx", "pages/Access.tsx",
                "pages/Organizations.tsx", "pages/OrgView.tsx", "pages/Apps.tsx", "pages/Audit.tsx",
                "pages/Account.tsx", "pages/Groups.tsx", "pages/Limits.tsx", "pages/Skills.tsx",
                "pages/SkillSecurity.tsx", "pages/skills/", "pages/agents/", "pages/playground/",
                "pages/spaces/", "pages/guardrails/", "pages/me/", "pages/connect/", "pages/DocumentView.tsx",
                "pages/groupPicker.tsx", "ui/")  # what a customer can open
OPERATOR_PAGES = ("ui/moduleDialog.tsx", "ui/moduleActions.tsx", "ui/PluginIcon.tsx",
                  "pages/guardrails/LayerForm.tsx")  # opened only by someone who installs modules or edits settings
DOT = re.compile(r"\u00b7|\\u00b7|&middot;|&#183;|&#xb7;", re.IGNORECASE)  # the middle dot, in any spelling
BAR = re.compile(r"\b(Ring)?Progress\b|\bmeter\b|progress-bar|usage-bar")  # usage shows as figures, never a bar
MAIN = re.compile(r"""(['"`]|>)\s*Main(?: organization)?\s*(['"`]|<)""")  # a 'Main' badge or label
ATTRIBUTE = re.compile(r"""\b(description|info|hint)(?:=|:\s*)(['"])((?:(?!\2).)*)\2""")


def block(text: str, start: int, opener: str, closer: str) -> str:
    """The text from start to the bracket that closes the first opener after it."""
    depth, i = 0, text.index(opener, start)
    while i < len(text):
        depth += text[i] == opener
        depth -= text[i] == closer
        if depth == 0:
            return text[start:i + 1]
        i += 1
    return text[start:]


def tag(text: str, start: int) -> str:
    """An <EmptyBlock ... /> element, braces inside it skipped."""
    depth, i = 0, start
    while i < len(text):
        depth += text[i] == "{"
        depth -= text[i] == "}"
        if depth == 0 and text.startswith("/>", i):
            return text[start:i + 2]
        i += 1
    return text[start:]


def value(part: str, name: str) -> list[str] | None:
    """The literal texts a prop or key holds: one, both sides of a ternary, or none when it is computed."""
    found = re.search(rf"\b{name}(?:=|:\s*)", part)
    if not found:
        return []
    rest = part[found.end():]
    if rest[:1] in "'\"`":
        literal = STRING.match(rest)
        return [literal.group(2)] if literal and "${" not in literal.group(2) else None
    if rest[:1] == "{":
        inner = block(rest, 0, "{", "}")[1:-1]
        texts = [m.group(2) for m in STRING.finditer(inner)]
        return texts if texts and not any("${" in t for t in texts) and not re.search(r"<\w", inner) else None
    return None


def words(text: str) -> int:
    return len(text.replace("’", "'").split())


def judge(where: str, part: str, problems: list[str]) -> None:
    if OK in part:
        return
    titles, descriptions = value(part, "title"), value(part, "description")
    if titles is None or descriptions is None:
        problems.append(f"{where}: a computed title or description; give literals or `// {OK} <reason>`")
        return
    problems.extend(f"{where}: title {t!r} is 2 or 3 words with no final period" for t in titles
                    if not 2 <= words(t) <= 3 or t.endswith("."))
    if not descriptions:
        problems.append(f"{where}: no description sentence")
    problems.extend(f"{where}: description {d!r} is one sentence of at most 6 words, ending with a period"
                    for d in descriptions if words(d) > 6 or not d.endswith(".") or d[:-1].count(".") or "!" in d
                    or "?" in d)
    if not re.search(r"\baction(?:=|:)", part):
        problems.append(f"{where}: no action; add one, or `// {OK} <reason>` when there is nothing to do")


def empty_states(path: Path, problems: list[str]) -> int:
    text, name, seen = path.read_text(encoding="utf-8"), str(path.relative_to(SRC)), 0
    line = lambda i: text.count("\n", 0, i) + 1  # noqa: E731
    for m in re.finditer(r"<EmptyBlock\b", text):
        part = tag(text, m.start())
        if "{..." in part and "title" not in part:
            continue  # spread from an object that is checked where it is written
        before = text[text.rfind("\n", 0, text.rfind("\n", 0, m.start())):m.start()]
        judge(f"{name}:{line(m.start())}", part + (OK if OK in before else ""), problems)
        seen += 1
    for m in re.finditer(r"\bempty(?:=\{\{|:\s*\{|\s*=\s*\{)", text):
        part = block(text, m.end() - 1, "{", "}")
        if "title" in part:
            judge(f"{name}:{line(m.start())}", part, problems)
            seen += 1
    for m in re.finditer(r"\bempty\((['\"])", text):  # a page's own helper: empty(title, description, action)
        args = block(text, m.start() + 5, "(", ")")
        texts = [s.group(2) for s in STRING.finditer(args)][:2]
        has_action = args.count(",") >= 2
        judge(f"{name}:{line(m.start())}", f"title='{texts[0]}' description='{texts[1]}'"
              + (" action={x}" if has_action else ""), problems)
        seen += 1
    return seen


def wording(path: Path, problems: list[str]) -> None:
    """Descriptions stay short and plain; a customer's pages name no setup step unless kept for the operator."""
    name, rows = str(path.relative_to(SRC)), path.read_text(encoding="utf-8").splitlines()
    for n, row in enumerate(rows, 1):
        for m in ATTRIBUTE.finditer(row):
            text = m.group(3)
            if len(text.split()) > LONGEST:
                problems.append(f"{name}:{n}: {m.group(1)} {text!r} is over {LONGEST} words")
            if JARGON.search(text):
                problems.append(f"{name}:{n}: {m.group(1)} {text!r} uses a word a customer would not know")
        customer = name.startswith(TENANT_PAGES) and name not in OPERATOR_PAGES
        if customer and not row.lstrip().startswith(("//", "import", "*")):
            near = " ".join(rows[max(0, n - 3):n])
            literal = " ".join(x.group(2) for x in STRING.finditer(row)) + " " + re.sub(r"[{}<>]", " ", row)
            if OPERATOR.search(literal) and "saas()" not in near and "operator-only" not in near:
                problems.append(f"{name}:{n}: operator wording a customer would see; guard it with session.saas()")


def columns(path: Path, most: int, problems: list[str]) -> None:
    text = path.read_text(encoding="utf-8")
    found = re.search(r"const columns: Column<Org>\[\] = \[", text)
    if not found:
        problems.append(f"{path.name}: no organization columns found")
        return
    keys = re.findall(r"\{\s*key: '", block(text, found.end() - 1, "[", "]"))
    if len(keys) > most:
        problems.append(f"{path.name}: {len(keys)} columns; at most {most}")


def main() -> int:
    problems: list[str] = []
    files = [p for p in SRC.rglob("*.ts*") if not str(p.relative_to(SRC)).startswith(ELSEWHERE)
             and str(p.relative_to(SRC)) not in ELSEWHERE]
    checked = sum(empty_states(p, problems) for p in files if p.suffix == ".tsx")
    for p in files:
        if p.suffix == ".tsx":
            wording(p, problems)
    columns(SRC / "pages" / "Organizations.tsx", 4, problems)
    index = (ROOT / "console" / "index.html").read_text(encoding="utf-8")
    if "<title>Context Gateway</title>" not in index:
        problems.append("console/index.html: the title is Context Gateway")
    texts = [p for p in SRC.rglob("*") if p.suffix in (".ts", ".tsx", ".mjs", ".css", ".html", ".json")]
    for p in [*texts, ROOT / "console" / "index.html"]:  # the sign-in pages and onboarding too
        for n, row in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            where = f"{p.relative_to(ROOT)}:{n}"
            if DOT.search(row):
                problems.append(f"{where}: no middle dot as a separator; use a comma, a gap or a new line")
            if row.lstrip().startswith(("//", "/*", "*")):
                continue
            if BAR.search(row):
                problems.append(f"{where}: no progress bar or meter; show usage with the Stat component")
            if re.search(r"\bworkspaces?\b", row, re.IGNORECASE):
                problems.append(f"{where}: say organization, not workspace; the account is never one")
            if MAIN.search(row):
                problems.append(f"{where}: no organization is the main one; the account is never shown as one")
    for p in [*(ROOT / "modules" / "extensions").glob("*.py"), *(ROOT / "src").rglob("*.py")]:  # mail and errors
        for n, row in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            if DOT.search(row):
                problems.append(f"{p.relative_to(ROOT)}:{n}: no middle dot as a separator")
    for problem in problems:
        print(problem)
    print(f"{checked} empty states, {len(problems)} problems")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
