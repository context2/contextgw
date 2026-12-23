# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Console copy: short empty states with one action, the product title, the Organizations table and its words."""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "console" / "src"
ELSEWHERE = ("gate/", "pages/Onboarding.tsx", "ui/GettingStarted.tsx")  # the sign-in pages check their own copy
STRING = re.compile(r"""(['"`])((?:\\.|(?!\1).)*)\1""")
OK = "copy-ok:"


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
    columns(SRC / "pages" / "Organizations.tsx", 4, problems)
    index = (ROOT / "console" / "index.html").read_text(encoding="utf-8")
    if "<title>Context Gateway</title>" not in index:
        problems.append("console/index.html: the title is Context Gateway")
    for p in [*files, ROOT / "console" / "index.html"]:
        for n, row in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            where = f"{p.relative_to(ROOT)}:{n}"
            if "Context Gateway ·" in row or "Context Gateway &middot;" in row:
                problems.append(f"{where}: the product name stands alone, never `Context Gateway ·`")
            if re.search(r"\bworkspaces?\b", row, re.IGNORECASE) and not row.lstrip().startswith(("//", "/*", "*")):
                problems.append(f"{where}: say organization, not workspace")
    for problem in problems:
        print(problem)
    print(f"{checked} empty states, {len(problems)} problems")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
