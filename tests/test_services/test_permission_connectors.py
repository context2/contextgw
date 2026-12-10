# Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
"""SharePoint, Google Drive, S3, Zendesk, ServiceNow and GitHub issues connectors against stand-in APIs: source
permissions become access lists, and documents whose permissions cannot be mapped are skipped, never made public."""
import time
import urllib.parse
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from contextgw.core import plugins
from contextgw.core.model import Principal
from contextgw.providers.base import PUBLIC, source_acl
from modules.github import GitHubIssuesConnector
from modules.google_drive import GoogleDriveConnector
from modules.s3 import S3Connector, sign
from modules.servicenow import ServiceNowConnector
from modules.sharepoint import SharePointConnector
from modules.zendesk import ZendeskConnector

from ..test_security.conftest import make_context

GRAPH = "https://graph.microsoft.com/v1.0"


def routes(connector, monkeypatch, table: dict, posts: dict | None = None):
    """Serve `fetch_json`, `fetch` and `post` from a table of URL prefixes, and record every URL asked for."""
    seen = []

    def lookup(url):
        seen.append(url)
        for prefix in sorted(table, key=len, reverse=True):
            if url.startswith(prefix):
                return table[prefix]
        raise AssertionError(f"unexpected request {url}")

    def fetch(url):
        found = lookup(url)
        return found if isinstance(found, bytes) else b"body"

    monkeypatch.setattr(connector, "fetch_json", lookup)
    monkeypatch.setattr(connector, "fetch", fetch)
    monkeypatch.setattr(connector, "post", lambda url, **kw: SimpleNamespace(json=lambda: (posts or {})[url]))
    return seen


def test_every_connector_is_built_in():
    for name in ("sharepoint", "google-drive", "s3", "zendesk", "servicenow", "github-issues"):
        assert name in plugins.BUILTIN["connector"]


def test_source_acl_fails_closed():
    assert source_acl([]) is None
    assert source_acl(["group:b", "group:a", "group:a"]) == {"read": ["group:a", "group:b"]}
    assert source_acl(["group:a"], everyone=True) == PUBLIC


# SharePoint and OneDrive

def sharepoint_drive(permissions: dict) -> dict:
    files = [{"id": i, "name": f"{i}.md", "file": {}, "webUrl": f"https://acme.sharepoint.com/{i}", "cTag": i}
             for i in permissions]
    table = {f"{GRAPH}/drives/d1/root/delta": {"value": [*files, {"id": "f", "name": "Docs", "folder": {}},
                                                         {"id": "gone", "name": "x.md", "file": {}, "deleted": {}}]}}
    for item, value in permissions.items():
        table[f"{GRAPH}/drives/d1/items/{item}/permissions"] = {"value": value}
        table[f"{GRAPH}/drives/d1/items/{item}/content"] = b"# body"
    return table


def test_sharepoint_copies_permissions_and_skips_what_it_cannot_map(monkeypatch):
    sp = SharePointConnector(token="t", drive="d1", groups={"Finance Team": "finance", "Members": "staff"})
    routes(sp, monkeypatch, sharepoint_drive({
        "entra": [{"grantedToV2": {"group": {"id": "0b1d", "displayName": "Engineering"}}}],
        "named": [{"grantedToV2": {"group": {"id": "77aa", "displayName": "Finance Team"}}},
                  {"grantedToV2": {"user": {"id": "u1", "email": "alice@acme.com"}}}],
        "site": [{"grantedToV2": {"siteGroup": {"id": "3", "displayName": "Members"}}}],
        "unmapped": [{"grantedToV2": {"siteGroup": {"id": "4", "displayName": "Visitors"}}}],
        "link": [{"link": {"scope": "organization"}}],
    }))
    acls = {d.document_id.rsplit("/", 1)[-1]: d.acl["read"] for d in sp.list_changes()}
    assert acls == {"entra": ["group:0b1d"], "named": ["group:finance", "user:alice@acme.com"],
                    "site": ["group:staff"]}


def test_sharepoint_counts_links_only_when_asked(monkeypatch):
    sp = SharePointConnector(token="t", drive="d1", links=True)
    routes(sp, monkeypatch, sharepoint_drive({"link": [{"link": {"scope": "anonymous"}}]}))
    assert [d.acl for d in sp.list_changes()] == [PUBLIC]


def test_sharepoint_walks_a_folder_of_a_site(monkeypatch):
    sp = SharePointConnector(token="t", site="acme.sharepoint.com:/sites/eng", path="/Runbooks/")
    seen = routes(sp, monkeypatch, {
        f"{GRAPH}/sites/acme.sharepoint.com:/sites/eng": {"id": "site1"},
        f"{GRAPH}/sites/site1/drive": {"id": "d1"},
        f"{GRAPH}/drives/d1/root:/Runbooks:/children": {"value": [{"id": "sub", "name": "Old", "folder": {}}],
                                                         "@odata.nextLink": f"{GRAPH}/page2"},
        f"{GRAPH}/page2": {"value": [{"id": "a", "name": "a.md", "file": {}}]},
        f"{GRAPH}/drives/d1/items/sub/children": {"value": [{"id": "b", "name": "b.pdf", "file": {}}]},
        f"{GRAPH}/drives/d1/items/a/": {"value": [{"grantedToV2": {"group": {"id": "g"}}}]},
        f"{GRAPH}/drives/d1/items/b/": {"value": [{"grantedToV2": {"group": {"id": "g"}}}]},
    })
    assert sorted(d.content_type for d in sp.list_changes()) == ["application/pdf", "text/markdown"]
    assert not any("delta" in url for url in seen)


def test_sharepoint_fetches_and_renews_its_token(monkeypatch):
    sp = SharePointConnector(tenant="acme", client_id="c", client_secret="s", drive="d1")
    login = "https://login.microsoftonline.com/acme/oauth2/v2.0/token"
    issued = iter(["first", "second"])
    monkeypatch.setattr(sp, "post", lambda url, **kw: SimpleNamespace(
        json=lambda: {"access_token": next(issued), "expires_in": 3600}) if url == login else None)
    sent = []
    monkeypatch.setattr("contextgw.providers.base.request", lambda method, url, **kw: sent.append(kw["headers"])
                        or SimpleNamespace(content=b"{}"))
    sp.fetch(f"{GRAPH}/drives/d1")
    sp.fetch(f"{GRAPH}/drives/d1")
    sp.expires = time.time() + 30
    sp.fetch(f"{GRAPH}/drives/d1")
    assert [h["Authorization"] for h in sent] == ["Bearer first", "Bearer first", "Bearer second"]


def test_sharepoint_needs_one_location_and_credentials():
    with pytest.raises(ValueError, match="exactly one"):
        SharePointConnector(token="t", drive="d", site="s")
    with pytest.raises(ValueError, match="client_secret"):
        SharePointConnector(drive="d")


# Google Drive

def drive_table(files: list, permissions: dict) -> dict:
    table = {"https://www.googleapis.com/drive/v3/files?": {"files": files}}
    for file_id, value in permissions.items():
        table[f"https://www.googleapis.com/drive/v3/files/{file_id}/permissions"] = {"permissions": value}
        table[f"https://www.googleapis.com/drive/v3/files/{file_id}?alt=media"] = b"%PDF"
        table[f"https://www.googleapis.com/drive/v3/files/{file_id}/export"] = b"<p>doc</p>"
    return table


def test_google_drive_maps_people_groups_and_discoverable_domains(monkeypatch):
    gd = GoogleDriveConnector(drive="shared", token="t", groups={"eng@acme.com": "engineering"}, domains=["acme.com"])
    files = [{"id": "doc", "name": "Plan", "mimeType": "application/vnd.google-apps.document", "modifiedTime": "t1"},
             {"id": "pdf", "name": "spec.pdf", "mimeType": "application/pdf", "modifiedTime": "t2"},
             {"id": "org", "name": "all.pdf", "mimeType": "application/pdf", "modifiedTime": "t3"},
             {"id": "link", "name": "link.pdf", "mimeType": "application/pdf", "modifiedTime": "t4"},
             {"id": "other", "name": "other.pdf", "mimeType": "application/pdf", "modifiedTime": "t5"},
             {"id": "img", "name": "photo.png", "mimeType": "image/png", "modifiedTime": "t6"}]
    seen = routes(gd, monkeypatch, drive_table(files, {
        "doc": [{"type": "group", "emailAddress": "eng@acme.com"}, {"type": "user", "emailAddress": "bo@acme.com"}],
        "pdf": [{"type": "group", "emailAddress": "ops@acme.com"},
                {"type": "user", "emailAddress": "x", "deleted": True}],
        "org": [{"type": "domain", "domain": "acme.com", "allowFileDiscovery": True}],
        "link": [{"type": "anyone", "allowFileDiscovery": False}],
        "other": [{"type": "domain", "domain": "partner.com", "allowFileDiscovery": True}],
    }))
    docs = {d.document_id: d for d in gd.list_changes()}
    assert docs["gdrive/doc"].acl == {"read": ["group:engineering", "user:bo@acme.com"]}
    assert docs["gdrive/doc"].content_type == "text/html" and docs["gdrive/doc"].content == b"<p>doc</p>"
    assert docs["gdrive/pdf"].acl == {"read": ["group:ops@acme.com"]}
    assert docs["gdrive/org"].acl == PUBLIC
    assert set(docs) == {"gdrive/doc", "gdrive/pdf", "gdrive/org"}  # link-only, other domain and images skipped
    query = urllib.parse.parse_qs(urllib.parse.urlsplit(seen[0]).query)
    assert query["corpora"] == ["drive"] and query["driveId"] == ["shared"]


def test_google_drive_walks_subfolders_once(monkeypatch):
    gd = GoogleDriveConnector(folder="root", token="t")
    listings = {"root": [{"id": "sub", "name": "Sub", "mimeType": GoogleDriveConnector.FOLDER},
                         {"id": "a", "name": "a.md", "mimeType": "text/markdown", "modifiedTime": "t"}],
                "sub": [{"id": "root", "name": "Loop", "mimeType": GoogleDriveConnector.FOLDER},
                        {"id": "b", "name": "b.md", "mimeType": "text/markdown", "modifiedTime": "t"}]}

    def fetch_json(url):
        if "/permissions" in url:
            return {"permissions": [{"type": "user", "emailAddress": "a@acme.com"}]}
        folder = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)["q"][0].split("'")[1]
        return {"files": listings[folder]}

    monkeypatch.setattr(gd, "fetch_json", fetch_json)
    monkeypatch.setattr(gd, "fetch", lambda url: b"# x")
    assert sorted(d.document_id for d in gd.list_changes()) == ["gdrive/a", "gdrive/b"]


def test_google_drive_signs_a_service_account_assertion(monkeypatch):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption()).decode()
    account = {"client_email": "contextgw@acme.iam.gserviceaccount.com", "private_key": pem, "private_key_id": "k1",
               "token_uri": "https://oauth2.googleapis.com/token"}
    gd = GoogleDriveConnector(folder="root", credentials=account, subject="admin@acme.com")
    sent = {}

    def post(url, **kw):
        sent.update(kw["data"])
        return SimpleNamespace(json=lambda: {"access_token": "g", "expires_in": 3599})

    monkeypatch.setattr(gd, "post", post)
    assert gd._token() == ("g", 3599.0)
    import jwt
    claims = jwt.decode(sent["assertion"], key.public_key(), algorithms=["RS256"], audience=account["token_uri"])
    assert claims["sub"] == "admin@acme.com" and claims["scope"].endswith("drive.readonly")


# S3-compatible storage

AWS = ("AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY")
EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"


def test_sigv4_matches_the_published_aws_examples():
    when = datetime(2013, 5, 24, tzinfo=UTC)
    get = sign("GET", "https://examplebucket.s3.amazonaws.com/test.txt", "us-east-1", *AWS, {"Range": "bytes=0-9"},
               EMPTY, when)
    assert get["Authorization"].rsplit("=", 1)[1] == "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
    listing = sign("GET", "https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J", "us-east-1", *AWS, {},
                   EMPTY, when)
    expected = "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7"
    assert listing["Authorization"].rsplit("=", 1)[1] == expected


def test_s3_pages_the_listing_and_applies_prefix_access(monkeypatch):
    s3 = S3Connector("docs", *AWS, prefix="kb/", endpoint="https://acct.r2.cloudflarestorage.com", region="auto",
                     prefixes={"kb/finance/": {"read": ["group:finance"]}}, acl={"read": ["group:staff"]})
    ns = 'xmlns="http://s3.amazonaws.com/doc/2006-03-01/"'
    first = (f'<ListBucketResult {ns}><IsTruncated>true</IsTruncated><NextContinuationToken>n1</NextContinuationToken>'
             '<Contents><Key>kb/finance/q4.md</Key><ETag>"e1"</ETag><LastModified>2026-11-01T10:00:00.000Z'
             '</LastModified></Contents><Contents><Key>kb/folder/</Key></Contents></ListBucketResult>').encode()
    second = (f'<ListBucketResult {ns}><IsTruncated>false</IsTruncated><Contents><Key>kb/guide v2.pdf</Key>'
              '<ETag>"e2"</ETag></Contents><Contents><Key>kb/image.png</Key></Contents></ListBucketResult>').encode()
    seen = []

    def fetch(url):
        seen.append(url)
        if "list-type" in url:
            return second if "continuation-token=n1" in url else first
        return b"content"

    monkeypatch.setattr(s3, "fetch", fetch)
    docs = {d.document_id: d for d in s3.list_changes()}
    assert docs["s3/docs/kb/finance/q4"].acl == {"read": ["group:finance"]}
    assert docs["s3/docs/kb/finance/q4"].metadata["last_updated"] == "2026-11-01T10:00:00Z"
    assert docs["s3/docs/kb/guide v2"].acl == {"read": ["group:staff"]}
    assert set(docs) == {"s3/docs/kb/finance/q4", "s3/docs/kb/guide v2"}
    assert "https://acct.r2.cloudflarestorage.com/docs/kb/guide%20v2.pdf" in seen


def test_s3_encodes_a_prefix_as_it_signs_it(monkeypatch):
    s3 = S3Connector("docs", *AWS, prefix="team notes/")
    seen = []
    monkeypatch.setattr(s3, "fetch", lambda url: seen.append(url) or b"<ListBucketResult/>")
    assert list(s3.list_changes()) == []
    assert seen == ["https://docs.s3.us-east-1.amazonaws.com/?list-type=2&prefix=team%20notes%2F"]


def test_s3_signs_every_request(monkeypatch):
    s3 = S3Connector("docs", *AWS, region="eu-west-1", session_token="st")
    sent = {}
    monkeypatch.setattr("modules.s3.request", lambda method, url, **kw: sent.update(url=url, **kw)
                        or SimpleNamespace(content=b""))
    s3.fetch("https://docs.s3.eu-west-1.amazonaws.com/?list-type=2&prefix=")
    auth = sent["headers"]["Authorization"]
    assert "/eu-west-1/s3/aws4_request" in auth and "x-amz-security-token" in auth
    assert sent["headers"]["x-amz-security-token"] == "st"


# Zendesk Help Center

def test_zendesk_maps_segments_and_skips_drafts_and_unmapped(monkeypatch):
    zd = ZendeskConnector("https://acme.zendesk.com", "bot@acme.com", "t", segments={"Agents": ["group:support"]})
    page1 = {"articles": [{"id": 1, "title": "Public", "body": "<p>a</p>", "user_segment_id": None},
                          {"id": 2, "title": "Agents", "body": "<p>b</p>", "user_segment_id": 10},
                          {"id": 3, "title": "VIP", "body": "<p>c</p>", "user_segment_ids": [11]},
                          {"id": 4, "title": "Draft", "draft": True}],
             "meta": {"has_more": True}, "links": {"next": "https://acme.zendesk.com/next"}}
    routes(zd, monkeypatch, {
        "https://acme.zendesk.com/api/v2/help_center/articles.json": page1,
        "https://acme.zendesk.com/next": {"articles": [], "meta": {"has_more": False}},
        "https://acme.zendesk.com/api/v2/help_center/user_segments/10": {"user_segment": {"name": "Agents"}},
        "https://acme.zendesk.com/api/v2/help_center/user_segments/11": {"user_segment": {"name": "VIP customers"}},
    })
    docs = {d.document_id: d for d in zd.list_changes()}
    assert docs["zendesk-1"].acl == PUBLIC and docs["zendesk-2"].acl == {"read": ["group:support"]}
    assert set(docs) == {"zendesk-1", "zendesk-2"}
    assert zd.headers["Authorization"].startswith("Basic ")


# ServiceNow Knowledge

def test_servicenow_uses_article_then_base_criteria_and_refuses_denials(monkeypatch):
    sn = ServiceNowConnector("https://acme.service-now.com", "bot", "pw", criteria={"c-it": "group:it",
                                                                                     "HR staff": ["group:hr"]})
    articles = [
        {"number": "KB1", "short_description": "VPN", "text": "<p>v</p>", "kb_knowledge_base": "kb1",
         "can_read_user_criteria": "c-it", "sys_updated_on": "2026-10-02 09:14:00"},
        {"number": "KB2", "short_description": "Leave", "text": "<p>l</p>", "kb_knowledge_base": "kb2"},
        {"number": "KB3", "short_description": "Open", "kb_knowledge_base": "kb3"},
        {"number": "KB4", "short_description": "Denied", "kb_knowledge_base": "kb3", "can_read_user_criteria": "c-it",
         "cannot_read_user_criteria": "c-contractors"},
        {"number": "KB5", "short_description": "Unknown", "kb_knowledge_base": "kb3", "can_read_user_criteria": "c-x"},
    ]

    def fetch_json(url):
        parts = urllib.parse.urlsplit(url)
        query = urllib.parse.parse_qs(parts.query).get("sysparm_query", [""])[0]
        if parts.path.endswith("/kb_knowledge"):
            return {"result": articles}
        if parts.path.endswith("/kb_uc_can_read_mtom"):
            return {"result": [{"user_criteria": "c-hr"}] if query.endswith("kb2") else []}
        if parts.path.endswith("/kb_uc_cannot_read_mtom"):
            return {"result": []}
        names = {"c-hr": "HR staff", "c-x": "Somebody"}
        return {"result": {"name": names[parts.path.rsplit("/", 1)[-1]]}}

    monkeypatch.setattr(sn, "fetch_json", fetch_json)
    docs = {d.document_id: d for d in sn.list_changes()}
    assert docs["servicenow-KB1"].acl == {"read": ["group:it"]}
    assert docs["servicenow-KB1"].metadata["last_updated"] == "2026-10-02T09:14:00Z"
    assert docs["servicenow-KB2"].acl == {"read": ["group:hr"]}
    assert docs["servicenow-KB3"].acl == PUBLIC
    assert set(docs) == {"servicenow-KB1", "servicenow-KB2", "servicenow-KB3"}


# GitHub issues, pull requests and discussions

def test_github_issues_reads_issues_pulls_and_comments(monkeypatch):
    gh = GitHubIssuesConnector("acme/platform", token="t", days=0)
    issues = [{"number": 1, "title": "Rollback fails", "state": "open", "body": "Steps", "comments": 1,
               "labels": [{"name": "bug"}], "html_url": "https://github.com/acme/platform/issues/1",
               "updated_at": "2026-11-01T00:00:00Z"},
              {"number": 2, "title": "Fix rollback", "state": "closed", "body": "", "comments": 0,
               "pull_request": {"merged_at": "2026-11-02T00:00:00Z"},
               "html_url": "https://github.com/acme/platform/pull/2", "updated_at": "2026-11-02T00:00:00Z"}]
    seen = routes(gh, monkeypatch, {
        "https://api.github.com/repos/acme/platform/issues/1/comments": [{"user": {"login": "sam"}, "body": "Same"}],
        "https://api.github.com/repos/acme/platform/issues?": issues,
        "https://api.github.com/repos/acme/platform": {"private": False},
    })
    docs = {d.document_id: d for d in gh.list_changes()}
    issue = docs["acme/platform/issues/1"].content.decode()
    assert issue.startswith("# Rollback fails\n\nIssue #1 is open, labelled bug.")
    assert "**sam** wrote\n\nSame" in docs["acme/platform/issues/1"].content.decode()
    assert "Pull request #2 is merged." in docs["acme/platform/pull/2"].content.decode()
    assert all(d.acl == PUBLIC for d in docs.values())
    assert not any("since=" in url for url in seen)


def test_github_issues_needs_acl_for_a_private_repository(monkeypatch):
    gh = GitHubIssuesConnector("acme/secret", token="t")
    routes(gh, monkeypatch, {"https://api.github.com/repos/acme/secret": {"private": True}})
    with pytest.raises(ValueError, match="private"):
        list(gh.list_changes())
    gh.acl = {"read": ["group:engineering"]}
    routes(gh, monkeypatch, {"https://api.github.com/repos/acme/secret": {"private": True},
                             "https://api.github.com/repos/acme/secret/issues?": []})
    assert list(gh.list_changes()) == []


def test_github_discussions_stop_at_the_window(monkeypatch):
    gh = GitHubIssuesConnector("acme/platform", token="t", include=["discussions"], days=30)
    recent = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    def node(n, updated):
        return {"number": n, "title": f"Q{n}", "body": "?", "url": f"https://x/{n}", "updatedAt": updated,
                "category": {"name": "Q&A"}, "comments": {"nodes": [{"body": "A", "author": None}]}}

    page = {"data": {"repository": {"discussions": {"pageInfo": {"hasNextPage": True, "endCursor": "c"},
                                                    "nodes": [node(1, recent), node(2, "2020-01-01T00:00:00Z")]}}}}
    routes(gh, monkeypatch, {"https://api.github.com/repos/acme/platform": {"private": False}},
           {"https://api.github.com/graphql": page})
    docs = list(gh.list_changes())
    assert [d.document_id for d in docs] == ["acme/platform/discussions/1"]
    assert "**ghost** wrote" in docs[0].content.decode()
    with pytest.raises(ValueError, match="unknown include"):
        GitHubIssuesConnector("a/b", include=["wiki"])
    with pytest.raises(ValueError, match="need a token"):
        GitHubIssuesConnector("a/b", include=["discussions"])


# End to end: copied permissions decide who finds what

def test_copied_permissions_are_enforced_at_search(cfg, monkeypatch):
    ctx = make_context(cfg)
    sp = SharePointConnector(token="t", drive="d1", groups={"Finance": "finance"})
    routes(sp, monkeypatch, sharepoint_drive({
        "budget": [{"grantedToV2": {"group": {"id": "1", "displayName": "Finance"}}}],
        "hidden": [{"grantedToV2": {"siteGroup": {"id": "9", "displayName": "Owners"}}}],
    }))
    monkeypatch.setattr(sp, "fetch", lambda url: b"# Quarterly budget\n\nThe quarterly budget forecast for platform.")
    for doc in sp.list_changes():
        ctx.pipeline.index(doc, "company")
    ctx.pipeline.flush()
    finance = Principal("fin-bot", None, ("group:finance",))
    results = ctx.search(finance, {"query": "quarterly budget", "spaces": ["company"]})["results"]
    assert {r["document_id"] for r in results if r["document_id"].startswith("sharepoint/")} == {"sharepoint/d1/budget"}
    others = ctx.search(Principal("dev-bot", None, ("group:engineering",)), {"query": "quarterly budget",
                                                                               "spaces": ["company"]})
    assert not any(r["document_id"].startswith("sharepoint/") for r in others["results"])
