"""Farm parcel CRUD, boundary validation, elevation enrichment, and 3D scene synchronization."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.database.session import get_db
from app.gis.geometry import validate_and_measure_polygon
from app.gis.locations_service import lookup_elevation
from app.models.user import User
from app.schemas.auth import OkResponse
from app.schemas.farm import (
    FarmCreateRequest,
    FarmProfileDTO,
    FarmUpdateRequest,
    PolygonValidateRequest,
)
from app.services import farm_service

router = APIRouter(prefix="/farms", tags=["Farms"])


@router.get("", response_model=list[FarmProfileDTO])
async def list_farms(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[FarmProfileDTO]:
    return await farm_service.list_user_farms(db, current_user.id)


@router.post("", response_model=FarmProfileDTO, status_code=status.HTTP_201_CREATED)
async def create_farm(
    payload: FarmCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FarmProfileDTO:
    return await farm_service.create_farm(db, current_user.id, payload)


@router.get("/{farm_id}", response_model=FarmProfileDTO)
async def get_farm(
    farm_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FarmProfileDTO:
    farm = await farm_service.get_owned_farm(db, farm_id, current_user.id)
    return farm_service.farm_to_dto(farm)


@router.patch("/{farm_id}", response_model=FarmProfileDTO)
async def update_farm(
    farm_id: uuid.UUID,
    payload: FarmUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FarmProfileDTO:
    return await farm_service.update_farm(db, farm_id, current_user.id, payload)


@router.delete("/{farm_id}", response_model=OkResponse)
async def delete_farm(
    farm_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OkResponse:
    await farm_service.soft_delete_farm(db, farm_id, current_user.id)
    return OkResponse(ok=True, message="Farm deleted.")


@router.post("/{farm_id}/validate-boundary")
async def validate_farm_boundary(
    farm_id: uuid.UUID,
    payload: PolygonValidateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    farm = await farm_service.get_owned_farm(db, farm_id, current_user.id)
    return validate_and_measure_polygon(payload.coordinates, declared_hectares=farm.area_hectares)


@router.get("/{farm_id}/elevation")
async def enrich_farm_elevation(
    farm_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    farm = await farm_service.get_owned_farm(db, farm_id, current_user.id)
    elev = await lookup_elevation(farm.latitude, farm.longitude)
    if elev is not None and farm.elevation_m != elev:
        farm.elevation_m = elev
        await db.commit()
    return {"farm_id": str(farm.id), "elevation_m": farm.elevation_m}


@router.get("/{farm_id}/3d-state")
async def get_farm_3d_state(
    farm_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    farm = await farm_service.get_owned_farm(db, farm_id, current_user.id)
    return await farm_service.build_farm_3d_state(db, farm)


@router.post("/{farm_id}/activities/{activity_id}")
async def toggle_farm_activity_completion(
    farm_id: uuid.UUID,
    activity_id: str,
    completed: bool = True,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Persist farmer-confirmed cultivation activity completion separately from simulated schedule."""
    farm = await farm_service.get_owned_farm(db, farm_id, current_user.id)
    sci = dict(farm.scientific_params_json or {})
    cur = [str(x) for x in (sci.get("completed_activities") or []) if x]
    if completed and activity_id not in cur:
        cur.append(activity_id)
    elif not completed:
        cur = [x for x in cur if x != activity_id]
    sci["completed_activities"] = cur
    farm.scientific_params_json = sci
    await db.commit()
    return {"farm_id": str(farm.id), "activity_id": activity_id, "completed": completed, "completed_activities": cur}
