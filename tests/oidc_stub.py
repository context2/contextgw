# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""An OpenID Connect provider for tests: discovery, keys, token and userinfo endpoints, and a browser to sign in."""
import base64
import hashlib
import json
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import jwt
from joserfc.jwk import RSAKey


class Provider:
    def __init__(self, client_id: str = "console", client_secret: str | None = "s3cret", audience: str | None = None):
        self.client_id, self.client_secret, self.audience = client_id, client_secret, audience or client_id
        self.key = RSAKey.generate_key(2048, {"kid": "k1", "use": "sig", "alg": "RS256"})
        self.pem = self.key.as_pem(private=True)
        self.issued: dict[str, dict] = {}  # authorization code -> what the browser signed in with, and what it asked
        self.tokens: dict[str, dict] = {}  # access token -> claims, for userinfo
        self.unsigned_roles = False  # leave roles out of the ID token, so the gateway asks userinfo
        self.algorithm = "RS256"
        self.skew = 0
        self.slash = False  # Auth0 names its issuer with a trailing slash
        provider = self

        class Handler(BaseHTTPRequestHandler):
            def _send(self, status: int, body: dict) -> None:
                raw = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self):
                path = self.path.split("?")[0]
                if path == "/.well-known/openid-configuration":
                    self._send(200, {"issuer": provider.issuer, "authorization_endpoint": f"{provider.url}/authorize",
                                     "token_endpoint": f"{provider.url}/token", "jwks_uri": f"{provider.url}/jwks",
                                     "userinfo_endpoint": f"{provider.url}/userinfo",
                                     "end_session_endpoint": f"{provider.url}/logout"})
                elif path == "/jwks":
                    self._send(200, {"keys": [provider.key.as_dict(private=False)]})
                elif path == "/userinfo":
                    claims = provider.tokens.get(self.headers.get("Authorization", "").removeprefix("Bearer "))
                    self._send(200 if claims else 401, claims or {})
                else:
                    self._send(404, {})

            def do_POST(self):
                form = urllib.parse.parse_qs(self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode())
                one = {k: v[0] for k, v in form.items()}
                made = provider.issued.pop(one.get("code", ""), None)
                basic = self.headers.get("Authorization", "")
                sent = base64.b64decode(basic[6:]).decode() if basic.startswith("Basic ") else ""
                good = sent == f"{provider.client_id}:{provider.client_secret}" if provider.client_secret else (
                    one.get("client_id") == provider.client_id)
                challenge = base64.urlsafe_b64encode(hashlib.sha256(one.get("code_verifier", "").encode()).digest()
                                                     ).rstrip(b"=").decode()
                right = made and challenge == made["challenge"] and one.get("redirect_uri") == made["redirect"]
                if not (made and good and right):
                    return self._send(400, {"error": "invalid_grant"})
                self._send(200, provider.answer(made))

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    @property
    def issuer(self) -> str:
        return self.url + ("/" if self.slash else "")

    def close(self) -> None:
        self.server.shutdown()

    def answer(self, made: dict) -> dict:
        claims = made["claims"]
        now = int(time.time())
        body = {"iss": self.issuer, "sub": claims["sub"], "aud": self.audience, "iat": now,
                "exp": now + 300 + self.skew,
                "nonce": made["nonce"], **{k: v for k, v in claims.items() if k != "sub"}}
        if self.unsigned_roles:
            self.tokens["at-" + claims["sub"]] = {"sub": claims["sub"], "roles": body.pop("roles", [])}
        token = jwt.encode(body, self.pem, self.algorithm, headers={"kid": "k1"}) if self.algorithm != "none" else (
            jwt.encode(body, None, "none"))
        return {"id_token": token, "access_token": "at-" + claims["sub"], "token_type": "Bearer", "expires_in": 300}

    def logout_token(self, sub: str | None, **over) -> str:
        """What the provider posts to the gateway when someone signs out there (OpenID Connect Back-Channel Logout)."""
        body = {"iss": self.issuer, "aud": self.audience, "iat": int(time.time()), "jti": f"jti-{time.time_ns()}",
                "sub": sub, "events": {"http://schemas.openid.net/event/backchannel-logout": {}}, **over}
        return jwt.encode({k: v for k, v in body.items() if v is not None}, self.pem, "RS256", headers={"kid": "k1"})

    def authorize(self, location: str, **claims) -> tuple[str, str]:
        """The browser at the provider: sign the person in, and return the code and state it is sent back with."""
        query = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlsplit(location).query).items()}
        assert query["client_id"] == self.client_id and query["code_challenge_method"] == "S256"
        code = f"code-{len(self.issued)}-{time.time_ns()}"
        self.issued[code] = {"claims": claims, "nonce": query["nonce"], "challenge": query["code_challenge"],
                             "redirect": query["redirect_uri"]}
        return code, query["state"]
