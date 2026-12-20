# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""LLM-backed enrichment (needs llm.upstream): chunk context, entities, query rewriting and document summaries."""
import re

from contextgw.core.config import Config
from contextgw.core.model import SourceDocument
from contextgw.models.llm import LlmPlugin
from contextgw.services.ingest.enrich import LinkExtractor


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


class LlmRewriter(LlmPlugin):
    PROMPT = "Rewrite the user's last question as one standalone search query. Answer with the query only."

    def rewrite(self, questions: list[str]) -> str:
        history = "\n".join(f"- {q}" for q in questions[-6:])
        return self.ask(f"User questions, oldest first:\n{history}", 60)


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
