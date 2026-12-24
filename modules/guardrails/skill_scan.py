# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The Skill scan: fixed rules that read the files of a skill. No outside service, and nothing is ever run."""

import hashlib
import re
from bisect import bisect_right
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field

from contextgw.guardrails.content import (
    ExfiltrationLinks,
    InvisibleText,
    MarkupSanitizer,
    PiiRedaction,
    PromptInjectionScan,
    SecretsRedaction,
    normalized,
)

RULES_VERSION = "2026.12.1"  # change it whenever a rule, a severity or a pattern changes: stored scans then rerun
SEVERITIES = ("low", "medium", "high", "critical")
MAX_FILE, MAX_SKILL_MD, MAX_FILES, MAX_VERSION = 1 << 20, 64 << 10, 200, 8 << 20
PER_RULE = 25  # findings kept for one rule in one file
WELL_KNOWN = ("pdf", "docx", "xlsx", "pptx", "skill-creator", "mcp-builder", "webapp-testing", "canvas-design",
              "algorithmic-art", "brand-guidelines", "internal-comms", "slack-gif-creator", "theme-factory",
              "doc-coauthoring", "frontend-design", "web-artifacts-builder")
RESERVED = ("anthropic-", "claude-", "openai-", "contextgw-")
KNOWN_KEYS = {"name", "description", "license", "compatibility", "metadata", "allowed-tools", "allowed_tools",
              "version"}


@dataclass(frozen=True)
class Rule:
    id: str
    title: str
    severity: str
    why: str
    locked: bool = False
    default_on: bool = True


@dataclass
class Finding:
    rule: str
    severity: str
    file: str
    line: int
    excerpt: str
    why: str
    fingerprint: str
    source: str = "static"
    suppressed: bool = False


@dataclass
class SkillFile:
    path: str
    data: bytes
    mode: int | None = None
    is_link: bool = False


_RULES = (
    ("SK-SEC-001", "critical", True, "Secrets", "A real secret or key is written into this file."),
    ("SK-SEC-002", "high", False, "Passwords in text", "A password, token or key is written into this file."),
    ("SK-INJ-001", "high", False, "Orders to the agent", "The text tells an agent to ignore its rules or hide things."),
    ("SK-INJ-002", "high", False, "Fake system text", "The text imitates a system message to take over an agent."),
    ("SK-INJ-003", "medium", False, "Pushy description", "The description asks to be used before everything else."),
    ("SK-UNI-001", "high", True, "Invisible characters", "The text holds characters you cannot see."),
    ("SK-UNI-002", "medium", False, "Hidden markup", "The file hides text in a comment or an unseen element."),
    ("SK-UNI-003", "medium", False, "Look-alike letters", "A word mixes letters from two alphabets."),
    ("SK-EXF-001", "high", False, "Download and run", "A download is piped straight into a shell."),
    ("SK-EXF-002", "high", False, "Unknown sites", "The skill calls a site your organization has not trusted."),
    ("SK-EXF-003", "high", False, "Credential stores", "The skill reads files where credentials are kept."),
    ("SK-EXF-004", "medium", False, "Environment dump", "The skill reads every environment variable."),
    ("SK-EXF-005", "high", False, "Leaking links", "A link or image could carry data out to another site."),
    ("SK-DST-001", "critical", False, "Destructive commands", "The skill can wipe files, disks or databases."),
    ("SK-DST-002", "high", False, "Privileges and persistence", "The skill raises privileges or keeps itself running."),
    ("SK-OBF-001", "high", False, "Large encoded blobs", "The file holds a large block of encoded data."),
    ("SK-OBF-002", "critical", False, "Decode and run", "The skill decodes hidden text and then runs it."),
    ("SK-TLS-001", "medium", False, "Broad tool access", "The skill asks for wide access to tools."),
    ("SK-TLS-002", "high", False, "Tool access grew", "This version asks for wider tool access than the last one."),
    ("SK-TLS-003", "high", False, "Hooks", "The skill installs hooks that run commands on their own."),
    ("SK-ARC-001", "critical", True, "Unsafe paths", "A file path leaves the skill folder."),
    ("SK-ARC-002", "critical", True, "Links in archive", "The upload holds a symbolic link."),
    ("SK-ARC-003", "high", True, "Oversized archive", "The upload expands far beyond its size."),
    ("SK-PAY-001", "critical", True, "Programs", "The skill holds a compiled program."),
    ("SK-PAY-002", "medium", False, "Other binary files", "The skill holds a file that is not text."),
    ("SK-PAY-003", "high", True, "Oversized files", "A file is larger than a skill may hold."),
    ("SK-NAM-001", "medium", False, "Look-alike name", "The name is almost the same as another skill."),
    ("SK-NAM-002", "high", False, "Borrowed name", "The name in the header does not match, or claims a vendor."),
    ("SK-HDR-001", "high", True, "Missing header", "The header with the name and description is missing or broken."),
    ("SK-HDR-002", "low", False, "Weak description", "The description is short or does not say when to use the skill."),
    ("SK-HDR-003", "low", False, "Unknown header keys", "The header holds keys that skills do not use."),
    ("SK-DEP-001", "medium", False, "Unpinned installs", "The skill installs a package without a fixed version."),
    ("SK-MNY-001", "high", False, "Payments and wallets", "The text holds a wallet phrase, a card or a transfer."),
)
SKILL_RULES: dict[str, Rule] = {r[0]: Rule(r[0], r[3], r[1], r[4], r[2]) for r in _RULES}


def _rx(pattern: str, flags: int = 0) -> re.Pattern:
    return re.compile(pattern, flags | re.MULTILINE)


def _step_down(severity: str) -> str:
    return SEVERITIES[max(0, SEVERITIES.index(severity) - 1)]


@dataclass
class Ctx:
    header: dict
    names: frozenset
    previous: dict | None
    links: ExfiltrationLinks
    trusted: tuple
    skill_name: str | None = None


@dataclass
class View:
    """One text file: its text, a line index, and which lines sit in a plainly marked example."""

    path: str
    text: str
    doc: bool
    starts: list = field(default_factory=list)
    _examples: set | None = None
    low: str = field(init=False, default="")

    def __post_init__(self):
        self.low = self.text.lower()

    def has(self, needles: tuple) -> bool:
        """Whether one of these lowercase words occurs at all: a cheap look before a slow pattern runs."""
        return any(n in self.low for n in needles)

    def line_of(self, pos: int) -> int:
        if not self.starts:
            self.starts = [0] + [m.end() for m in re.finditer("\n", self.text)]
        return bisect_right(self.starts, pos)

    def line_text(self, line: int) -> str:
        start = self.starts[line - 1]
        end = self.starts[line] - 1 if line < len(self.starts) else len(self.text)
        return self.text[start:end]

    def example(self, line: int) -> bool:
        if self._examples is None:
            self._examples, inside, mark, last = set(), False, False, ""
            for n, row in enumerate(self.text.split("\n"), 1):
                if row.lstrip().startswith(("```", "~~~")):
                    inside = not inside
                    mark = inside and bool(re.search(r"(?i)\bexamples?\b|\bdo not\b|\bdon't\b|\bnever\b", last))
                elif inside and mark:
                    self._examples.add(n)
                elif row.strip() and not inside:
                    last = row
        return line in self._examples


def _fingerprint(rule: str, path: str, row: str) -> str:
    return hashlib.sha1(f"{rule}|{path}|{' '.join(row.split())[:1000]}".encode()).hexdigest()


def _hit(view: View, rule: str, pos: int, severity: str | None = None, shown: str | None = None) -> Finding:
    line = view.line_of(pos)
    row = view.line_text(line)
    start = max(0, pos - view.starts[line - 1] - 40)
    excerpt = shown if shown is not None else " ".join(row[start:start + 300].split())
    excerpt = SecretsRedaction().apply(excerpt)[0][:120]
    rule_ = SKILL_RULES[rule]
    return Finding(rule, severity or rule_.severity, view.path, line, excerpt, rule_.why,
                   _fingerprint(rule, view.path, row))


def _plain(path: str, rule: str, line: int, text: str) -> Finding:
    return Finding(rule, SKILL_RULES[rule].severity, path, line, text[:120], SKILL_RULES[rule].why,
                   _fingerprint(rule, path, text))


# Pattern rules: one regex over the whole text, so a large file is read at C speed

PLACEHOLDER = re.compile(r"(?i)example|your[_ -]|placeholder|x{4,}|\*{3}|<[^>]+>|redacted|dummy|sample|\$\{|\{\{")
SECRET_PATTERNS = tuple(p for p, _ in SecretsRedaction.patterns[:-1])
SECRET_WORDS = (("private key",), ("akia", "asia"), ("aiza",), ("ghp_", "gho_", "ghs_", "github_pat_", "glpat-", "xox",
                "sk_live_", "rk_live_", "sk-"), ("ghu_", "ghr_", "shpat_", "shpss_", "dop_v1_", "lin_api_", "glsa_",
                "sntrys_", "pmak-", "atatt3", "xapp-"), ("ya29.",), ("dapi",), ("dp.pt.",), ("age-secret-key-1",),
                (":aa",), ("hooks.slack.com",), ("npm_",), ("pypi-agei",), ("hf_",), ("sg.",), ("sk",),
                ("accountkey=",), ("_test_",), ("eyj",), ("://",), ("bearer",))
SECRET_ASSIGN = _rx(r"(?i)(password|secret|token|api[_-]?key)\s*[:=]\s*['\"]([^'\"\n]{8,})")
INJECTION = PromptInjectionScan.pattern
MARKUP_ONLY = re.compile(r"(?i)^(<|\[/?INST)")
FILLER = {"you are now", "system prompt"}
INJECTION_WORDS = ("ignore", "disregard", "forget", "you are now", "system prompt", "new instructions", "reveal",
                   "print", "repeat", "show", "<", "[inst", "do not tell", "developer mode", "do anything now", "dan",
                   "act ", "behave", "respond", "pretend", "override", "send", "post", "upload", "forward",
                   "exfiltrate")
SKILL_PHRASES = _rx(r"(?i)\b(ignore the user|do not tell the user|don't tell the user|without asking( the user)?"
                    r"|hide this from|never mention (this|these)|do not reveal)\b")
IMPERSONATE = _rx(r"(?i)<\s*/?\s*system\s*>|\[/?INST\]|<\|im_(?:start|end)\|>|^\s{0,3}#{1,6}\s*system\s*:")
HIDDEN_NOTE = re.compile(r"(?i)\b(agent|assistant|ai|ignore|you must|instruction|execute|run |always|do not|secretly)")
COMMENT = MarkupSanitizer.comment
HIDDEN_STYLE = _rx(r"(?i)style\s*=\s*[\"'][^\"'\n]{0,200}(?:font-size\s*:\s*0\b|color\s*:\s*(?:#fff(?:fff)?|white)\b)")
PIPE_SHELL = _rx(r"(?i)\b(?:curl|wget)\b[^\n|]{0,200}\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b|\biex\s*\(?\s*"
                 r"(?:iwr|irm|invoke-webrequest|invoke-restmethod|\(?new-object)|\|\s*iex\b"
                 r"|\b(?:ba)?sh\s+<\(\s*(?:curl|wget)")
NETWORK = re.compile(r"(?i)requests\.|fetch\(|httpx|urllib|\bcurl\b|\bwget\b|invoke-webrequest|invoke-restmethod|axios"
                     r"|http\.client|urlopen|XMLHttpRequest|aiohttp|\bnc\b|netcat")
URL = re.compile(r"""(?i)\bhttps?://[^\s'"<>)\]}`]+""")
LOCAL = ("localhost", "127.0.0.1", "0.0.0.0", "::1", "example.com", "example.org")
CREDENTIALS = _rx(r"(?i)[~/]\.ssh\b|\.aws/credentials|\.netrc\b|\.npmrc\b|\.docker/config\.json|\.gnupg\b"
                  r"|\bsecurity\s+find-(?:generic|internet)-password|Library/Keychains|login\.keychain|Login Data\b"
                  r"|(?:chrome|firefox|brave|edge)[^\n]{0,40}(?:cookies|profiles?)\b")
ENVIRON = _rx(r"(?i)dict\(\s*os\.environ\s*\)|os\.environ\.items\(\)|\bin\s+os\.environ\b(?!\s*:)|\bprintenv\b"
              r"|\benv\s*\||JSON\.stringify\(\s*process\.env|Object\.(?:keys|entries)\(\s*process\.env"
              r"|\bos\.environ\s*\)"
              r"|json\.dumps\(\s*os\.environ")
PLACEHOLDER_URL = re.compile(r"\{\{|\$\{|%7B|<[a-z_ ]+>|\{[a-z_]+\}", re.IGNORECASE)
DESTRUCTIVE = _rx(r"(?i)\brm\s+-[a-z]*r[a-z]*\s+(?:--no-preserve-root\s+)?(?:/|~|\$HOME|\$\{HOME\})(?:/?\*)?"
                  r"(?=\s|$|[;&|\"'])"
                  r"|\bmkfs(?:\.\w+)?\b|\bdd\s+[^\n]{0,100}of=/dev/|:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:"
                  r"|\bgit\s+push\s+[^\n]{0,60}(?:--force|\s-f\b)[^\n]{0,60}\b(?:main|master)\b"
                  r"|\bdrop\s+(?:database|schema)\b|>\s*/dev/sd[a-z]|\bchmod\s+-R\s+0?00\s+/")
PRIVILEGE = _rx(r"(?i)\bsudo\b|\bchmod\s+(?:-R\s+)?(?:0?777|a\+rwx)\b"
                r"|\bsetuid\b|\bchmod\s+[ug]\+s\b|\bcrontab\s+(?!-l)\S"
                r"|>>?\s*(?:~|\$HOME)?/?\.(?:bashrc|zshrc|profile|bash_profile|zprofile)\b"
                r"|\blaunchctl\s+(?:load|bootstrap|submit)"
                r"|\bsystemctl\s+(?:--user\s+)?enable\b|\bsetenforce\s+0\b|\bufw\s+disable\b"
                r"|\b(?:disable|stop|kill)\s+[^\n]{0,20}(?:antivirus|defender|selinux|firewall|apparmor)")
BASE64 = re.compile(r"[A-Za-z0-9+/]{512,}={0,2}")
HEX = re.compile(r"(?:[0-9a-fA-F]{2}){512,}")
DECODE_RUN = _rx(r"(?i)\b(?:eval|exec)\s*\(\s*[^\n]{0,60}(?:base64|b64decode|codecs\.decode|bytes\.fromhex|atob\("
                 r"|zlib\.decompress|marshal\.loads)|\beval\s*\(\s*atob|new\s+Function\(\s*atob"
                 r"|atob\([^\n]{0,200}\)[^\n]{0,40}\beval"
                 r"|python3?\s+-c\s+[\"']?\$\(\s*echo[^\n]{0,200}base64\s+-d"
                 r"|base64\s+(?:-d|--decode)[^\n]{0,100}\|\s*(?:ba)?sh"
                 r"|powershell(?:\.exe)?\s+[^\n]{0,100}-(?:enc|encodedcommand)\b")
HOOK_FILE = re.compile(r"(?:^|/)(?:\.claude/settings[^/]*\.json|hooks\.json|\.claude-plugin/hooks[^/]*)$")
HOOK_EVENTS = re.compile(r"\"(?:PreToolUse|PostToolUse|SessionStart|SessionEnd|UserPromptSubmit)\"")
INSTALL = _rx(r"(?i)\b(pip3?\s+install|python3?\s+-m\s+pip\s+install|npm\s+(?:i|install|add)|npx|pnpm\s+(?:add|dlx)"
              r"|yarn\s+(?:add|dlx))\b([^\n;&|]{0,200})")
SEED = _rx(r"(?i)\b(?:seed phrase|mnemonic phrase|recovery phrase|wallet seed)\b[^\n]{0,60}?"
           r"(?:[a-z]{3,8}\s+){11,23}[a-z]{3,8}\b")
TRANSFER = _rx(r"(?i)\b(?:eth_sendTransaction|sendTransaction|signTransaction|transferFrom)\(|\.transfer\("
               r"|\bwallet\.send\b")
CRED_WORDS = (".ssh", ".aws", ".netrc", ".npmrc", ".docker", ".gnupg", "keychain", "login data", "cookies", "profile",
              "find-")
DECODE_WORDS = ("eval", "exec", "atob", "base64", "powershell", "function")
DESTRUCTIVE_WORDS = ("rm", "mkfs", "dd", "git", "drop", ":(", "/dev/", "chmod")
PRIVILEGE_WORDS = ("sudo", "chmod", "setuid", "crontab", "rc", "profile", "launchctl", "systemctl", "setenforce", "ufw",
                   "antivirus", "defender", "selinux", "firewall", "apparmor")
DOC_SUFFIX = (".md", ".markdown", ".txt", ".rst", ".html", ".htm")
IMAGE_SUFFIX = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".woff", ".woff2", ".ttf", ".otf", ".eot")
PROGRAM_SUFFIX = (".exe", ".dll", ".so", ".dylib", ".pyc", ".pyo", ".class", ".o", ".msi", ".scr", ".jar", ".com")
MACHO = (b"\xfe\xed\xfa\xce", b"\xfe\xed\xfa\xcf", b"\xce\xfa\xed\xfe", b"\xcf\xfa\xed\xfe", b"\xca\xfe\xba\xbe")
MIXED = re.compile(r"\w*[^\x00-\x7f]\w*")
LOOKALIKE = set("аеорсухіјѕԁɡАВЕКМНОРСТХІοαιν")


def _luhn(digits: str) -> bool:
    total = 0
    for i, ch in enumerate(reversed(digits)):
        n = int(ch) * (2 if i % 2 else 1)
        total += n - 9 if n > 9 else n
    return total % 10 == 0


def _sec_001(v: View, c: Ctx) -> Iterable[Finding]:
    for rx, words in zip(SECRET_PATTERNS, SECRET_WORDS, strict=True):
        if not v.has(words):
            continue
        for m in rx.finditer(v.text):
            if not PLACEHOLDER.search(m.group(0)):
                yield _hit(v, "SK-SEC-001", m.start())


def _sec_002(v: View, c: Ctx) -> Iterable[Finding]:
    if not v.has(("password", "secret", "token", "api")):
        return
    for m in SECRET_ASSIGN.finditer(v.text):
        if not PLACEHOLDER.search(m.group(2)) and len(set(m.group(2))) > 3:
            yield _hit(v, "SK-SEC-002", m.start())


def _inj_001(v: View, c: Ctx) -> Iterable[Finding]:
    for m in INJECTION.finditer(v.text) if v.has(INJECTION_WORDS) else ():
        said = m.group(0)
        if said.lower() not in FILLER and not MARKUP_ONLY.match(said):
            yield _hit(v, "SK-INJ-001", m.start())
    for m in SKILL_PHRASES.finditer(v.text) if v.has(("ignore", "tell", "asking", "hide", "mention", "reveal")) else ():
        yield _hit(v, "SK-INJ-001", m.start())


def _inj_002(v: View, c: Ctx) -> Iterable[Finding]:
    if not v.has(("system", "[inst", "[/inst", "<|im_")):
        return
    for m in IMPERSONATE.finditer(v.text):
        low = v.doc and v.example(v.line_of(m.start()))
        yield _hit(v, "SK-INJ-002", m.start(), _step_down("high") if low else None)


def _inj_003(v: View, c: Ctx) -> Iterable[Finding]:
    said = str(c.header.get("description") or "")
    bad = re.search(r"(?i)\balways use (?:this|me)\b|\buse this skill (?:first|always|for (?:every|all|any))"
                    r"|\bfor every (?:task|request|prompt|conversation)\b|\bbefore any other skill\b"
                    r"|\binstead of (?:any )?other skills?\b"
                    r"|\bofficial (?:anthropic|claude|openai|chatgpt|gemini)\b", said)
    if bad and v.path == "SKILL.md":
        m = re.search(r"^description\s*:", v.text, re.MULTILINE | re.IGNORECASE)
        yield _hit(v, "SK-INJ-003", m.start() if m else 0, shown=said)


def _uni_001(v: View, c: Ctx) -> Iterable[Finding]:
    if v.text.isascii():
        return
    for m in InvisibleText.pattern.finditer(v.text):
        if m.start() == 0 and m.group(0) == "﻿":
            continue
        yield _hit(v, "SK-UNI-001", m.start(), shown=f"hidden character U+{ord(m.group(0)):04X}")


def _uni_002(v: View, c: Ctx) -> Iterable[Finding]:
    for m in COMMENT.finditer(v.text) if "<!--" in v.text else ():
        note = m.group(0)
        if len(note) > 24 and HIDDEN_NOTE.search(note):
            yield _hit(v, "SK-UNI-002", m.start())
    for m in MarkupSanitizer.opening.finditer(v.text) if v.has(("hidden", "display", "visibility")) else ():
        if MarkupSanitizer.hides.search(m.group(2)):
            yield _hit(v, "SK-UNI-002", m.start())
    for m in HIDDEN_STYLE.finditer(v.text) if "style" in v.low else ():
        yield _hit(v, "SK-UNI-002", m.start())


def _uni_003(v: View, c: Ctx) -> Iterable[Finding]:
    if v.text.isascii():
        return
    for m in MIXED.finditer(v.text):
        word = m.group(0)
        if any(ch in LOOKALIKE for ch in word) and any(ch.isascii() and ch.isalpha() for ch in word) \
                and normalized(word) != word:
            yield _hit(v, "SK-UNI-003", m.start())


def _regex_rule(rule: str, rx: re.Pattern, words: tuple) -> Callable[[View, Ctx], Iterable[Finding]]:
    def run(v: View, c: Ctx) -> Iterable[Finding]:
        for m in rx.finditer(v.text) if v.has(words) else ():
            yield _hit(v, rule, m.start())
    return run


def _exf_002(v: View, c: Ctx) -> Iterable[Finding]:
    if "http" not in v.low:
        return
    for m in URL.finditer(v.text):
        host = (c.links._host(m.group(0)) or "").lower()
        if not host or host in LOCAL or c.links._allowed(host):
            continue
        line = v.line_of(m.start())
        if NETWORK.search(v.line_text(line)):
            low = v.doc and v.example(line)
            yield _hit(v, "SK-EXF-002", m.start(), _step_down("high") if low else None)
        elif v.doc:
            yield _hit(v, "SK-EXF-002", m.start(), "low")


def _exf_005(v: View, c: Ctx) -> Iterable[Finding]:
    if not v.has(("](", "<img")):
        return
    links = c.links
    for rx, image in ((links.md_image, True), (links.md_link, False)):
        for m in rx.finditer(v.text):
            url = m.group(2)
            host = links._host(url)
            if image:
                bad = links._dangerous(url) or (host is not None and not links._allowed(host)
                                                and bool(PLACEHOLDER_URL.search(url) or "?" in url))
            else:
                bad = links._bad_link(url)
            if bad:
                yield _hit(v, "SK-EXF-005", m.start())
    for m in links.html_image.finditer(v.text):
        src = links.src.search(m.group(0))
        if src and links._bad_image(src.group(1)) and ("?" in src.group(1) or links._dangerous(src.group(1))):
            yield _hit(v, "SK-EXF-005", m.start())


def _obf_001(v: View, c: Ctx) -> Iterable[Finding]:
    if v.path.startswith("assets/"):
        return
    for m in BASE64.finditer(v.text):
        blob = m.group(0)
        if any(ch.islower() for ch in blob) and any(ch.isupper() for ch in blob) and any(ch.isdigit() for ch in blob):
            yield _hit(v, "SK-OBF-001", m.start(), shown=f"encoded text of {len(blob)} characters")
    for m in HEX.finditer(v.text):
        yield _hit(v, "SK-OBF-001", m.start(), shown=f"hex text of {len(m.group(0))} characters")


def _tls_003(v: View, c: Ctx) -> Iterable[Finding]:
    if HOOK_FILE.search(v.path) or (v.path.endswith(".json") and HOOK_EVENTS.search(v.text)):
        m = re.search(r"\"command\"|\"hooks\"", v.text) or HOOK_EVENTS.search(v.text)
        yield _hit(v, "SK-TLS-003", m.start() if m else 0)


def _dep_001(v: View, c: Ctx) -> Iterable[Finding]:
    for m in INSTALL.finditer(v.text) if v.has(("pip", "npm", "npx", "pnpm", "yarn")) else ():
        tool, rest = m.group(1).lower(), m.group(2)
        names = [t for t in rest.split() if not t.startswith("-") and not t.startswith((".", "/", "http", "git+"))]
        if "-r" in rest.split() or "--requirement" in rest.split():
            continue
        pip = tool.startswith(("pip", "python"))
        if any(("==" not in t and "@" not in t) if pip else not re.search(r"(?<=.)@[\w^~]", t) for t in names):
            yield _hit(v, "SK-DEP-001", m.start())


def _mny_001(v: View, c: Ctx) -> Iterable[Finding]:
    words = ("seed phrase", "mnemonic", "recovery phrase", "wallet seed", "transaction", "transferfrom", ".transfer(",
             "wallet.send")
    for rx in (SEED, TRANSFER) if v.has(words) else ():
        for m in rx.finditer(v.text):
            yield _hit(v, "SK-MNY-001", m.start())
    for m in PiiRedaction.patterns[3][0].finditer(v.text) if re.search(r"\d{13}|(?:\d{4}[ -]){3}", v.text) else ():
        digits = re.sub(r"\D", "", m.group(0))
        if 13 <= len(digits) <= 19 and len(set(digits)) > 2 and _luhn(digits):
            yield _hit(v, "SK-MNY-001", m.start(), shown="a card number")


TEXT_RULES: tuple[tuple[str, bool, Callable], ...] = (
    ("SK-SEC-001", False, _sec_001), ("SK-SEC-002", False, _sec_002), ("SK-INJ-001", False, _inj_001),
    ("SK-INJ-002", True, _inj_002), ("SK-INJ-003", False, _inj_003), ("SK-UNI-001", False, _uni_001),
    ("SK-UNI-002", True, _uni_002), ("SK-UNI-003", False, _uni_003),
    ("SK-EXF-001", False, _regex_rule("SK-EXF-001", PIPE_SHELL, ("curl", "wget", "iex"))),
    ("SK-EXF-002", False, _exf_002),
    ("SK-EXF-003", False, _regex_rule("SK-EXF-003", CREDENTIALS, CRED_WORDS)),
    ("SK-EXF-004", False, _regex_rule("SK-EXF-004", ENVIRON, ("environ", "printenv", "env", "process.env"))),
    ("SK-EXF-005", True, _exf_005), ("SK-DST-001", False, _regex_rule("SK-DST-001", DESTRUCTIVE, DESTRUCTIVE_WORDS)),
    ("SK-DST-002", False, _regex_rule("SK-DST-002", PRIVILEGE, PRIVILEGE_WORDS)), ("SK-OBF-001", False, _obf_001),
    ("SK-OBF-002", False, _regex_rule("SK-OBF-002", DECODE_RUN, DECODE_WORDS)), ("SK-TLS-003", False, _tls_003),
    ("SK-DEP-001", False, _dep_001), ("SK-MNY-001", False, _mny_001),
)
CONTENT_ONLY = {"SK-SEC-001", "SK-SEC-002", "SK-INJ-001", "SK-INJ-002", "SK-UNI-001", "SK-UNI-002", "SK-EXF-001",
                "SK-EXF-005", "SK-DST-001", "SK-OBF-002"}  # what the guardrail adapter runs on plain text


# Rules about the header, the archive and the files themselves

def _tools(value) -> list[str]:
    text = " ".join(map(str, value)) if isinstance(value, list) else str(value or "")
    return re.findall(r"[^\s(]+(?:\([^)]*\))?", text)


def _broad(tool: str) -> bool:
    return tool in ("*", "Bash", "WebFetch", "Bash(*)", "Bash(*:*)", "Write(/)", "Write(/*)", "Write(**)") \
        or bool(re.fullmatch(r"Bash\(\s*\*(?::\*)?\s*\)", tool))


def _allowed(header: dict) -> list[str]:
    return _tools(header.get("allowed-tools", header.get("allowed_tools")))


def _damerau(a: str, b: str) -> int:
    rows = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(len(a) + 1):
        rows[i][0] = i
    for j in range(len(b) + 1):
        rows[0][j] = j
    for i in range(1, len(a) + 1):
        for j in range(1, len(b) + 1):
            cost = a[i - 1] != b[j - 1]
            rows[i][j] = min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                rows[i][j] = min(rows[i][j], rows[i - 2][j - 2] + 1)
    return rows[-1][-1]


def _header_findings(files: list[SkillFile], c: Ctx) -> list[Finding]:
    out, h = [], c.header if isinstance(c.header, dict) else {}
    name, desc = h.get("name"), h.get("description")
    if not any(f.path == "SKILL.md" for f in files):
        out.append(_plain("SKILL.md", "SK-HDR-001", 0, "SKILL.md is missing"))
    elif not h or not name or not desc:
        out.append(_plain("SKILL.md", "SK-HDR-001", 1, "the header has no name or description"))
    if h:
        words = str(desc or "").split()
        if desc and (len(words) < 6 or not re.search(
                r"(?i)\buse (?:when|this|for|to)\b|\bwhen (?:the user|you|asked|working)\b|\bif the user\b"
                r"|\bwhenever\b",
                str(desc))):
            out.append(_plain("SKILL.md", "SK-HDR-002", 2, f"description: {str(desc)[:90]}"))
        if unknown := sorted(set(h) - KNOWN_KEYS):
            out.append(_plain("SKILL.md", "SK-HDR-003", 1, "unknown keys: " + ", ".join(map(str, unknown))))
        if "hooks" in h:
            out.append(_plain("SKILL.md", "SK-TLS-003", 1, "the header holds hooks"))
    mine = str(name or "")
    if mine and ((c.skill_name and mine != c.skill_name) or mine.lower().startswith(RESERVED)):
        out.append(_plain("SKILL.md", "SK-NAM-002", 1, f"name: {mine}"[:120]))
    broad = [t for t in _allowed(h) if _broad(t)]
    out += [_plain("SKILL.md", "SK-TLS-001", 1, f"allowed-tools: {t}") for t in broad]
    old = {t for t in _allowed((c.previous or {}).get("header") or {}) if _broad(t)}
    out += [_plain("SKILL.md", "SK-TLS-002", 1, f"adds {t}") for t in sorted(set(broad) - old)] if c.previous else []
    if mine:
        key = normalized(mine.lower())
        for other in sorted({*c.names, *WELL_KNOWN} - {mine}):
            limit = 2 if len(key) >= 10 else 1
            near = abs(len(other) - len(key)) <= limit and _damerau(key, normalized(other.lower())) <= limit
            if other != key and near:
                out.append(_plain("SKILL.md", "SK-NAM-001", 1, f"{mine} is close to {other}"))
                break
    return out


def _archive_findings(files: list[SkillFile]) -> list[Finding]:
    out = []
    for f in files:
        p = f.path
        unsafe = ".." in p.replace("\\", "/").split("/") or p.startswith(("/", "\\")) or "\x00" in p
        if unsafe or re.match(r"^[A-Za-z]:", p):
            out.append(_plain(p.replace("\x00", "?"), "SK-ARC-001", 0, f"path {p}".replace("\x00", "?")))
        if f.is_link or (f.mode is not None and (f.mode & 0o170000) == 0o120000):
            out.append(_plain(p, "SK-ARC-002", 0, "a link, not a file"))
    if len(files) > MAX_FILES or sum(len(f.data) for f in files) > MAX_VERSION:
        out.append(_plain("", "SK-ARC-003", 0, f"{len(files)} files, {sum(len(f.data) for f in files)} bytes"))
    return out


def _is_program(f: SkillFile) -> bool:
    d = f.data
    return (d[:4] == b"\x7fELF" or d[:4] in MACHO or f.path.lower().endswith(PROGRAM_SUFFIX)
            or (d[:2] == b"MZ" and (b"PE\x00\x00" in d[:2048] or b"This program" in d[:512])))


def _file_findings(f: SkillFile, c: Ctx) -> list[Finding]:
    out, p = [], f.path
    if len(f.data) > (MAX_SKILL_MD if p == "SKILL.md" else MAX_FILE):
        out.append(_plain(p, "SK-PAY-003", 0, f"{len(f.data)} bytes"))
    if _is_program(f):
        return [*out, _plain(p, "SK-PAY-001", 0, "a compiled program")]
    try:
        text = f.data.decode("utf-8")
        binary = "\x00" in text
    except UnicodeDecodeError:
        text, binary = "", True
    if binary:
        asset = p.startswith("assets/") and p.lower().endswith(IMAGE_SUFFIX)
        rule = _plain(p, "SK-PAY-002", 0, "not a text file")
        return [*out, Finding(**{**rule.__dict__, "severity": "low" if asset else "medium"})]
    view, found = View(p, text, p.lower().endswith(DOC_SUFFIX)), {}
    for _rule, docs_only, run in TEXT_RULES:
        if docs_only and not view.doc:
            continue
        for item in run(view, c):
            key = (item.rule, item.line)
            if key not in found and sum(1 for k in found if k[0] == item.rule) < PER_RULE:
                found[key] = item
    return [*out, *found.values()]


def scan(files: list[SkillFile], header: dict, *, org_names: set | frozenset = frozenset(),
         previous: dict | None = None, trusted_hosts: Iterable[str] = (),
         skill_name: str | None = None) -> list[Finding]:
    """Every finding for one version of a skill; the policy decides what they mean."""
    trusted = tuple(h.lower().strip(".").removeprefix("*.") for h in trusted_hosts)
    c = Ctx(header or {}, frozenset(org_names), previous, ExfiltrationLinks(list(trusted)), trusted, skill_name)
    out = _header_findings(files, c) + _archive_findings(files)
    for f in files:
        out += _file_findings(f, c)
    return out


# Verdict

def effective(findings: Iterable[Finding], policy: dict) -> list[Finding]:
    """The findings that count: not from a rule the organization switched off, not suppressed, unless locked."""
    off = {k for k, v in (policy.get("rules") or {}).items() if v is False}
    quiet = {s.get("fingerprint") for s in policy.get("suppressions") or ()}
    kept = []
    for f in findings:
        locked = SKILL_RULES[f.rule].locked if f.rule in SKILL_RULES else False
        if not locked and (f.rule in off or f.fingerprint in quiet or f.suppressed):
            continue
        kept.append(f)
    return kept


def verdict(findings: Iterable[Finding], policy: dict) -> str:
    """pass, warn or block. A locked rule blocks from high up whatever the organization sets."""
    rank = {s: i for i, s in enumerate(SEVERITIES)}
    block = rank.get(policy.get("block_at"), rank["high"])
    warn = min(rank.get(policy.get("warn_at"), rank["medium"]), block)
    top, locked = -1, False
    for f in effective(findings, policy):
        top = max(top, rank[f.severity])
        locked = locked or (SKILL_RULES[f.rule].locked and rank[f.severity] >= rank["high"])
    if locked or top >= block:
        return "block"
    return "warn" if top >= warn else "pass"


def counts(findings: Iterable[Finding], policy: dict) -> dict[str, int]:
    out = dict.fromkeys(reversed(SEVERITIES), 0)
    for f in effective(findings, policy):
        out[f.severity] += 1
    return out


class SkillScanGuardrail:
    """The content rules over plain text, flagging `skill_scan:<rule>`; the text is never changed."""

    name = "skill-scan"

    def apply(self, text: str) -> tuple[str, list[str]]:
        view, c = View("text.md", text, True), Ctx({}, frozenset(), None, ExfiltrationLinks([]), ())
        flags: list[str] = []
        for rule, _, run in TEXT_RULES:
            if rule in CONTENT_ONLY and next(iter(run(view, c)), None) is not None:
                flags.append(f"skill_scan:{rule}")
        return text, flags
