import http.server
import threading
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.auth import Identity, TokenVerifier
from app.core.errors import ApiError
from tests.conftest import (
    ISSUER,
    KEY_ID,
    PUBLIC_KEYS,
    SIGNING_KEY,
    UNREACHABLE_DB,
    app_for,
    bearer,
    claims_for,
    sign_in,
)

ME = "/api/v1/users/me"
PUBLIC_OPERATIONS = {
    ("get", "/healthz"),
    ("get", "/readyz"),
    ("get", "/api/v1/capabilities"),
    ("get", "/api/v1/techniques"),
    ("get", "/api/v1/techniques/{technique_id}"),
}


def rejection(client: TestClient, headers: dict[str, str]) -> str:
    response = client.get(ME, headers=headers)
    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"
    return str(response.json()["error"]["code"])


def test_every_endpoint_needs_sign_in_unless_listed_as_public(offline_client: TestClient) -> None:
    checked = 0
    for path, operations in offline_client.get("/openapi.json").json()["paths"].items():
        for method in operations:
            if (method, path) in PUBLIC_OPERATIONS:
                continue
            url = path.replace("{", "").replace("}", "")
            assert offline_client.request(method, url).status_code == 401, f"{method} {path}"
            checked += 1
    assert checked >= 11


@pytest.mark.parametrize(
    "changes",
    [
        {"iss": "https://someone-else.test"},
        {"aud": "another-app"},
        {"sub": ""},
        {"sub": "x" * 256},
        {"iat": int(time.time()) + 3600},
        *({claim: None} for claim in ("exp", "iat", "iss", "aud", "sub")),
    ],
    ids=str,
)
def test_token_with_wrong_or_missing_claims_is_rejected(
    offline_client: TestClient, changes: dict[str, Any]
) -> None:
    assert rejection(offline_client, sign_in("alice", **changes)) == "INVALID_TOKEN"


def test_expired_token_has_its_own_code_so_the_app_can_refresh(offline_client: TestClient) -> None:
    headers = sign_in("alice", exp=int(time.time()) - 60)
    assert rejection(offline_client, headers) == "TOKEN_EXPIRED"


def test_forged_tokens_are_rejected(offline_client: TestClient) -> None:
    claims, kid = claims_for("alice"), {"kid": KEY_ID}
    other_key = ec.generate_private_key(ec.SECP256R1())
    head, body, signature = sign_in("alice")["Authorization"].split()[1].split(".")
    bob_body = sign_in("bob")["Authorization"].split(".")[1]
    forged = {
        "another key": jwt.encode(claims, other_key, algorithm="ES256", headers=kid),
        "unknown key ID": jwt.encode(claims, SIGNING_KEY, algorithm="ES256", headers={"kid": "?"}),
        "no key ID": jwt.encode(claims, SIGNING_KEY, algorithm="ES256"),
        "unsigned": jwt.encode(claims, "", algorithm="none", headers=kid),
        "shared secret": jwt.encode(claims, "s" * 32, algorithm="HS256", headers=kid),
        "changed user": f"{head}.{bob_body}.{signature}",
        "not a token": "nonsense",
    }
    assert body != bob_body
    for name, token in forged.items():
        assert rejection(offline_client, bearer(token)) == "INVALID_TOKEN", name


def test_valid_token_passes_and_reaches_the_database(offline_client: TestClient) -> None:
    response = offline_client.get(ME, headers=sign_in("alice"))
    assert response.json()["error"]["code"] == "DATABASE_UNAVAILABLE"


def test_without_configured_keys_everyone_is_refused(tmp_path: Path) -> None:
    missing = {"auth_issuer": ISSUER, "auth_jwks_file": tmp_path / "missing.json"}
    for settings in ({}, missing):
        with TestClient(app_for(UNREACHABLE_DB, **settings)) as client:
            response = client.get(ME, headers=sign_in("alice"))
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "AUTH_NOT_CONFIGURED"


@pytest.fixture
def key_server() -> Iterator[http.server.HTTPServer]:
    """Serves public keys over HTTP, as an identity provider does."""

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(200)
            self.end_headers()
            self.wfile.write(PUBLIC_KEYS.encode())

        def log_message(self, *_: Any) -> None:
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server
    server.shutdown()
    server.server_close()


def test_keys_from_a_provider_url(key_server: http.server.HTTPServer) -> None:
    url = f"http://127.0.0.1:{key_server.server_port}/jwks.json"
    app = app_for(UNREACHABLE_DB, auth_issuer=ISSUER, auth_jwks_url=url)
    verifier: TokenVerifier = app.state.token_verifier
    token = sign_in("alice", iat=1_700_000_000)["Authorization"].split()[1]
    assert verifier.verify(token) == Identity(
        issuer=ISSUER, subject="alice", issued_at=1_700_000_000
    )


def test_unreachable_provider_is_retryable_not_a_rejection() -> None:
    app = app_for(UNREACHABLE_DB, auth_issuer=ISSUER, auth_jwks_url="http://127.0.0.1:1/jwks.json")
    verifier: TokenVerifier = app.state.token_verifier
    with pytest.raises(ApiError) as caught:
        verifier.verify(sign_in("alice")["Authorization"].split()[1])
    assert (caught.value.status, caught.value.retryable) == (503, True)


@pytest.mark.parametrize(
    ("settings", "message"),
    [
        ({"auth_jwks_file": "k", "auth_jwks_url": "https://x.test"}, "not both"),
        ({"auth_jwks_file": "k"}, "auth_issuer is required"),
        (
            {"auth_jwks_file": "k", "auth_issuer": "i", "profile": "public_demo"},
            "local development only",
        ),
        (
            {"auth_jwks_url": "http://x.test", "auth_issuer": "i", "profile": "public_demo"},
            "must use https",
        ),
    ],
)
def test_unsafe_auth_settings_stop_startup(settings: dict[str, Any], message: str) -> None:
    with pytest.raises(ValidationError, match=message):
        app_for(UNREACHABLE_DB, **settings)
