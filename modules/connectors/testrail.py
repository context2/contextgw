# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""TestRail test cases, as Markdown."""

from collections.abc import Iterator

from contextgw.core.model import SourceDocument
from contextgw.providers.base import MAX_PAGES, HttpConnector, basic_auth, document


class TestRailConnector(HttpConnector):
    """Test cases of TestRail projects."""

    __test__ = False  # not a pytest class
    name = "testrail"

    def __init__(
        self, base_url: str, user: str, token: str, projects: list[str] | None = None, acl: dict | None = None
    ):
        self.base, self.projects, self.acl = base_url.rstrip("/"), [str(p) for p in projects or []], acl
        self.headers = basic_auth(user, token)

    def _api(self, path: str, **params):
        return self.get_json(f"{self.base}/index.php", {"/api/v2/" + path: "", **params})

    def _suites(self, project: str) -> list[int | None]:
        """The suites of a project, so a project with several is read whole; none listed means one, unnamed."""
        found = self._api(f"get_suites/{project}")
        suites = found.get("suites", []) if isinstance(found, dict) else found
        return [suite["id"] for suite in suites] or [None]

    def _cases(self, project: str, suite: int | None) -> Iterator[dict]:
        for page in range(MAX_PAGES):
            extra = {"suite_id": suite} if suite is not None else {}
            found = self._api(f"get_cases/{project}", limit=250, offset=page * 250, **extra)
            cases = found.get("cases", [])
            yield from cases
            if len(cases) < 250:
                return

    def list_changes(self) -> Iterator[SourceDocument]:
        projects = self.projects or [str(p["id"]) for p in self._api("get_projects").get("projects", [])]
        for project in projects:
            for suite in self._suites(project):
                for case in self._cases(project, suite):
                    steps = case.get("custom_steps") or case.get("custom_steps_separated") or ""
                    if isinstance(steps, list):
                        steps = "\n".join(f"- {s.get('content', '')}" for s in steps)
                    body = f"# C{case['id']}: {case['title']}\n\n{case.get('custom_preconds') or ''}\n\n{steps}"
                    yield document(
                        self,
                        f"testrail-C{case['id']}",
                        case["title"],
                        body,
                        "text/markdown",
                        f"{self.base}/index.php?/cases/view/{case['id']}",
                        str(case.get("updated_on") or "") or None,
                    )
