# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""GitLab, Jira, Notion, Slack and sitemap connectors against stand-in APIs."""
import httpx
import pytest

from contextgw.connectors.gitlab import GitLabConnector
from contextgw.connectors.jira import JiraConnector
from contextgw.connectors.notion import NotionConnector
from contextgw.connectors.sitemap import SitemapConnector
from contextgw.connectors.slack import SlackConnector
from contextgw.core import plugins


def test_the_new_connectors_are_built_in():
    for name in ("gitlab", "jira", "notion", "slack", "sitemap"):
        assert name in plugins.BUILTIN["connector"]


def test_gitlab_reads_every_page_of_the_tree(monkeypatch):
    gl = GitLabConnector("acme/docs")
    first = [{"type": "blob", "path": f"d/{i}.md", "id": str(i)} for i in range(100)]
    monkeypatch.setattr(gl, "fetch_json", lambda url: first if url.endswith("page=1") else
                        [{"type": "blob", "path": "last.md", "id": "x"}])
    monkeypatch.setattr(gl, "fetch", lambda url: b"# hi")
    docs = list(gl.list_changes())
    assert len(docs) == 101 and docs[-1].document_id == "acme/docs/last"


def test_jira_skips_issues_with_a_security_level(monkeypatch):
    jira = JiraConnector("https://acme.atlassian.net", "OPS", "bot@acme.com", "t")
    issues = [{"key": "OPS-1", "fields": {"summary": "Open", "description": "text"}},
              {"key": "OPS-2", "fields": {"summary": "Secret", "security": {"name": "restricted"}}}]
    monkeypatch.setattr(jira, "fetch_json", lambda url: {"issues": issues})
    assert [d.document_id for d in jira.list_changes()] == ["jira-OPS-1"]


def test_notion_pages_become_markdown(monkeypatch):
    notion = NotionConnector("t")
    page = {"id": "p1", "url": "https://notion.so/p1", "properties": {"n": {"type": "title",
            "title": [{"plain_text": "Runbook"}]}}}
    monkeypatch.setattr(notion, "post_json", lambda url, body: {"results": [page], "has_more": False})
    block = {"type": "heading_2", "heading_2": {"rich_text": [{"plain_text": "Rollback"}]}}
    monkeypatch.setattr(notion, "fetch_json", lambda url: {"results": [block], "has_more": False})
    assert next(notion.list_changes()).content == b"# Runbook\n\n## Rollback"


def test_slack_refuses_private_channels_and_failed_calls(monkeypatch):
    slack = SlackConnector(["C1"], "t")
    monkeypatch.setattr(slack, "fetch_json", lambda url: {"ok": True, "channel": {"name": "x", "is_private": True}})
    with pytest.raises(ValueError, match="not public"):
        list(slack.list_changes())
    monkeypatch.setattr(slack, "fetch_json", lambda url: {"ok": False, "error": "invalid_auth"})
    with pytest.raises(ValueError, match="invalid_auth"):
        list(slack.list_changes())


def test_sitemap_stays_on_its_host_and_never_truncates(monkeypatch):
    xml = (b"<urlset><url><loc>https://a.example/one</loc></url><url><loc>https://evil.example/x</loc></url>"
           b"<url><loc>https://a.example/two</loc></url></urlset>")
    site = SitemapConnector("https://a.example/sitemap.xml")
    monkeypatch.setattr(site, "fetch", lambda url: xml if url.endswith(".xml") else b"<p>x</p>")
    assert [d.metadata["source_url"] for d in site.list_changes()] == ["https://a.example/one", "https://a.example/two"]
    site.max_pages = 1
    with pytest.raises(ValueError, match="max_pages"):
        list(site.list_changes())


def test_sitemap_skips_a_page_that_is_gone(monkeypatch):
    site = SitemapConnector("https://a.example/sitemap.xml")
    gone = httpx.Response(404, request=httpx.Request("GET", "https://a.example/gone"))

    def fetch(url):
        if url.endswith(".xml"):
            return b"<urlset><url><loc>https://a.example/gone</loc></url><url><loc>https://a.example/ok</loc></url></urlset>"
        if url.endswith("gone"):
            raise httpx.HTTPStatusError("gone", request=gone.request, response=gone)
        return b"<p>x</p>"

    monkeypatch.setattr(site, "fetch", fetch)
    assert [d.metadata["source_url"] for d in site.list_changes()] == ["https://a.example/ok"]
