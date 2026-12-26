"""Deleting an account and everything that belongs to it."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.auth import Identity
from app.core.storage import LocalStorage
from app.models import AccountDeletion, PracticeSession, User
from app.services.media import delete_files

# Longer than any sign-in token should be valid.
REMEMBER_FOR = timedelta(days=8)


def delete_account(db: Session, storage: LocalStorage | None, identity: Identity) -> None:
    """All or nothing, except that files go first, as for every video.

    If something fails halfway, the account still exists and deleting it again
    finishes the work.
    """
    # Nothing new can be added to a locked user. An upload or a result that is being
    # saved holds its session, so wait for those too, and then delete what they saved.
    user_id = db.scalar(
        select(User.id)
        .where(User.auth_issuer == identity.issuer, User.auth_provider_subject == identity.subject)
        .with_for_update()
    )
    if user_id is None:
        return  # another request deleted it while this one waited
    db.execute(
        select(PracticeSession.id)
        .where(PracticeSession.user_id == user_id)
        .order_by(PracticeSession.id)
        .with_for_update()
    )
    delete_files(db, storage, PracticeSession.user_id == user_id)
    db.execute(delete(User).where(User.id == user_id))  # the database deletes the rest

    now = datetime.now(UTC)  # after waiting, so tokens issued meanwhile are refused too
    db.execute(delete(AccountDeletion).where(AccountDeletion.deleted_at < now - REMEMBER_FOR))
    db.execute(
        insert(AccountDeletion)
        .values(identity_hash=identity.hash, deleted_at=now)
        .on_conflict_do_update(index_elements=["identity_hash"], set_={"deleted_at": now})
    )
    db.commit()
