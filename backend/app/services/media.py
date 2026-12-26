"""Rules for keeping videos.

A file and a database row cannot change together in one transaction, so the
order matters:

- Keeping: the row (with the file's name) exists before the file does.
- Deleting: the file goes first, then the row.

After a crash at any point, no private video exists that its owner cannot
find and delete.
"""

import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session

from app.core.auth import own_profile
from app.core.config import Settings
from app.core.errors import ApiError
from app.core.storage import LocalStorage
from app.core.video import VideoInfo
from app.models import Attempt, MediaAsset, PracticeSession, User
from app.schemas.media import AssetCreate

# An upload that never arrived stops counting towards the quota after this.
PENDING_LIFETIME = timedelta(hours=1)


def _asset_not_found() -> ApiError:
    return ApiError(404, "ASSET_NOT_FOUND", "No video has this ID.")


def _require_consent(db: Session, user_id: uuid.UUID) -> None:
    if not own_profile(db, user_id).keep_raw_video:
        raise ApiError(403, "CONSENT_REQUIRED", "Turn on keeping videos before sending one.")


def owned_attempt(
    db: Session, user_id: uuid.UUID, attempt_id: uuid.UUID, *, lock: bool = False
) -> Attempt:
    query = (
        select(Attempt)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(Attempt.id == attempt_id, PracticeSession.user_id == user_id)
    )
    attempt = db.scalar(query.with_for_update(of=PracticeSession) if lock else query)
    if attempt is None:
        raise ApiError(404, "ATTEMPT_NOT_FOUND", "No attempt has this ID.")
    return attempt


def get_asset(
    db: Session, user_id: uuid.UUID, asset_id: uuid.UUID, *, lock: bool = False
) -> MediaAsset:
    query = (
        select(MediaAsset)
        .join(Attempt, Attempt.id == MediaAsset.attempt_id)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(MediaAsset.id == asset_id, PracticeSession.user_id == user_id)
        .execution_options(populate_existing=True)
    )
    if lock:
        # The session row, as for every other change to a session's contents.
        query = query.with_for_update(of=(PracticeSession, MediaAsset))
    asset = db.scalar(query)
    if asset is None:
        raise _asset_not_found()
    return asset


def list_assets(db: Session, user_id: uuid.UUID, attempt_id: uuid.UUID) -> list[MediaAsset]:
    owned_attempt(db, user_id, attempt_id)
    return list(db.scalars(select(MediaAsset).where(MediaAsset.attempt_id == attempt_id)))


def register_asset(
    db: Session, user_id: uuid.UUID, attempt_id: uuid.UUID, data: AssetCreate, settings: Settings
) -> MediaAsset:
    """Reserve space for a video. Calling it again before the upload is safe."""
    # Lock the user, so two uploads cannot both take the last of the quota.
    db.execute(select(User.id).where(User.id == user_id).with_for_update())
    attempt = owned_attempt(db, user_id, attempt_id, lock=True)
    _require_consent(db, user_id)
    if attempt.status != "completed":
        raise ApiError(409, "ATTEMPT_NOT_COMPLETED", "Finish the attempt before sending a video.")
    if data.size_bytes > settings.max_video_bytes:
        raise ApiError(413, "VIDEO_TOO_LARGE", "This video is too large.")

    asset = db.scalar(select(MediaAsset).where(MediaAsset.attempt_id == attempt_id))
    if asset is not None and asset.state == "ready":
        raise ApiError(409, "ASSET_EXISTS", "This attempt already has a video.")

    used = db.scalar(
        select(func.coalesce(func.sum(MediaAsset.size_bytes), 0))
        .join(Attempt, Attempt.id == MediaAsset.attempt_id)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(
            PracticeSession.user_id == user_id,
            MediaAsset.attempt_id != attempt_id,
            or_(
                MediaAsset.state == "ready",
                MediaAsset.created_at > datetime.now(UTC) - PENDING_LIFETIME,
            ),
        )
    )
    if int(used or 0) + data.size_bytes > settings.user_quota_bytes:
        raise ApiError(409, "QUOTA_EXCEEDED", "Your video space is full. Delete a video first.")

    if asset is None:
        asset = MediaAsset(attempt_id=attempt_id, storage_key=LocalStorage.new_key())
        db.add(asset)
    asset.content_type = data.content_type
    asset.size_bytes = data.size_bytes
    asset.created_at = datetime.now(UTC)
    db.commit()
    return asset


def check_can_receive(db: Session, user_id: uuid.UUID, asset_id: uuid.UUID) -> tuple[int, str]:
    """Return the expected size and type, and give the connection back before the upload."""
    asset = get_asset(db, user_id, asset_id)
    _require_consent(db, user_id)
    if asset.state == "ready":
        raise ApiError(409, "ASSET_EXISTS", "This video has already been sent.")
    expected = asset.size_bytes, asset.content_type
    db.rollback()
    return expected


def finish_upload(
    db: Session,
    storage: LocalStorage,
    user_id: uuid.UUID,
    asset_id: uuid.UUID,
    part: Path,
    sha256: str,
    info: VideoInfo,
) -> MediaAsset:
    """Everything is checked again: the upload took time, and the dancer may have
    deleted the session or withdrawn consent meanwhile."""
    asset = get_asset(db, user_id, asset_id, lock=True)
    _require_consent(db, user_id)
    if asset.state == "ready" or asset.size_bytes != part.stat().st_size:
        raise ApiError(409, "UPLOAD_CONFLICT", "This video was changed by another upload.")
    storage.publish(part, asset.storage_key)
    asset.state = "ready"
    asset.sha256 = sha256
    asset.duration_ms = info.duration_ms
    db.commit()
    return asset


def delete_asset(
    db: Session, storage: LocalStorage, user_id: uuid.UUID, asset_id: uuid.UUID
) -> None:
    asset = get_asset(db, user_id, asset_id, lock=True)
    storage.delete(asset.storage_key)
    db.delete(asset)
    db.commit()


def delete_files(db: Session, storage: LocalStorage | None, sessions: ColumnElement[bool]) -> None:
    """Call with these sessions locked, just before deleting them."""
    keys = db.scalars(
        select(MediaAsset.storage_key)
        .join(Attempt, Attempt.id == MediaAsset.attempt_id)
        .join(PracticeSession, PracticeSession.id == Attempt.session_id)
        .where(sessions)
    ).all()
    if keys and storage is None:
        raise ApiError(503, "STORAGE_NOT_CONFIGURED", "The kept videos cannot be deleted now.")
    for key in keys:
        if storage is not None:
            storage.delete(key)
