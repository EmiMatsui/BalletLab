import asyncio
import hashlib
import uuid
from typing import Any

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from starlette.requests import ClientDisconnect

from app.api.v1.sessions import CONFLICT, NOT_FOUND
from app.core.auth import AUTH_ERRORS, CurrentUser
from app.core.config import Settings
from app.core.db import SessionDep
from app.core.errors import ApiError, ErrorResponse
from app.core.storage import StorageDep
from app.core.video import inspect_video
from app.schemas.media import AssetCreate, AssetList, AssetOut
from app.services import media

UPLOAD_TIMEOUT_S = 300
REFUSED: dict[int | str, dict[str, Any]] = {
    **CONFLICT,
    403: {"model": ErrorResponse},
    413: {"model": ErrorResponse},
}
VIDEO_BODY = {
    "requestBody": {
        "required": True,
        "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}},
    }
}
VIDEO_RESPONSE: dict[int | str, dict[str, Any]] = {
    **NOT_FOUND,
    200: {"content": {"video/*": {"schema": {"type": "string", "format": "binary"}}}},
}

router = APIRouter(tags=["videos"], responses=AUTH_ERRORS)


@router.get("/attempts/{attempt_id}/assets", responses=NOT_FOUND)
def list_assets(user: CurrentUser, db: SessionDep, attempt_id: uuid.UUID) -> AssetList:
    rows = media.list_assets(db, user.id, attempt_id)
    return AssetList(items=[AssetOut.model_validate(row) for row in rows])


@router.post("/attempts/{attempt_id}/assets", status_code=201, responses=REFUSED)
def register_asset(
    request: Request,
    user: CurrentUser,
    db: SessionDep,
    _: StorageDep,
    attempt_id: uuid.UUID,
    data: AssetCreate,
) -> AssetOut:
    settings: Settings = request.app.state.settings
    return AssetOut.model_validate(media.register_asset(db, user.id, attempt_id, data, settings))


@router.put("/assets/{asset_id}/content", responses=REFUSED, openapi_extra=VIDEO_BODY)
async def upload_content(
    request: Request,
    user: CurrentUser,
    db: SessionDep,
    storage: StorageDep,
    asset_id: uuid.UUID,
) -> AssetOut:
    """Receive the video piece by piece, so its size never sits in memory."""
    settings: Settings = request.app.state.settings
    user_id = user.id
    expected, content_type = await run_in_threadpool(media.check_can_receive, db, user_id, asset_id)
    part = storage.new_part()
    try:
        digest = hashlib.sha256()
        received = 0
        with part.open("xb") as file:
            async with asyncio.timeout(UPLOAD_TIMEOUT_S):
                async for chunk in request.stream():
                    received += len(chunk)
                    if received > expected:
                        break
                    digest.update(chunk)
                    await run_in_threadpool(file.write, chunk)
        if received != expected:
            raise ApiError(422, "SIZE_MISMATCH", "The video is not the size that was announced.")
        info = await run_in_threadpool(
            inspect_video, part, content_type, settings.max_video_seconds
        )
        asset = await run_in_threadpool(
            media.finish_upload, db, storage, user_id, asset_id, part, digest.hexdigest(), info
        )
        return AssetOut.model_validate(asset)
    except (ClientDisconnect, TimeoutError) as exc:
        raise ApiError(
            408, "UPLOAD_INTERRUPTED", "The video did not arrive completely.", retryable=True
        ) from exc
    finally:
        part.unlink(missing_ok=True)


@router.get("/assets/{asset_id}/content", response_class=FileResponse, responses=VIDEO_RESPONSE)
def download_content(
    user: CurrentUser, db: SessionDep, storage: StorageDep, asset_id: uuid.UUID
) -> FileResponse:
    asset = media.get_asset(db, user.id, asset_id)
    path = storage.path(asset.storage_key)
    if asset.state != "ready" or not path.is_file():
        raise ApiError(404, "ASSET_NOT_FOUND", "No video has this ID.")
    return FileResponse(
        path,
        media_type=asset.content_type,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.delete("/assets/{asset_id}", status_code=204, responses=NOT_FOUND)
def delete_asset(
    user: CurrentUser, db: SessionDep, storage: StorageDep, asset_id: uuid.UUID
) -> None:
    media.delete_asset(db, storage, user.id, asset_id)
