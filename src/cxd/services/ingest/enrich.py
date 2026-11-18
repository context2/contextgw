# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Enrichment plugins: chunk context, entities and links at indexing time; query rewriting at search time."""

import posixpath
import re

from cxd.core.config import Config
from cxd.core.llm import LlmPlugin
from cxd.core.model import SourceDocument
from cxd.db.models import terms

_LINK = re.compile(r"\[[^\]]*\]\(([^)#\s]+\.md)(?:#[^)]*)?\)|\[\[([^\]|#]+)")
_FOLLOW_UP = re.compile(r"\b(it|its|that|this|they|them|those|these|there|he|she)\b", re.I)


def _lead(parsed: dict, size: int = 160) -> str:
    first = next((s["text"] for s in parsed["sections"] if s["text"].strip()), "")
    return re.sub(r"\s+", " ", re.sub(r"[#*_`>\[\]()-]+", " ", first)).strip()[:size]


# Contextualizers: one short context string per chunk, indexed and embedded with it.

class LeadContextualizer:
    """Document title and opening lines: deterministic, free, and most of the benefit."""

    def context(self, doc: SourceDocument, parsed: dict, chunk_text: str) -> str:
        return f"{doc.title}. {_lead(parsed)}".strip()


class NoContextualizer:
    def context(self, doc, parsed, chunk_text) -> str:
        return ""


class LlmContextualizer(LlmPlugin):
    """An LLM writes one or two sentences situating each chunk within its document."""

    PROMPT = ("Write one or two sentences that situate the chunk within the document, to improve search "
              "retrieval of the chunk. Answer with the sentences only.")

    def __init__(self, cfg: Config, max_document_chars: int = 6000):
        super().__init__(cfg)
        self.max_chars = max_document_chars

    def context(self, doc: SourceDocument, parsed: dict, chunk_text: str) -> str:
        document = "\n\n".join(s["text"] for s in parsed["sections"])[: self.max_chars]
        return self.ask(f"<document title='{doc.title}'>\n{document}\n</document>\n"
                        f"<chunk>\n{chunk_text}\n</chunk>", 120)


# Extractors: entities ("type:name") and links to other documents, for the knowledge graph.

class LinkExtractor:
    """Front-matter `entities` and `related`, plus Markdown and [[wiki]] links between documents."""

    def extract(self, doc: SourceDocument, parsed: dict) -> dict:
        declared = doc.metadata.get("entities") or {}
        if isinstance(declared, dict):
            declared = [f"{kind}:{name}" for kind, names in declared.items()
                        for name in (names if isinstance(names, list) else [names])]
        text = "\n".join(s["text"] for s in parsed["sections"])
        here = posixpath.dirname(doc.document_id)
        links = list(doc.metadata.get("related") or [])
        for md, wiki in _LINK.findall(text):
            target = wiki.strip() if wiki else posixpath.normpath(posixpath.join(here, md))[:-3]
            links.append(posixpath.basename(target) if target.startswith("..") else target)
        return {"entities": sorted({e.lower() for e in declared}),
                "links": sorted({link for link in links if link != doc.document_id})}


class LlmExtractor(LinkExtractor, LlmPlugin):
    """Links as above, plus entities an LLM finds (services, teams, systems, people)."""

    PROMPT = ("List the named services, systems, teams and people in the text, one per line as type:name "
              "in lowercase (types: service, system, team, person). Answer with the list only.")

    def extract(self, doc: SourceDocument, parsed: dict) -> dict:
        found = super().extract(doc, parsed)
        text = "\n\n".join(s["text"] for s in parsed["sections"])[:6000]
        lines = self.ask(text, 200).splitlines()
        named = {line.strip().lower() for line in lines if re.fullmatch(r"\s*\w+:[\w .-]+\s*", line)}
        return found | {"entities": sorted(set(found["entities"]) | named)}


# Rewriters: turn a conversation into one standalone search query.

class ConversationRewriter:
    """Short or referential follow-ups ("and how do I undo it?") borrow the previous user turn."""

    def rewrite(self, questions: list[str]) -> str:
        last = questions[-1]
        if len(questions) > 1 and (len(terms(last)) < 6 or _FOLLOW_UP.search(last)):
            return f"{questions[-2]} {last}"
        return last


class LlmRewriter(LlmPlugin):
    PROMPT = "Rewrite the user's last question as one standalone search query. Answer with the query only."

    def rewrite(self, questions: list[str]) -> str:
        history = "\n".join(f"- {q}" for q in questions[-6:])
        return self.ask(f"User questions, oldest first:\n{history}", 60)


# Summarizers: one overview chunk for long documents, so broad questions find it.

class LlmSummarizer(LlmPlugin):
    PROMPT = "Summarise the document in at most five sentences: its purpose, main steps and key terms."

    def __init__(self, cfg: Config, min_chars: int = 4000):
        super().__init__(cfg)
        self.min_chars = min_chars

    def summary(self, doc: SourceDocument, parsed: dict) -> str:
        text = "\n\n".join(s["text"] for s in parsed["sections"])
        if len(text) < self.min_chars:
            return ""
        return self.ask(f"<document title='{doc.title}'>\n{text[:12000]}\n</document>")
