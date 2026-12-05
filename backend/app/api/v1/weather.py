"""Weather Intelligence API endpoints (current, forecast, history, alerts, farm-bound)."""

import uuid
from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.services.farm_service import get_owned_farm
from app.weather.weather_service import (
    estimate_initial_soil_moisture,
    fetch_historical_weather_span,
    get_weather_bundle,
    sync_farm_weather_alerts,
)

router = APIRouter(prefix="/weather", tags=["Weather Intelligence"])


@router.get("")
async def get_weather_compat(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
    refresh: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Compatibility endpoint matching frontend weatherService.getForLocation."""
    return await get_weather_bundle(db, lat, lon, force_refresh=refresh)


@router.get("/soil-init")
async def get_estimated_initial_soil_moisture(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
    soil_type: str = Query(default="loamy"),
    refresh: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Estimate initial soil moisture automatically from Open-Meteo soil reanalysis + rainfall."""
    bundle = await get_weather_bundle(db, lat, lon, force_refresh=refresh)
    cur = bundle.get("current") or {}
    summary = bundle.get("summary") or {}
    estimate = estimate_initial_soil_moisture(
        soil_type=soil_type,
        vwc_m3_m3=cur.get("soilMoistureVolumetricM3M3"),
        rain_14d_mm=float(summary.get("rainfall_14d_mm") or 0.0),
        et0_14d_mm=summary.get("et0_14d_mm"),
    )
    return {
        "coordinates": bundle.get("coordinates"),
        "timezone": bundle.get("timezone"),
        "availabilityStatus": bundle.get("availabilityStatus"),
        "isStaleCache": bundle.get("isStaleCache", False),
        "lastUpdatedIso": bundle.get("lastUpdatedIso"),
        **estimate,
    }


@router.get("/current")
async def get_current_weather(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    bundle = await get_weather_bundle(db, lat, lon)
    return {"current": bundle["current"], "coordinates": bundle["coordinates"]}


@router.get("/forecast")
async def get_weather_forecast(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    bundle = await get_weather_bundle(db, lat, lon)
    return {
        "forecast_7d": bundle["forecast_7d"],
        "summary": bundle["summary"],
        "coordinates": bundle["coordinates"],
    }


@router.get("/history")
async def get_weather_history(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    if start_date and end_date:
        days = await fetch_historical_weather_span(lat, lon, start_date, end_date)
        return {"start_date": start_date.isoformat(), "end_date": end_date.isoformat(), "days": days}
    bundle = await get_weather_bundle(db, lat, lon)
    return {"days": bundle["history_14d"], "coordinates": bundle["coordinates"]}


@router.get("/alerts")
async def get_weather_alerts(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lon: float = Query(..., ge=-180.0, le=180.0),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    bundle = await get_weather_bundle(db, lat, lon)
    return {"alerts": bundle["alerts"], "coordinates": bundle["coordinates"]}


@router.get("/farm/{farm_id}")
async def get_farm_weather(
    farm_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    farm = await get_owned_farm(db, farm_id, current_user.id)
    bundle = await get_weather_bundle(db, farm.latitude, farm.longitude, farm.elevation_m)
    await sync_farm_weather_alerts(db, farm, bundle["alerts"])

    season_end = min(date.today() - timedelta(days=2), farm.sowing_date + timedelta(days=140))
    season_history = (
        await fetch_historical_weather_span(
            farm.latitude, farm.longitude, farm.sowing_date, season_end
        )
        if season_end > farm.sowing_date
        else []
    )

    return {
        "farm_id": str(farm.id),
        "crop_type": farm.crop_type,
        "sowing_date": farm.sowing_date.isoformat(),
        **bundle,
        "season_observed_days": len(season_history),
        "season_cumulative_rain_mm": round(sum(d["rain_mm"] for d in season_history), 1),
        "season_cumulative_gdd10": round(sum(d["gdd_base10"] for d in season_history), 1),
    }
