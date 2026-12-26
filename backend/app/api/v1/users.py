from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.auth import AUTH_ERRORS, CurrentUser, Identity, get_identity, own_profile
from app.core.db import SessionDep
from app.schemas.users import ProfileOut, ProfileUpdate, UserOut
from app.services import accounts

router = APIRouter(prefix="/users/me", tags=["users"], responses=AUTH_ERRORS)


@router.get("")
def get_me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.delete("", status_code=204)
def delete_me(
    request: Request, identity: Annotated[Identity, Depends(get_identity)], db: SessionDep
) -> None:
    """Delete the account with its sessions, measurements and videos. This cannot be undone.

    Tokens issued before this are refused from now on. Signing in again starts a new,
    empty account.
    """
    accounts.delete_account(db, request.app.state.storage, identity)


@router.get("/profile")
def get_profile(user: CurrentUser, db: SessionDep) -> ProfileOut:
    return ProfileOut.model_validate(own_profile(db, user.id))


@router.patch("/profile")
def update_profile(user: CurrentUser, db: SessionDep, data: ProfileUpdate) -> ProfileOut:
    profile = own_profile(db, user.id, lock=True)
    for name, value in data.model_dump(exclude_unset=True).items():
        setattr(profile, name, value)
    db.commit()
    return ProfileOut.model_validate(profile)
