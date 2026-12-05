"""Global location search, reverse lookup, hierarchical browse, elevation, and polygon validation."""

from typing import Any

from fastapi import APIRouter, Query

from app.gis.geometry import validate_and_measure_polygon, area_to_hectares
from app.gis.locations_service import (
    browse_hierarchy,
    lookup_elevation,
    reverse_geocode,
    search_locations,
)
from app.schemas.farm import PolygonValidateRequest

router = APIRouter(prefix="/locations", tags=["GIS Locations"])


@router.get("/search")
async def search(
    q: str = Query(..., min_length=2, max_length=120),
    limit: int = Query(default=8, ge=1, le=15),
) -> dict[str, Any]:
    results = await search_locations(q, limit=limit)
    return {"query": q, "count": len(results), "results": results}


@router.get("/reverse")
async def reverse(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
) -> dict[str, Any]:
    return await reverse_geocode(lat, lon)


@router.get("/browse")
async def browse(
    country: str | None = Query(default=None),
    state: str | None = Query(default=None),
    district: str | None = Query(default=None),
) -> dict[str, Any]:
    return browse_hierarchy(country=country, state=state, district=district)


@router.get("/elevation")
async def elevation(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
) -> dict[str, Any]:
    elev = await lookup_elevation(lat, lon)
    return {"latitude": lat, "longitude": lon, "elevation_m": elev}


@router.post("/validate-polygon")
async def validate_polygon(payload: PolygonValidateRequest) -> dict[str, Any]:
    declared_ha = (
        area_to_hectares(payload.declared_area_value, payload.declared_area_unit)
        if payload.declared_area_value is not None
        else None
    )
    return validate_and_measure_polygon(payload.coordinates, declared_hectares=declared_ha)
