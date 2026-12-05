"""Scientific reference catalog endpoints for crops, soils, and irrigation methods."""

from typing import Any

from fastapi import APIRouter

from app.config.science_loader import (
    get_crop_spec,
    load_crops_catalog,
    load_irrigation_catalog,
    load_soils_catalog,
)
from app.core.exceptions import AgroTwinError

crops_router = APIRouter(prefix="/crops", tags=["Domain Science Catalogs"])
soils_router = APIRouter(prefix="/soils", tags=["Domain Science Catalogs"])
irrigation_router = APIRouter(prefix="/irrigation", tags=["Domain Science Catalogs"])


@crops_router.get("")
async def list_crops() -> dict[str, Any]:
    crops = load_crops_catalog()
    return {"supported_crops": list(crops.keys()), "crops": list(crops.values())}


@crops_router.get("/{crop_name}")
async def get_crop_detail(crop_name: str) -> dict[str, Any]:
    try:
        return get_crop_spec(crop_name)
    except ValueError as exc:
        raise AgroTwinError(detail=str(exc), status_code=404, code="UNSUPPORTED_CROP")


@soils_router.get("")
async def list_soils() -> dict[str, Any]:
    soils = load_soils_catalog()
    return {"soils": list(soils.values())}


@irrigation_router.get("/methods")
async def list_irrigation_methods() -> dict[str, Any]:
    methods = load_irrigation_catalog()
    return {"methods": list(methods.values())}
