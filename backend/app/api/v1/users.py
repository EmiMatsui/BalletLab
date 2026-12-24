from fastapi import APIRouter

from app.core.auth import AUTH_ERRORS, CurrentUser
from app.core.db import SessionDep
from app.models import DancerProfile
from app.schemas.users import ProfileOut, ProfileUpdate, UserOut

router = APIRouter(prefix="/users/me", tags=["users"], responses=AUTH_ERRORS)


@router.get("")
def get_me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.get("/profile")
def get_profile(user: CurrentUser, db: SessionDep) -> ProfileOut:
    return ProfileOut.model_validate(db.get_one(DancerProfile, user.id))


@router.patch("/profile")
def update_profile(user: CurrentUser, db: SessionDep, data: ProfileUpdate) -> ProfileOut:
    profile = db.get_one(DancerProfile, user.id)
    for name, value in data.model_dump(exclude_unset=True).items():
        setattr(profile, name, value)
    db.commit()
    return ProfileOut.model_validate(profile)
