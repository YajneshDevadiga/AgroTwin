"""User profile and preference management endpoints."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.schemas.auth import AuthUserDTO, UserPreferencesUpdateRequest, UserProfileUpdateRequest
from app.services.auth_service import record_audit, user_to_dto

router = APIRouter(prefix="/users", tags=["Users"])


@router.get("/me", response_model=AuthUserDTO)
async def get_profile(current_user: User = Depends(get_current_user)) -> AuthUserDTO:
    return user_to_dto(current_user)


@router.patch("/me", response_model=AuthUserDTO)
async def update_profile(
    payload: UserProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AuthUserDTO:
    if payload.name is not None:
        current_user.full_name = payload.name.strip()
    await record_audit(db, "user.profile_updated", "user", current_user.id, str(current_user.id))
    await db.commit()
    await db.refresh(current_user)
    return user_to_dto(current_user)


@router.patch("/me/preferences", response_model=AuthUserDTO)
async def update_preferences(
    payload: UserPreferencesUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AuthUserDTO:
    if payload.preferred_language is not None:
        current_user.preferred_language = payload.preferred_language.strip().lower()
    if payload.preferred_land_unit is not None:
        current_user.preferred_land_unit = payload.preferred_land_unit
    await record_audit(
        db,
        "user.preferences_updated",
        "user",
        current_user.id,
        str(current_user.id),
        metadata=payload.model_dump(exclude_none=True),
    )
    await db.commit()
    await db.refresh(current_user)
    return user_to_dto(current_user)
