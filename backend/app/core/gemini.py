"""The only place that contacts Google. It sends text, and returns text."""

import json
import logging
from typing import Any

import httpx2
from pydantic import SecretStr

from app.core.errors import ApiError

logger = logging.getLogger(__name__)

URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
TIMEOUT_S = 30
MAX_OUTPUT_TOKENS = 2000


class GeminiClient:
    def __init__(
        self, key: SecretStr, model: str, transport: httpx2.BaseTransport | None = None
    ) -> None:
        self._key = key
        self.model = model
        self._transport = transport  # replaced in tests

    def ask(self, instruction: str, question: str, schema: dict[str, Any]) -> str:
        """Ask once. No retries, because each one uses up the free allowance."""
        body = {
            "model": self.model,
            "system_instruction": instruction,
            "input": question,
            "store": False,  # otherwise Google keeps the exchange for later use
            "response_format": {"type": "text", "mime_type": "application/json", "schema": schema},
            "generation_config": {"max_output_tokens": MAX_OUTPUT_TOKENS, "thinking_level": "low"},
        }
        try:
            with httpx2.Client(timeout=TIMEOUT_S, transport=self._transport) as client:
                response = client.post(
                    URL, json=body, headers={"x-goog-api-key": self._key.get_secret_value()}
                )
        except httpx2.HTTPError as exc:
            self._log(type(exc).__name__)
            raise _unavailable() from exc
        if response.status_code == 429:
            self._log("rate_limited", 429)
            raise ApiError(
                503,
                "COACH_BUSY",
                "Gemini's free limit is used up for now. Try again later.",
                retryable=True,
            )
        if response.status_code >= 500:
            self._log("server_error", response.status_code)
            raise _unavailable()
        if response.status_code != 200:
            # The body can repeat what was sent, so only the status is logged.
            self._log("refused", response.status_code)
            raise ApiError(
                502,
                "COACH_REFUSED",
                "Gemini refused the request. Check the key and the model in the .env file.",
            )
        try:
            return _text_of(response.json())
        except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
            self._log("unexpected_answer", 200)
            raise _unavailable() from exc

    def _log(self, problem: str, status: int | None = None) -> None:
        logger.warning("gemini_failed", extra={"error_type": problem, "status": status})


def _text_of(answer: dict[str, Any]) -> str:
    if answer["status"] != "completed":
        raise ValueError("not completed")
    text = "".join(
        part["text"]
        for step in answer["steps"]
        if step["type"] == "model_output"
        for part in step["content"]
        if part["type"] == "text"
    )
    if not text:
        raise ValueError("no text")
    return text


def _unavailable() -> ApiError:
    return ApiError(
        503, "COACH_UNAVAILABLE", "Gemini did not answer. Try again later.", retryable=True
    )
