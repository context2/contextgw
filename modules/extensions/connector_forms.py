# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""The settings each built-in connector takes in the console's Add connector form, and how a source is checked."""

import re

ENV = re.compile(r"^env:[A-Za-z_][A-Za-z0-9_]*$")


def text(key: str, label: str, placeholder: str = "", optional: bool = False) -> dict:
    return {"key": key, "label": label, "kind": "text", "placeholder": placeholder, "optional": optional}


def secret(key: str, label: str, placeholder: str = "", optional: bool = False) -> dict:
    return {
        "key": key,
        "label": label,
        "kind": "secret",
        "placeholder": placeholder or "env:NAME",
        "optional": optional,
    }


def items(key: str, label: str, placeholder: str = "", optional: bool = False) -> dict:
    return {
        "key": key,
        "label": label + ", comma separated",
        "kind": "list",
        "placeholder": placeholder,
        "optional": optional,
    }


def number(key: str, label: str, placeholder: str = "", optional: bool = True) -> dict:
    return {"key": key, "label": label, "kind": "number", "placeholder": placeholder, "optional": optional}


def flag(key: str, label: str) -> dict:
    return {"key": key, "label": label, "kind": "flag", "placeholder": "", "optional": True}


MS = [
    text("tenant", "Tenant ID", "", True),
    secret("client_id", "Client ID", "", True),
    secret("client_secret", "Client secret", "", True),
    secret("token", "Or an access token", "", True),
]

FORMS: dict[str, dict] = {
    "bookstack": {
        "label": "BookStack",
        "description": "Pages of a BookStack wiki.",
        "fields": [
            text("base_url", "BookStack URL", "https://wiki.example.com"),
            secret("token_id", "Token ID"),
            secret("token_secret", "Token secret"),
        ],
    },
    "outline": {
        "label": "Outline",
        "description": "Documents of an Outline workspace.",
        "fields": [secret("token", "API token"), text("base_url", "Outline URL", "https://app.getoutline.com", True)],
    },
    "mediawiki": {
        "label": "MediaWiki",
        "description": "Pages of a MediaWiki site, all or by category.",
        "fields": [
            text("base_url", "Wiki URL", "https://wiki.example.com/w"),
            items("categories", "Categories", "Docs", True),
            items("pages", "Pages", "Main Page", True),
        ],
    },
    "wikipedia": {
        "label": "Wikipedia",
        "description": "Articles, named or by category.",
        "fields": [
            text("language", "Language", "en", True),
            items("categories", "Categories", "Cats", True),
            items("pages", "Pages", "Cat", True),
        ],
    },
    "discourse": {
        "label": "Discourse",
        "description": "Topics and posts of a forum.",
        "fields": [
            text("base_url", "Forum URL", "https://forum.example.com"),
            secret("api_key", "API key"),
            text("api_username", "API username", "system", True),
        ],
    },
    "canvas": {
        "label": "Canvas",
        "description": "Wiki pages of Canvas courses.",
        "fields": [
            text("base_url", "Canvas URL", "https://school.instructure.com"),
            secret("token", "Access token"),
            items("courses", "Course IDs", "101, 102", True),
        ],
    },
    "guru": {
        "label": "Guru",
        "description": "Cards of a Guru team.",
        "fields": [text("user", "User", "docs-bot@acme.com"), secret("token", "User token")],
    },
    "linear": {
        "label": "Linear",
        "description": "Issues of a workspace or team.",
        "fields": [secret("token", "API key"), text("team", "Team ID", "", True)],
    },
    "asana": {
        "label": "Asana",
        "description": "Tasks of projects.",
        "fields": [
            secret("token", "Access token"),
            items("projects", "Project IDs", "1201, 1202", True),
            text("workspace", "Or a workspace ID", "", True),
        ],
    },
    "clickup": {
        "label": "ClickUp",
        "description": "Tasks of lists.",
        "fields": [secret("token", "API token"), items("lists", "List IDs", "901, 902")],
    },
    "freshdesk": {
        "label": "Freshdesk",
        "description": "Knowledge base articles and tickets.",
        "fields": [text("domain", "Domain", "acme"), secret("api_key", "API key"), flag("tickets", "Include tickets")],
    },
    "testrail": {
        "label": "TestRail",
        "description": "Test cases of projects.",
        "fields": [
            text("base_url", "TestRail URL", "https://acme.testrail.io"),
            text("user", "User"),
            secret("token", "API key"),
            items("projects", "Project IDs", "1, 2", True),
        ],
    },
    "youtrack": {
        "label": "YouTrack",
        "description": "Issues of a YouTrack instance.",
        "fields": [
            text("base_url", "YouTrack URL", "https://acme.youtrack.cloud"),
            secret("token", "Permanent token"),
            text("query", "Query", "project: OPS", True),
        ],
    },
    "productboard": {
        "label": "Productboard",
        "description": "Features of a workspace.",
        "fields": [secret("token", "Access token")],
    },
    "airtable": {
        "label": "Airtable",
        "description": "Records of tables.",
        "fields": [
            secret("token", "Access token"),
            text("base", "Base ID", "appXXXXXXXX"),
            items("tables", "Tables", "Tasks"),
            text("title_field", "Title field", "Name", True),
        ],
    },
    "xenforo": {
        "label": "XenForo",
        "description": "Threads and posts of a forum.",
        "fields": [
            text("base_url", "Forum URL", "https://forum.example.com"),
            secret("api_key", "API key"),
            number("api_user", "API user ID"),
        ],
    },
    "zulip": {
        "label": "Zulip",
        "description": "Stream messages, one document per topic.",
        "fields": [
            text("base_url", "Zulip URL", "https://acme.zulipchat.com"),
            text("email", "Bot email"),
            secret("api_key", "API key"),
            items("streams", "Streams", "engineering"),
        ],
    },
    "discord": {
        "label": "Discord",
        "description": "Channel messages, one document per day.",
        "fields": [
            secret("token", "Bot token"),
            items("channels", "Channel IDs", "1100000000000000000"),
            number("max_messages", "Messages per channel", "2000"),
        ],
    },
    "teams": {
        "label": "Microsoft Teams",
        "description": "Channel messages, one document per day.",
        "fields": [text("team", "Team ID"), items("channels", "Channels", "General", True), *MS],
    },
    "outlook": {
        "label": "Outlook",
        "description": "Messages of a mailbox folder.",
        "fields": [
            text("user", "Mailbox", "docs@acme.com"),
            text("folder", "Folder", "inbox", True),
            text("since", "Since", "2026-01-01T00:00:00Z", True),
            number("max_messages", "Most messages", "2000"),
            *MS,
        ],
    },
    "gmail": {
        "label": "Gmail",
        "description": "Messages of a mailbox.",
        "fields": [
            text("user", "Mailbox", "docs@acme.com", True),
            text("query", "Gmail search", "label:docs", True),
            secret("credentials", "Service account JSON", "", True),
            secret("token", "Or an access token", "", True),
            number("max_messages", "Most messages", "2000"),
        ],
    },
    "email": {
        "label": "Email (IMAP)",
        "description": "Messages of any IMAP folder.",
        "fields": [
            text("host", "IMAP host", "imap.example.com"),
            text("user", "User"),
            secret("password", "Password"),
            text("folder", "Folder", "INBOX", True),
            number("port", "Port", "993"),
            number("max_messages", "Most messages", "500"),
        ],
    },
    "zoom": {
        "label": "Zoom",
        "description": "Transcripts of cloud recordings.",
        "fields": [
            secret("account_id", "Account ID"),
            secret("client_id", "Client ID"),
            secret("client_secret", "Client secret"),
            text("user", "User", "me", True),
            text("from_date", "From date", "2026-01-01", True),
        ],
    },
    "fireflies": {"label": "Fireflies", "description": "Meeting transcripts.", "fields": [secret("token", "API key")]},
    "gong": {
        "label": "Gong",
        "description": "Call transcripts.",
        "fields": [
            secret("access_key", "Access key"),
            secret("access_secret", "Access key secret"),
            text("from_date", "From", "2026-01-01T00:00:00Z", True),
        ],
    },
    "hubspot": {
        "label": "HubSpot",
        "description": "Tickets, notes, companies, deals or contacts.",
        "fields": [secret("token", "Private app token"), items("objects", "Objects", "tickets, notes", True)],
    },
    "salesforce": {
        "label": "Salesforce",
        "description": "Cases and Knowledge articles.",
        "fields": [
            text("instance_url", "Instance URL", "https://acme.my.salesforce.com"),
            secret("token", "Access token", "", True),
            secret("client_id", "Client ID", "", True),
            secret("client_secret", "Client secret", "", True),
        ],
    },
    "bitbucket": {
        "label": "Bitbucket",
        "description": "Files of a Bitbucket Cloud repository.",
        "fields": [
            text("repo", "Repository", "acme/docs"),
            secret("token", "Access token or app password", "", True),
            text("user", "User, for an app password", "", True),
            text("path", "Folder", "docs", True),
            text("ref", "Branch", "main", True),
        ],
    },
    "braintrust": {
        "label": "Braintrust",
        "description": "Records of datasets.",
        "fields": [
            secret("token", "API key"),
            text("project", "Project", "", True),
            items("datasets", "Datasets", "", True),
        ],
    },
    "web": {
        "label": "Web crawl",
        "description": "Pages reached by following links from a start page.",
        "fields": [
            text("url", "Start page", "https://example.com/docs/"),
            number("max_pages", "Most pages", "200"),
            text("include", "Only URLs containing", "", True),
        ],
    },
    "dropbox": {
        "label": "Dropbox",
        "description": "Files in a folder.",
        "fields": [secret("token", "Access token"), text("path", "Folder", "/Team docs", True)],
    },
    "box": {
        "label": "Box",
        "description": "Files in a folder.",
        "fields": [secret("token", "Access token"), text("folder", "Folder ID", "0", True)],
    },
    "egnyte": {
        "label": "Egnyte",
        "description": "Files in a folder.",
        "fields": [
            text("domain", "Domain", "acme"),
            secret("token", "Access token"),
            text("path", "Folder", "/Shared", True),
        ],
    },
    "onedrive": {
        "label": "OneDrive",
        "description": "Files in a OneDrive, with their permissions.",
        "fields": [text("user", "User", "docs@acme.com", True), text("drive", "Or a drive ID", "", True), *MS],
    },
    "sharepoint": {
        "label": "SharePoint",
        "description": "Files in a document library, with their permissions.",
        "fields": [
            text("site", "Site", "contoso.sharepoint.com:/sites/docs", True),
            text("drive", "Or a drive ID", "", True),
            text("user", "Or a user's OneDrive", "", True),
            text("path", "Folder", "Shared Documents", True),
            *MS,
        ],
    },
    "google-drive": {
        "label": "Google Drive",
        "description": "Files in a folder or shared drive, with their permissions.",
        "fields": [
            text("folder", "Folder ID", "", True),
            text("drive", "Or a shared drive ID", "", True),
            secret("credentials", "Service account JSON", "", True),
            text("subject", "Impersonate", "", True),
            secret("token", "Or an access token", "", True),
        ],
    },
    "google-storage": {
        "label": "Google Cloud Storage",
        "description": "Objects in a bucket, with an HMAC key.",
        "fields": [
            text("bucket", "Bucket"),
            secret("access_key", "HMAC access key"),
            secret("secret_key", "HMAC secret"),
            text("prefix", "Prefix", "docs/", True),
        ],
    },
    "r2": {
        "label": "Cloudflare R2",
        "description": "Objects in a bucket.",
        "fields": [
            text("account_id", "Account ID"),
            text("bucket", "Bucket"),
            secret("access_key", "Access key"),
            secret("secret_key", "Secret key"),
            text("prefix", "Prefix", "docs/", True),
        ],
    },
    "oracle-storage": {
        "label": "Oracle Cloud Storage",
        "description": "Objects in a bucket.",
        "fields": [
            text("namespace", "Namespace"),
            text("region", "Region", "eu-frankfurt-1"),
            text("bucket", "Bucket"),
            secret("access_key", "Access key"),
            secret("secret_key", "Secret key"),
            text("prefix", "Prefix", "docs/", True),
        ],
    },
    "s3": {
        "label": "Amazon S3",
        "description": "Objects in S3 or compatible storage.",
        "fields": [
            text("bucket", "Bucket"),
            secret("access_key", "Access key"),
            secret("secret_key", "Secret key"),
            text("prefix", "Prefix", "docs/", True),
            text("region", "Region", "us-east-1", True),
            text("endpoint", "Endpoint", "https://minio.example.com", True),
        ],
    },
    "zendesk": {
        "label": "Zendesk",
        "description": "Help Center articles.",
        "fields": [
            text("base_url", "Zendesk URL", "https://acme.zendesk.com"),
            text("email", "User"),
            secret("token", "API token"),
            text("locale", "Locale", "en-us", True),
        ],
    },
    "github-issues": {
        "label": "GitHub issues",
        "description": "Issues, pull requests and discussions.",
        "fields": [
            text("repo", "Repository", "acme/platform"),
            secret("token", "Token", "", True),
            number("days", "Days back", "365"),
        ],
    },
}


CATEGORIES = {
    "Docs and wikis": ["bookstack", "outline", "mediawiki", "wikipedia", "canvas", "guru"],
    "Tickets and tasks": ["linear", "asana", "clickup", "freshdesk", "testrail", "youtrack", "productboard", "airtable",
                          "zendesk", "github-issues"],
    "Chat, forums and mail": ["discourse", "xenforo", "zulip", "discord", "teams", "outlook", "gmail", "email"],
    "Meetings and sales": ["zoom", "fireflies", "gong", "hubspot", "salesforce", "braintrust"],
    "Code": ["bitbucket"],
    "Files and storage": ["dropbox", "box", "egnyte", "onedrive", "sharepoint", "google-drive", "google-storage", "r2",
                          "oracle-storage", "s3"],
    "Web and APIs": ["web"],
}
for category, names in CATEGORIES.items():
    for name in names:
        FORMS[name]["category"] = category
assert all("category" in form for form in FORMS.values())


def problems(source: dict) -> list[str]:
    """What is wrong with a source's settings: unknown or missing ones, or a secret that is not env:NAME."""
    form = FORMS.get(source.get("type"))
    if form is None:
        return [f"unknown connector '{source.get('type')}'"]
    fields = {f["key"]: f for f in form["fields"]}
    found = [f"{key} is not a setting of {source['type']}" for key in source if key != "type" and key not in fields]
    for key, field in fields.items():
        value = source.get(key)
        empty = value is None or value == "" or value == []
        if empty and not field["optional"]:
            found.append(f"{key} is required")
        elif empty:
            continue
        elif field["kind"] == "secret" and not (isinstance(value, str) and ENV.match(value)):
            found.append(f"{key} must be an environment variable as env:NAME")
        elif field["kind"] == "list" and not (isinstance(value, list) and all(isinstance(v, str) for v in value)):
            found.append(f"{key} must be a list of text")
        elif field["kind"] == "number" and (isinstance(value, bool) or not isinstance(value, int)):
            found.append(f"{key} must be a number")
        elif field["kind"] == "flag" and not isinstance(value, bool):
            found.append(f"{key} must be true or false")
        elif field["kind"] == "text" and not isinstance(value, str):
            found.append(f"{key} must be text")
    return found
