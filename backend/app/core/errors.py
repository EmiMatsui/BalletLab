"""One error shape for every failure the API returns."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.exc import OperationalError
from starlette.exceptions import HTTPException

from app.core.observability import current_request_id

logger = logging.getLogger(__name__)


class ErrorDetail(BaseModel):
    code: str
    message: str
    retryable: bool


class ErrorResponse(BaseModel):
    error: ErrorDetail
    request_id: str


class ApiError(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        *,
        retryable: bool = False,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.retryable = retryable
        self.headers = headers or {}


def error_response(
    status: int, code: str, message: str, *, retryable: bool = False
) -> JSONResponse:
    body = ErrorResponse(
        error=ErrorDetail(code=code, message=message, retryable=retryable),
        request_id=current_request_id(),
    )
    return JSONResponse(body.model_dump(), status_code=status)


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def handle_api_error(_: Request, exc: ApiError) -> JSONResponse:
        response = error_response(exc.status, exc.code, exc.message, retryable=exc.retryable)
        response.headers.update(exc.headers)
        return response

    @app.exception_handler(HTTPException)
    async def handle_http_error(_: Request, exc: HTTPException) -> JSONResponse:
        response = error_response(exc.status_code, f"HTTP_{exc.status_code}", str(exc.detail))
        response.headers.update(exc.headers or {})
        return response

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Name the bad fields, but never echo the submitted values back.
        fields = "; ".join(
            f"{'.'.join(str(part) for part in e['loc'])}: {e['msg']}" for e in exc.errors()
        )
        return error_response(422, "VALIDATION_ERROR", fields)

    @app.exception_handler(OperationalError)
    async def handle_database_down(_: Request, exc: OperationalError) -> JSONResponse:
        # Log the type only: driver messages can contain host and user names.
        logger.error("database_unavailable", extra={"error_type": type(exc.orig).__name__})
        return error_response(
            503, "DATABASE_UNAVAILABLE", "The database is unavailable.", retryable=True
        )
