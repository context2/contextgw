# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""Enrichment plugins: chunk context, entities and links at indexing time; query rewriting at search time."""

import posixpath
import re

from cx.core.model import SourceDocument
from cx.db.models import terms

_LINK = re.compile(r"\[[^\]]*\]\(([^)#\s]+\.md)(?:#[^)]*)?\)|\[\[([^\]|#]+)")
_FOLLOW_UP = re.compile(r"\b(it|its|that|this|they|them|those|these|there|he|she)\b", re.I)


def _lead(parsed: dict, size: int = 160) -> str:
    """The document's opening text, without Markdown punctuation, cut to `size` characters."""
    first = next((s["text"] for s in parsed["sections"] if s["text"].strip()), "")
    plain = re.sub(r"[#*_`>\[\]()-]+", " ", first)
    return re.sub(r"\s+", " ", plain).strip()[:size]


# Contextualizers: one short context string per chunk, indexed and embedded with it.

class LeadContextualizer:
    """Document title and opening lines: deterministic, free, and most of the benefit."""

    def context(self, doc: SourceDocument, parsed: dict, chunk_text: str) -> str:
        return f"{doc.title}. {_lead(parsed)}".strip()


class NoContextualizer:
    def context(self, doc, parsed, chunk_text) -> str:
        return ""




# Extractors: entities ("type:name") and links to other documents, for the knowledge graph.

class LinkExtractor:
    """Front-matter `entities` and `related`, plus Markdown and [[wiki]] links between documents."""

    def extract(self, doc: SourceDocument, parsed: dict) -> dict:
        declared = doc.metadata.get("entities") or {}
        if isinstance(declared, dict):  # {"service": ["billing"], "team": "sre"} -> ["service:billing", "team:sre"]
            pairs = []
            for kind, names in declared.items():
                for name in names if isinstance(names, list) else [names]:
                    pairs.append(f"{kind}:{name}")
            declared = pairs
        text = "\n".join(s["text"] for s in parsed["sections"])
        here = posixpath.dirname(doc.document_id)
        links = list(doc.metadata.get("related") or [])
        for markdown_link, wiki_link in _LINK.findall(text):
            if wiki_link:
                target = wiki_link.strip()
            else:  # a relative .md path, resolved against this document and stripped of its extension
                target = posixpath.normpath(posixpath.join(here, markdown_link))[:-3]
            if target.startswith(".."):  # outside the space's folder: keep the bare name
                target = posixpath.basename(target)
            links.append(target)
        entities = sorted({entity.lower() for entity in declared})
        links = sorted({link for link in links if link != doc.document_id})
        return {"entities": entities, "links": links}




# Rewriters: turn a conversation into one standalone search query.

class ConversationRewriter:
    """Short or referential follow-ups ("and how do I undo it?") borrow the previous user turn."""

    def rewrite(self, questions: list[str]) -> str:
        last = questions[-1]
        follow_up = len(terms(last)) < 6 or _FOLLOW_UP.search(last)
        if len(questions) > 1 and follow_up:
            return f"{questions[-2]} {last}"
        return last




# Summarizers: one overview chunk for long documents, so broad questions find it.

