# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The connectors that read from a service, against stand-in answers; none has run against the live service."""

import base64
import email.message
import importlib
import inspect
import json
import urllib.parse

import pytest

from contextgw.connectors.cloudfiles import readable
from contextgw.core import plugins
from contextgw.extensions.console import PLUGIN_INFO

AUTH = {"Authorization": "Bearer t"}


class Answer:
    def __init__(self, payload):
        self.payload, self.status_code = payload, 200

    @property
    def content(self) -> bytes:
        return self.payload if isinstance(self.payload, bytes) else json.dumps(self.payload).encode()

    @property
    def text(self) -> str:
        return self.content.decode()

    def json(self):
        return json.loads(self.content)

    def raise_for_status(self):
        return self


@pytest.fixture
def serve(monkeypatch):
    """Answer the connectors' HTTP calls from a table of (method, text in the url, answer)."""
    calls = []

    def install(*routes):
        def request(method, url, **kw):
            full = url + (f"?{urllib.parse.urlencode(kw['params'])}" if kw.get("params") else "")
            calls.append({"method": method, "url": full, **kw})
            for verb, needle, answer in routes:
                if verb == method and needle in full:
                    return Answer(answer(kw) if callable(answer) else answer)
            raise AssertionError(f"nothing answers {method} {full}")

        monkeypatch.setattr("contextgw.providers.base.request", request)
        return calls

    return install


def docs(connector):
    return {d.document_id: d for d in connector.list_changes()}


def load(name, **settings):
    return plugins.load("connector", {"type": name, **settings})


def test_servicenow_is_gone_and_every_connector_ships_with_a_description():
    assert "servicenow" not in plugins.BUILTIN["connector"]
    missing = [n for n in plugins.BUILTIN["connector"] if ("connector", n) not in PLUGIN_INFO]
    assert not missing, f"connectors without a description: {missing}"
    assert not {n for k, n in plugins.MARKETPLACE if k == "connector"}


def test_every_connector_loads_from_its_settings_and_says_what_it_lacks():
    minimal = {
        "bookstack": {"base_url": "https://w.x", "token_id": "i", "token_secret": "s"},
        "outline": {"token": "t"},
        "mediawiki": {"base_url": "https://w.x"},
        "wikipedia": {"pages": ["Cat"]},
        "discourse": {"base_url": "https://f.x", "api_key": "k"},
        "canvas": {"base_url": "https://c.x", "token": "t"},
        "guru": {"user": "u", "token": "t"},
        "linear": {"token": "t"},
        "asana": {"token": "t", "projects": ["1"]},
        "clickup": {"token": "t", "lists": ["1"]},
        "freshdesk": {"domain": "acme", "api_key": "k"},
        "testrail": {"base_url": "https://t.x", "user": "u", "token": "t"},
        "youtrack": {"base_url": "https://y.x", "token": "t"},
        "productboard": {"token": "t"},
        "airtable": {"token": "t", "base": "app1", "tables": ["T"]},
        "xenforo": {"base_url": "https://f.x", "api_key": "k"},
        "zulip": {"base_url": "https://z.x", "email": "e", "api_key": "k", "streams": ["s"]},
        "discord": {"token": "t", "channels": ["1"]},
        "fireflies": {"token": "t"},
        "gong": {"access_key": "a", "access_secret": "s"},
        "hubspot": {"token": "t"},
        "salesforce": {"instance_url": "https://s.x", "token": "t"},
        "bitbucket": {"repo": "w/r"},
        "braintrust": {"token": "t"},
        "web": {"url": "https://s.x/docs/"},
        "dropbox": {"token": "t"},
        "box": {"token": "t"},
        "egnyte": {"domain": "acme", "token": "t"},
        "onedrive": {"user": "u@x.io", "token": "t"},
        "google-storage": {"bucket": "b", "access_key": "a", "secret_key": "s"},
        "r2": {"account_id": "acc", "bucket": "b", "access_key": "a", "secret_key": "s"},
        "oracle-storage": {
            "namespace": "ns",
            "region": "eu-frankfurt-1",
            "bucket": "b",
            "access_key": "a",
            "secret_key": "s",
        },
        "teams": {"team": "t1", "token": "t"},
        "outlook": {"user": "u@x.io", "token": "t"},
        "gmail": {"token": "t"},
        "email": {"host": "imap.x", "user": "u", "password": "p"},
        "zoom": {"account_id": "a", "client_id": "c", "client_secret": "s"},
    }
    new = set(plugins.CONNECTORS) - {
        "github",
        "github-issues",
        "confluence",
        "gitlab",
        "jira",
        "notion",
        "slack",
        "sitemap",
        "json",
        "sharepoint",
        "google-drive",
        "s3",
        "zendesk",
    }
    assert new == set(minimal)
    for name, settings in minimal.items():
        assert load(name, **settings).name in (name, "mediawiki"), name
        with pytest.raises(plugins.MissingSettings if plugins.required("connector", name) else Exception):
            load(name)


def test_a_tool_that_needs_credentials_refuses_to_start_without_them():
    for name, settings in (
        ("asana", {"token": "t"}),
        ("clickup", {"token": "t", "lists": []}),
        ("wikipedia", {}),
        ("discord", {"token": "t", "channels": []}),
        ("hubspot", {"token": "t", "objects": ["nope"]}),
        ("salesforce", {"instance_url": "https://s.x"}),
        ("gmail", {}),
        ("onedrive", {"token": "t"}),
        ("bitbucket", {"repo": "no-slash"}),
        ("teams", {"team": "t1"}),
        ("airtable", {"token": "t", "base": "a", "tables": []}),
    ):
        with pytest.raises((ValueError, plugins.MissingSettings)):
            load(name, **settings)


def test_bookstack_pages_become_html(serve):
    serve(
        ("GET", "api/pages?count=100&offset=0", {"data": [{"id": 1}]}),
        (
            "GET",
            "api/pages/1",
            {
                "id": 1,
                "name": "Runbook",
                "html": "<p>hi</p>",
                "book_slug": "ops",
                "slug": "runbook",
                "updated_at": "2026-01-01",
            },
        ),
    )
    found = docs(load("bookstack", base_url="https://w.x", token_id="i", token_secret="s"))
    assert found["bookstack-1"].title == "Runbook" and b"<p>hi</p>" in found["bookstack-1"].content
    assert found["bookstack-1"].metadata["source_url"].endswith("/books/ops/page/runbook")


def test_outline_documents_become_markdown(serve):
    serve(("POST", "api/documents.list", {"data": [{"id": "d1", "title": "T", "text": "body", "url": "/doc/t-d1"}]}))
    found = docs(load("outline", token="t"))
    assert found["outline-d1"].content == b"# T\n\nbody" and found["outline-d1"].content_type == "text/markdown"


def test_mediawiki_and_wikipedia_read_wikitext(serve):
    page = {
        "query": {
            "pages": {
                "1": {
                    "pageid": 1,
                    "title": "Main",
                    "revisions": [{"timestamp": "t", "revid": 5, "slots": {"main": {"*": "Hello"}}}],
                }
            }
        }
    }
    serve(
        ("GET", "titles=Main", page),
        (
            "GET",
            "titles=Cat",
            {"query": {"pages": {"7": {**page["query"]["pages"]["1"], "pageid": 7, "title": "Cat"}}}},
        ),
    )
    assert "mediawiki-1" in docs(load("mediawiki", base_url="https://wiki.x/w", pages=["Main"]))
    cat = docs(load("wikipedia", pages=["Cat"]))
    assert (
        "wikipedia-7" in cat
        and cat["wikipedia-7"].metadata["source_url"] == "https://en.wikipedia.org/index.php?curid=7"
    )


def test_discourse_topics_include_every_post(serve):
    serve(
        ("GET", "latest.json?page=0", {"topic_list": {"topics": [{"id": 9, "title": "Q", "slug": "q"}]}}),
        ("GET", "latest.json?page=1", {"topic_list": {"topics": []}}),
        (
            "GET",
            "posts.json?post_ids[]=2",
            {"post_stream": {"posts": [{"id": 2, "username": "b", "cooked": "<p>y</p>"}]}},
        ),
        (
            "GET",
            "/t/9.json",
            {"id": 9, "post_stream": {"posts": [{"id": 1, "username": "a", "cooked": "<p>x</p>"}], "stream": [1, 2]}},
        ),
    )
    body = docs(load("discourse", base_url="https://f.x", api_key="k"))["discourse-9"].content
    assert b"<p>x</p>" in body and b"<p>y</p>" in body


def test_canvas_course_pages(serve):
    serve(
        (
            "GET",
            "courses/5/pages/intro",
            {"page_id": 3, "title": "Intro", "body": "<p>b</p>", "published": True, "updated_at": "t", "html_url": "u"},
        ),
        ("GET", "courses/5/pages?per_page=100&page=1", [{"url": "intro"}]),
        ("GET", "api/v1/courses?per_page=100&page=1", [{"id": 5}]),
    )
    assert list(docs(load("canvas", base_url="https://c.x", token="t"))) == ["canvas-5-3"]


def test_guru_cards(serve):
    serve(
        ("GET", "cards/c1/extended", {"preferredPhrase": "Card", "content": "<p>c</p>", "lastModified": "t"}),
        ("GET", "search/query", [{"id": "c1"}]),
    )
    assert docs(load("guru", user="u", token="t"))["guru-c1"].title == "Card"


def test_linear_issues_page_through_graphql(serve):
    node = {
        "id": "1",
        "identifier": "ENG-1",
        "title": "Bug",
        "description": "d",
        "url": "u",
        "updatedAt": "t",
        "state": {"name": "Todo"},
    }
    calls = serve(
        (
            "POST",
            "api.linear.app",
            {"data": {"issues": {"nodes": [node], "pageInfo": {"hasNextPage": False, "endCursor": None}}}},
        )
    )
    found = docs(load("linear", token="t"))
    assert b"State: Todo" in found["linear-ENG-1"].content and calls[0]["headers"] == {"Authorization": "t"}


def test_asana_and_clickup_tasks(serve):
    serve(
        (
            "GET",
            "api/1.0/tasks?project=p1",
            {
                "data": [
                    {
                        "gid": "9",
                        "name": "Do",
                        "notes": "n",
                        "modified_at": "t",
                        "permalink_url": "u",
                        "completed": False,
                    }
                ]
            },
        ),
        (
            "GET",
            "list/L/task",
            {
                "tasks": [
                    {
                        "id": "a1",
                        "name": "T",
                        "description": "d",
                        "status": {"status": "open"},
                        "url": "u",
                        "date_updated": "1",
                    }
                ],
                "last_page": True,
            },
        ),
    )
    assert "asana-9" in docs(load("asana", token="t", projects=["p1"]))
    assert b"Status: open" in docs(load("clickup", token="t", lists=["L"]))["clickup-a1"].content


def test_freshdesk_publishes_only_published_articles(serve):
    serve(
        ("GET", "solutions/categories/1/folders", [{"id": 2}]),
        ("GET", "solutions/categories", [{"id": 1}]),
        (
            "GET",
            "solutions/folders/2/articles",
            [
                {"id": 3, "title": "A", "description": "<p>x</p>", "status": 2, "updated_at": "t"},
                {"id": 4, "title": "Draft", "status": 1},
            ],
        ),
    )
    assert list(docs(load("freshdesk", domain="acme", api_key="k"))) == ["freshdesk-article-3"]


def test_testrail_youtrack_productboard_airtable(serve):
    serve(
        ("GET", "get_suites%2F1", [{"id": 9}]),
        (
            "GET",
            "get_cases%2F1",
            {"cases": [{"id": 7, "title": "Login", "custom_preconds": "p", "custom_steps": "s", "updated_on": 1}]},
        ),
        ("GET", "api/issues", [{"idReadable": "P-1", "summary": "S", "description": "d", "updated": 1}]),
        (
            "GET",
            "api.productboard.com/features",
            {
                "data": [{"id": "f1", "name": "F", "description": "d", "links": {"html": "u"}, "updatedAt": "t"}],
                "links": {},
            },
        ),
        (
            "GET",
            "v0/appX/Tasks",
            {"records": [{"id": "rec1", "fields": {"Name": "Plan", "Notes": "n"}, "createdTime": "t"}]},
        ),
    )
    assert "testrail-C7" in docs(load("testrail", base_url="https://t.x", user="u", token="t", projects=["1"]))
    assert "youtrack-P-1" in docs(load("youtrack", base_url="https://y.x", token="t"))
    assert "productboard-f1" in docs(load("productboard", token="t"))
    airtable = docs(load("airtable", token="t", base="appX", tables=["Tasks"]))
    assert b"- Notes: n" in airtable["airtable-rec1"].content and airtable["airtable-rec1"].title == "Plan"


def test_forums_and_chat_group_messages(serve):
    serve(
        ("GET", "api/threads/4/posts", {"posts": [{"username": "a", "message": "hi"}], "pagination": {"last_page": 1}}),
        (
            "GET",
            "api/threads?page=1",
            {
                "threads": [{"thread_id": 4, "title": "T", "view_url": "u", "last_post_date": 1}],
                "pagination": {"last_page": 1},
            },
        ),
        (
            "GET",
            "api/v1/messages",
            {
                "messages": [{"id": 1, "subject": "deploy", "sender_full_name": "A", "content": "hi", "timestamp": 1}],
                "found_newest": True,
            },
        ),
        (
            "GET",
            "channels/c1/messages",
            [{"id": "2", "timestamp": "2026-01-02T10:00:00Z", "author": {"username": "a"}, "content": "hello"}],
        ),
        ("GET", "channels/c1", {"name": "general"}),
    )
    assert "xenforo-4" in docs(load("xenforo", base_url="https://f.x", api_key="k"))
    assert "zulip-eng-deploy" in docs(load("zulip", base_url="https://z.x", email="e", api_key="k", streams=["eng"]))
    discord = docs(load("discord", token="t", channels=["c1"]))
    assert list(discord) == ["discord-c1-2026-01-02"] and b"#general" in discord["discord-c1-2026-01-02"].content


def test_meeting_tools_read_transcripts(serve):
    serve(
        (
            "POST",
            "api.fireflies.ai",
            {
                "data": {
                    "transcripts": [
                        {
                            "id": "t1",
                            "title": "Sync",
                            "date": 1,
                            "transcript_url": "u",
                            "sentences": [{"speaker_name": "A", "text": "hi"}],
                        }
                    ]
                }
            },
        ),
        (
            "POST",
            "v2/calls/transcript",
            {"callTranscripts": [{"callId": "1", "transcript": [{"sentences": [{"text": "hi"}]}]}]},
        ),
        ("GET", "v2/calls", {"calls": [{"id": "1", "title": "Call", "url": "u", "started": "t"}], "records": {}}),
    )
    assert b"**A**: hi" in docs(load("fireflies", token="t"))["fireflies-t1"].content
    assert docs(load("gong", access_key="a", access_secret="s"))["gong-1"].title == "Call"


def test_zoom_asks_for_a_token_then_reads_only_transcripts(serve):
    calls = serve(
        (
            "POST",
            "oauth/token?grant_type=account_credentials&account_id=acc",
            {"access_token": "tok", "expires_in": 3600},
        ),
        ("GET", "rec/download/x", b"WEBVTT\n\nhello"),
        (
            "GET",
            "users/me/recordings",
            {
                "meetings": [
                    {
                        "uuid": "u1",
                        "topic": "Weekly",
                        "start_time": "t",
                        "share_url": "s",
                        "recording_files": [
                            {"id": "f1", "file_type": "TRANSCRIPT", "download_url": "https://zoom.us/rec/download/x"},
                            {"id": "f2", "file_type": "MP4", "download_url": "https://zoom.us/y"},
                        ],
                    }
                ]
            },
        ),
    )
    found = docs(load("zoom", account_id="acc", client_id="c", client_secret="s"))
    assert list(found) == ["zoom-u1-f1"] and b"hello" in found["zoom-u1-f1"].content
    assert calls[1]["headers"]["Authorization"] == "Bearer tok"


def test_hubspot_and_salesforce_records(serve):
    serve(
        (
            "GET",
            "crm/v3/objects/tickets",
            {"results": [{"id": "5", "properties": {"subject": "Help", "content": "c"}, "updatedAt": "t"}]},
        ),
        (
            "GET",
            "query?q=SELECT",
            {
                "records": [{"Id": "500", "Subject": "Broken", "Description": "d", "LastModifiedDate": "t"}],
                "done": True,
            },
        ),
    )
    assert "hubspot-tickets-5" in docs(load("hubspot", token="t", objects=["tickets"]))
    case = docs(
        load(
            "salesforce",
            instance_url="https://sf.x",
            token="t",
            objects={"Case": ["Id", "Subject", "Description", "LastModifiedDate"]},
        )
    )
    assert case["salesforce-Case-500"].title == "Broken"


def test_bitbucket_reads_files_and_braintrust_reads_datasets(serve):
    serve(
        ("GET", "src/main/docs/a.md", b"# A"),
        (
            "GET",
            "src/main/?pagelen=100",
            {
                "values": [
                    {"type": "commit_file", "path": "docs/a.md", "commit": {"hash": "h1"}},
                    {"type": "commit_file", "path": "logo.png", "commit": {"hash": "h2"}},
                ]
            },
        ),
        ("GET", "v1/dataset?", {"objects": [{"id": "d1", "name": "set"}]}),
        (
            "POST",
            "v1/dataset/d1/fetch",
            {
                "events": [{"id": "e1", "input": {"q": "x"}, "expected": "y", "metadata": {}, "created": "t"}],
                "cursor": None,
            },
        ),
    )
    assert list(docs(load("bitbucket", repo="ws/repo", token="t"))) == ["bitbucket/ws/repo/docs/a"]
    assert b'"q": "x"' in docs(load("braintrust", token="t"))["braintrust-d1-e1"].content


def test_the_web_connector_stays_on_its_site_and_path(serve):
    calls = serve(
        ("GET", "/docs/a.html", b"<h1>A</h1>"),
        (
            "GET",
            "/docs/index.html",
            b'<a href="/docs/a.html">A</a><a href="https://other.example/x">o</a><a href="/blog/b.html">b</a>',
        ),
    )
    found = docs(load("web", url="https://site.example/docs/index.html"))
    assert sorted(d.metadata["source_url"] for d in found.values()) == [
        "https://site.example/docs/a.html",
        "https://site.example/docs/index.html",
    ]
    assert not [c for c in calls if "other.example" in c["url"] or "blog" in c["url"]]


def test_storage_connectors_read_only_files_the_gateway_can_index(serve):
    assert readable("a.md") and readable("b.PDF") and not readable("c.exe")
    calls = serve(
        (
            "POST",
            "files/list_folder",
            {
                "entries": [
                    {
                        ".tag": "file",
                        "name": "a.md",
                        "path_lower": "/a.md",
                        "path_display": "/a.md",
                        "id": "id:1",
                        "server_modified": "t",
                        "rev": "r",
                    },
                    {".tag": "file", "name": "b.exe", "path_lower": "/b.exe", "id": "id:2"},
                    {".tag": "folder", "name": "f"},
                ],
                "has_more": False,
            },
        ),
        ("POST", "files/download", b"# hi"),
        ("GET", "folders/8/items", {"entries": [], "total_count": 0}),
        (
            "GET",
            "folders/0/items",
            {
                "entries": [
                    {"type": "file", "id": "7", "name": "a.txt", "modified_at": "t", "sha1": "s"},
                    {"type": "folder", "id": "8", "name": "d"},
                ],
                "total_count": 2,
            },
        ),
        ("GET", "files/7/content", b"text"),
        ("GET", "fs-content/Shared/a.md", b"# a"),
        ("GET", "fs/Shared/sub", {"files": [], "folders": []}),
        (
            "GET",
            "fs/Shared",
            {
                "files": [
                    {"name": "a.md", "path": "/Shared/a.md", "entry_id": "e1", "last_modified": 1, "checksum": "c"}
                ],
                "folders": [{"path": "/Shared/sub"}],
            },
        ),
    )
    assert list(docs(load("dropbox", token="t"))) == ["dropbox-id:1"]
    assert json.loads(next(c for c in calls if "files/download" in c["url"])["headers"]["Dropbox-API-Arg"]) == {
        "path": "/a.md"
    }
    assert list(docs(load("box", token="t"))) == ["box-7"]
    assert list(docs(load("egnyte", domain="acme", token="t"))) == ["egnyte-e1"]


def test_s3_compatible_stores_point_at_their_own_endpoints():
    gcs = load("google-storage", bucket="b", access_key="a", secret_key="s")
    r2 = load("r2", account_id="acc", bucket="b", access_key="a", secret_key="s")
    oracle = load("oracle-storage", namespace="ns", region="eu-frankfurt-1", bucket="b", access_key="a", secret_key="s")
    assert gcs.base == "https://storage.googleapis.com/b" and gcs.name == "google-storage"
    assert r2.base == "https://acc.r2.cloudflarestorage.com/b" and r2.region == "auto"
    assert (
        oracle.base == "https://ns.compat.objectstorage.eu-frankfurt-1.oraclecloud.com/b"
        and oracle.region == "eu-frankfurt-1"
    )


def test_onedrive_is_sharepoint_for_one_drive():
    from contextgw.connectors.sharepoint import SharePointConnector

    drive = load("onedrive", token="t", user="me@x.io")
    assert isinstance(drive, SharePointConnector) and drive.name == "onedrive"
    with pytest.raises(ValueError, match="exactly one of user or drive"):
        load("onedrive", token="t", user="a", drive="b")


def test_teams_and_outlook_read_through_graph(serve):
    serve(
        (
            "GET",
            "channels/ch1/messages",
            {
                "value": [
                    {
                        "id": "m1",
                        "createdDateTime": "2026-01-02T10:00:00Z",
                        "body": {"content": "hello"},
                        "from": {"user": {"displayName": "A"}},
                        "webUrl": "u",
                    }
                ]
            },
        ),
        ("GET", "teams/team1/channels", {"value": [{"id": "ch1", "displayName": "General"}]}),
        (
            "GET",
            "mailFolders/inbox/messages",
            {
                "value": [
                    {
                        "id": "m1",
                        "subject": "Hi",
                        "receivedDateTime": "t",
                        "webLink": "u",
                        "body": {"contentType": "html", "content": "<p>x</p>"},
                        "from": {"emailAddress": {"address": "a@x"}},
                    }
                ]
            },
        ),
    )
    teams = docs(load("teams", team="team1", token="t"))
    assert list(teams) == ["teams-ch1-2026-01-02"] and b"<b>A</b>: hello" in teams["teams-ch1-2026-01-02"].content
    assert b"From a@x" in docs(load("outlook", user="me@x.io", token="t"))["outlook-m1"].content


def test_gmail_prefers_the_html_part(serve):
    def encode(text):
        return base64.urlsafe_b64encode(text.encode()).decode()

    message = {
        "internalDate": "1",
        "payload": {
            "mimeType": "multipart/alternative",
            "headers": [{"name": "Subject", "value": "Hello"}, {"name": "From", "value": "a@x"}],
            "parts": [
                {"mimeType": "text/plain", "body": {"data": encode("plain")}},
                {"mimeType": "text/html", "body": {"data": encode("<p>html</p>")}},
            ],
        },
    }
    serve(("GET", "messages/g1", message), ("GET", "messages?", {"messages": [{"id": "g1"}]}))
    found = docs(load("gmail", token="t"))["gmail-g1"]
    assert found.content_type == "text/html" and b"<p>html</p>" in found.content and found.title == "Hello"


def test_imap_mail_is_read_newest_first(monkeypatch):
    def raw(subject):
        message = email.message.EmailMessage()
        message["Subject"], message["From"], message["Date"] = subject, "a@x", "Mon, 1 Jan 2026 10:00:00 +0000"
        message.set_content(f"body of {subject}")
        return message.as_bytes()

    class Imap:
        def __init__(self, *_):
            self.mail = {b"1": raw("first"), b"2": raw("second")}

        def login(self, *_):
            return "OK", []

        def select(self, *_, **__):
            return "OK", []

        def uid(self, command, *args):
            if command == "search":
                return "OK", [b"1 2"]
            return "OK", [(b"x", self.mail[args[0]])]

        def logout(self):
            return "BYE", []

    monkeypatch.setattr("imaplib.IMAP4_SSL", Imap)
    found = list(load("email", host="imap.x", user="u", password="p").list_changes())
    assert [d.title for d in found] == ["second", "first"] and b"body of second" in found[0].content


def test_the_add_connector_form_covers_every_built_in_connector_and_checks_what_it_is_given():
    from pydantic import TypeAdapter, ValidationError

    from contextgw.extensions.connector_forms import FORMS
    from contextgw.extensions.console_spaces import AnySource, describe_source

    core = {"files", "upload", "github", "confluence", "gitlab", "jira", "notion", "slack", "sitemap", "json"}
    assert set(FORMS) == set(plugins.CONNECTORS) - core
    adapter = TypeAdapter(AnySource)
    assert adapter.validate_python({"type": "linear", "token": "env:LINEAR"}).type == "linear"
    bad_sources = (
        {"type": "linear"}, {"type": "linear", "token": "raw-secret"}, {"type": "linear", "token": "env:X", "x": 1},
        {"type": "discord", "token": "env:X", "channels": "1"},
    )
    for bad in bad_sources:
        with pytest.raises(ValidationError):
            adapter.validate_python(bad)
    assert describe_source({"type": "bookstack", "base_url": "https://w.x", "token_id": "env:A"})["target"] == "https://w.x"
    for name, form in FORMS.items():  # every form names settings the connector's own signature takes
        module, cls = plugins.CONNECTORS[name]
        signature = inspect.signature(getattr(importlib.import_module(f"contextgw.connectors.{module}"), cls))
        if any(p.kind is inspect.Parameter.VAR_KEYWORD for p in signature.parameters.values()):
            continue  # it passes the rest on to the class it builds on
        unknown = {f["key"] for f in form["fields"]} - set(signature.parameters)
        assert not unknown, f"{name}: {unknown}"


def test_gmail_encodes_the_search_it_sends(serve):
    calls = serve(("GET", "messages?", {"messages": []}))
    assert docs(load("gmail", token="t", query="label:docs a&b+c")) == {}
    assert "q=label%3Adocs+a%26b%2Bc" in calls[0]["url"]


def test_salesforce_reads_only_published_knowledge_articles(serve):
    calls = serve(("GET", "query?q=", {"records": [], "done": True}))
    docs(load("salesforce", instance_url="https://sf.x", token="t"))
    asked = [urllib.parse.unquote(c["url"]) for c in calls]
    assert any("FROM Knowledge__kav WHERE PublishStatus = 'Online'" in q for q in asked)
    assert not any("FROM Case WHERE" in q for q in asked)  # cases have no publish status


def test_testrail_reads_every_suite_of_a_project(serve):
    calls = serve(("GET", "get_suites%2F1", {"suites": [{"id": 9}, {"id": 10}]}),
                  ("GET", "suite_id=9", {"cases": [{"id": 1, "title": "A"}]}),
                  ("GET", "suite_id=10", {"cases": [{"id": 2, "title": "B"}]}))
    found = docs(load("testrail", base_url="https://t.x", user="u", token="t", projects=["1"]))
    assert sorted(found) == ["testrail-C1", "testrail-C2"] and len(calls) == 3
