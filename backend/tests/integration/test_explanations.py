import json
from typing import Any

import httpx2
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.core.gemini import GeminiClient
from tests.conftest import app_for, sign_in

pytestmark = pytest.mark.integration

ALICE = sign_in("alice")
URL = "/api/v1/coach/explanations"
FACT = {
    "movement": "plie",
    "finding": "same_height",
    "kind": "focus",
    "side": "both",
    "amount": 20,
    "unit": "degrees",
    "count": 4,
}
REQUEST = {"facts": [FACT], "agreed": True}


def test_without_a_key_nothing_is_offered(client: TestClient) -> None:
    assert client.get("/api/v1/capabilities").json()["coach"] == {"explanations": False}
    response = client.post(URL, headers=ALICE, json=REQUEST)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "COACH_NOT_CONFIGURED"


def test_facts_are_explained_and_the_limit_holds(
    migrated_database: str, auth_settings: dict[str, Any]
) -> None:
    app = app_for(migrated_database, gemini_api_key="not-a-real-key", **auth_settings)
    answer = {"summary": "The depth of your 4 pliés differed by 20°.", "plan": ["Try 3 more."]}
    received: list[str] = []

    def reply(request: httpx2.Request) -> httpx2.Response:
        received.append(request.content.decode())
        # The connection went back to the pool before Gemini was asked.
        assert app.state.session_factory.kw["bind"].pool.checkedout() == 0
        content = [{"type": "text", "text": json.dumps(answer)}]
        return httpx2.Response(
            200,
            json={"status": "completed", "steps": [{"type": "model_output", "content": content}]},
        )

    app.state.gemini = GeminiClient(
        SecretStr("not-a-real-key"), "gemini-test", httpx2.MockTransport(reply)
    )
    with TestClient(app) as client:
        assert client.get("/api/v1/capabilities").json()["coach"] == {"explanations": True}
        refused = client.post(URL, headers=ALICE, json=REQUEST | {"agreed": False})
        assert refused.status_code == 422
        extra = client.post(URL, headers=ALICE, json=REQUEST | {"goal": "My private goal"})
        assert extra.status_code == 422
        assert received == []

        response = client.post(URL, headers=ALICE, json=REQUEST)
        assert response.status_code == 200, response.text
        assert response.json() == {
            **answer,
            "model": "gemini-test",
            "sent": ["4 pliés: the depth differed by 20° between the most and the least."],
        }
        assert "alice" not in received[0]
        codes = [client.post(URL, headers=ALICE, json=REQUEST).status_code for _ in range(5)]
        assert codes == [200, 200, 200, 200, 429]
        assert client.post(URL, headers=sign_in("bob"), json=REQUEST).status_code == 200
