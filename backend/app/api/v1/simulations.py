"""Crop Simulation lifecycle API endpoints (async Celery queueing + timeline + compat run)."""

import uuid
from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import asc, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.exceptions import AgroTwinError
from app.database.session import get_db
from app.models.simulation import CropSimulation, SimulationDailyState
from app.models.user import User
from app.services.farm_service import get_owned_farm
from app.tasks.celery_app import CELERY_AVAILABLE
from app.tasks.simulation_tasks import (
    celery_run_crop_simulation,
    run_simulation_inline_async,
)
from app.weather.weather_service import fetch_historical_weather_span, get_weather_bundle

router = APIRouter(tags=["Crop Simulations"])


class SimulationTriggerRequest(BaseModel):
    farm_id: uuid.UUID
    run_async: bool = False
    water_supply_mm: float | None = Field(default=None, ge=0.0, le=5000.0)
    effective_day_index: int = Field(default=1, ge=1, le=365)
    persist_water_supply: bool = False


def _serialize_simulation(sim: CropSimulation) -> dict[str, Any]:
    return {
        "id": str(sim.id),
        "farm_id": str(sim.farm_id),
        "engine": sim.engine,
        "status": sim.status,
        "progress_pct": sim.progress_pct,
        "growth_stage_current": sim.growth_stage_current,
        "days_after_sowing": sim.days_after_sowing,
        "summary": sim.summary_json,
        "scene_state": sim.scene_state_json,
        "error_message": sim.error_message,
        "created_at": sim.created_at,
        "completed_at": sim.completed_at,
    }


def _celery_broker_reachable() -> bool:
    if not CELERY_AVAILABLE:
        return False
    try:
        import redis
        from app.config.settings import get_settings

        client = redis.from_url(get_settings().CELERY_BROKER_URL, socket_connect_timeout=0.4)
        return bool(client.ping())
    except Exception:
        return False


async def _launch_simulation(
    db: AsyncSession,
    farm_id: uuid.UUID,
    user_id: uuid.UUID,
    background_tasks: BackgroundTasks | None = None,
    prefer_async: bool = False,
    overrides: dict[str, Any] | None = None,
) -> CropSimulation:
    farm = await get_owned_farm(db, farm_id, user_id)
    if overrides and overrides.get("water_supply_mm") is not None and overrides.get("persist_water_supply", False):
        farm.water_supply_mm = float(overrides["water_supply_mm"])
        await db.commit()
        await db.refresh(farm)

    observed = await fetch_historical_weather_span(
        farm.latitude,
        farm.longitude,
        farm.sowing_date,
        min(date.today() - timedelta(days=2), farm.sowing_date + timedelta(days=145)),
    )
    by_date: dict[str, dict[str, Any]] = {row["date"]: row for row in observed if row.get("date")}
    try:
        bundle = await get_weather_bundle(db, farm.latitude, farm.longitude, farm.elevation_m)
        for day_item in (bundle.get("history_14d") or []) + (bundle.get("forecast_7d") or []):
            dt_str = day_item.get("date")
            if dt_str and dt_str not in by_date:
                by_date[dt_str] = {
                    "date": dt_str,
                    "t_max_c": day_item.get("t_max_c", 28.0),
                    "t_min_c": day_item.get("t_min_c", 18.0),
                    "rain_mm": day_item.get("precipitation_mm", 0.0),
                    "et0_mm": day_item.get("et0_mm", 3.5),
                    "shortwave_radiation_mj": day_item.get("shortwave_radiation_mj"),
                    "wind_max_kmh": day_item.get("wind_max_kmh"),
                    "gdd_base10": day_item.get("gdd_base10", 10.0),
                    "source": "open_meteo_forecast" if day_item.get("is_forecast") else "open_meteo_observed",
                }
    except Exception:
        pass
    merged_weather = [by_date[k] for k in sorted(by_date.keys())]

    sim = CropSimulation(
        farm_id=farm.id,
        user_id=user_id,
        engine="aquacrop_ospy",
        status="queued",
        progress_pct=0,
    )
    db.add(sim)
    await db.commit()
    await db.refresh(sim)

    if prefer_async and _celery_broker_reachable():
        async_res = celery_run_crop_simulation.delay(str(sim.id), merged_weather, overrides)
        sim.celery_task_id = async_res.id
        await db.commit()
        return sim

    if prefer_async and background_tasks is not None:
        background_tasks.add_task(run_simulation_inline_async, str(sim.id), merged_weather, overrides)
        return sim

    await run_simulation_inline_async(str(sim.id), merged_weather, overrides)
    await db.refresh(sim)
    return sim


@router.post("/simulations", status_code=status.HTTP_202_ACCEPTED)
async def create_simulation(
    payload: SimulationTriggerRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    overrides = (
        {
            "water_supply_mm": payload.water_supply_mm,
            "effective_day_index": payload.effective_day_index,
            "persist_water_supply": payload.persist_water_supply,
        }
        if payload.water_supply_mm is not None
        else None
    )
    sim = await _launch_simulation(
        db,
        payload.farm_id,
        current_user.id,
        background_tasks=background_tasks,
        prefer_async=payload.run_async,
        overrides=overrides,
    )
    return _serialize_simulation(sim)


@router.post("/simulation/run")
async def run_simulation_compat(
    payload: SimulationTriggerRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Compatibility synchronous simulation endpoint for frontend simulationService.run."""
    overrides = (
        {
            "water_supply_mm": payload.water_supply_mm,
            "effective_day_index": payload.effective_day_index,
            "persist_water_supply": payload.persist_water_supply,
        }
        if payload.water_supply_mm is not None
        else None
    )
    sim = await _launch_simulation(
        db, payload.farm_id, current_user.id, prefer_async=False, overrides=overrides
    )
    states = (
        await db.scalars(
            select(SimulationDailyState)
            .where(SimulationDailyState.simulation_id == sim.id)
            .order_by(asc(SimulationDailyState.day_index))
        )
    ).all()
    data = _serialize_simulation(sim)
    last_state = states[-1] if states else None
    summary = sim.summary_json or {}
    hydro_by_day = {
        int(item["day_index"]): item
        for item in (summary.get("daily_hydrology") or [])
        if isinstance(item, dict) and "day_index" in item
    }
    harvest_date = (
        states[-1].sim_date.isoformat() if states else (date.today() + timedelta(days=90)).isoformat()
    )
    data.update(
        {
            # Frontend SimulationOutputs TypeScript contract fields
            "cropAgeDays": sim.days_after_sowing,
            "growthStage": sim.growth_stage_current or "vegetative",
            "growingDegreeDays": last_state.gdd_cum if last_state else 0.0,
            "canopyCoverPct": last_state.canopy_cover_pct if last_state else 0.0,
            "biomassKgPerHa": round((last_state.biomass_t_ha if last_state else 0.0) * 1000.0, 1),
            "soilWaterBalanceMm": round(
                (last_state.soil_moisture_root_pct if last_state else 50.0) * 2.5, 1
            ),
            "evapotranspirationMmDay": last_state.etc_mm if last_state else 3.5,
            "waterStressIndex": last_state.water_stress_idx if last_state else 0.0,
            "irrigationDemandMm": summary.get(
                "recommended_irrigation_mm",
                max(
                    round(summary.get("total_etc_mm", 450.0) - summary.get("total_rain_mm", 150.0), 1),
                    0.0,
                ),
            ),
            "recommendedIrrigationMm": summary.get("recommended_irrigation_mm", 0.0),
            "waterSupplyMm": summary.get("water_supply_mm", 0.0),
            "effectiveDayIndex": summary.get("effective_day_index", 1),
            "totalDrainageMm": summary.get("total_drainage_mm", 0.0),
            "totalRunoffMm": summary.get("total_runoff_mm", 0.0),
            "totalInfiltrationMm": summary.get("total_infiltration_mm", 0.0),
            "totalRainMm": summary.get("total_rain_mm", 0.0),
            "totalEtcMm": summary.get("total_etc_mm", 0.0),
            "totalEt0Mm": summary.get("total_et0_mm", 0.0),
            "totalEffectiveIrrigationMm": summary.get("total_effective_irrigation_mm", 0.0),
            "totalGrossIrrigationMm": summary.get("total_gross_irrigation_mm", 0.0),
            "waterProductivityKgM3": summary.get("water_productivity_kg_m3", 0.0),
            "estimatedHarvestDate": harvest_date,
            "cycleDays": summary.get("cycle_days", len(states) or 120),
            "simulatedYieldKgPerHa": round(summary.get("estimated_yield_t_ha", 0.0) * 1000.0, 1),
            "estimatedYieldTonnesPerHa": summary.get("estimated_yield_t_ha", 0.0),
            "estimatedYieldPerAcre": summary.get("estimated_yield_t_acre", 0.0),
            "estimatedTotalTonnes": summary.get("estimated_total_tonnes", 0.0),
            "referencePotentialYieldTHa": summary.get("reference_potential_yield_t_ha"),
            "yieldReductionTHa": summary.get("yield_reduction_t_ha"),
            "yieldLossPct": summary.get("yield_loss_pct"),
            "cropCondition": summary.get("crop_condition", "Healthy"),
            "cropFailed": summary.get("crop_failed", False),
            "failureReason": summary.get("failure_reason"),
            "failureRisk": summary.get("failure_risk", "Low"),
            "limitingFactors": summary.get("limiting_factors", []),
            "finalBiomassTHa": summary.get("final_biomass_t_ha", 0.0),
            "harvestIndex": summary.get("harvest_index", 0.0),
            "waterStressDays": summary.get("water_stress_days", 0),
            "heatStressDays": summary.get("heat_stress_days", 0),
            "coldStressDays": summary.get("cold_stress_days", 0),
            "aerationStressDays": summary.get("aeration_stress_days", 0),
            "meanWaterStressIdx": summary.get("mean_water_stress_idx", 0.0),
            "meanHeatStressIdx": summary.get("mean_heat_stress_idx", 0.0),
            "meanColdStressIdx": summary.get("mean_cold_stress_idx", 0.0),
            "meanAerationStressIdx": summary.get("mean_aeration_stress_idx", 0.0),
            "fertilityStressIdx": summary.get("fertility_stress_idx", 0.0),
            "referenceBiomassSeries": summary.get("reference_biomass_series", []),
            "roadmap": summary.get("roadmap", []),
            "recommendations": summary.get("recommendations", []),
            "isDemonstration": False,
        }
    )
    cycle_len = int(summary.get("cycle_days", len(states) or 120))
    data["timeline"] = [
        {
            "day": s.day_index,
            "date": s.sim_date.isoformat(),
            "stage": s.growth_stage,
            "detailedStage": hydro_by_day.get(s.day_index, {}).get("detailed_stage", s.growth_stage),
            "developmentPct": hydro_by_day.get(s.day_index, {}).get("development_pct", 0.0),
            "daysToHarvest": max(cycle_len - s.day_index, 0),
            "estimatedHarvestDate": harvest_date,
            "gddCum": s.gdd_cum,
            "canopyCoverPct": s.canopy_cover_pct,
            "lai": s.lai,
            "plantHeightM": s.plant_height_m,
            "rootDepthM": s.root_depth_m,
            "soilMoisturePct": s.soil_moisture_root_pct,
            "soilMoistureTopPct": s.soil_moisture_top_pct,
            "pondedDepthMm": s.ponded_depth_mm,
            "et0Mm": s.et0_mm,
            "etcMm": s.etc_mm,
            "irrigationMm": s.irrigation_mm,
            "rainMm": s.rain_mm,
            "waterStressIdx": s.water_stress_idx,
            "tempStressIdx": s.temp_stress_idx,
            "droughtStressIdx": hydro_by_day.get(s.day_index, {}).get("drought_stress_idx", 0.0),
            "heatStressIdx": hydro_by_day.get(s.day_index, {}).get("heat_stress_idx", 0.0),
            "coldStressIdx": hydro_by_day.get(s.day_index, {}).get("cold_stress_idx", 0.0),
            "aerationStressIdx": hydro_by_day.get(s.day_index, {}).get("aeration_stress_idx", 0.0),
            "fertilityStressIdx": hydro_by_day.get(s.day_index, {}).get("fertility_stress_idx", 0.0),
            "wiltingIdx": hydro_by_day.get(s.day_index, {}).get("wilting_idx", 0.0),
            "senescencePct": hydro_by_day.get(s.day_index, {}).get("senescence_pct", 0.0),
            "dailyYieldEstimateTHa": hydro_by_day.get(s.day_index, {}).get("daily_yield_estimate_t_ha", 0.0),
            "biomassTHa": s.biomass_t_ha,
            "runoffMm": hydro_by_day.get(s.day_index, {}).get("runoff_mm", 0.0),
            "infiltrationMm": hydro_by_day.get(s.day_index, {}).get("infiltration_mm", 0.0),
            "drainageMm": hydro_by_day.get(s.day_index, {}).get("drainage_mm", 0.0),
            "soilTempC": hydro_by_day.get(s.day_index, {}).get("soil_temp_c"),
            "tMaxC": hydro_by_day.get(s.day_index, {}).get("t_max_c"),
            "tMinC": hydro_by_day.get(s.day_index, {}).get("t_min_c"),
            "availableWaterMm": hydro_by_day.get(s.day_index, {}).get("available_water_mm"),
            "weatherSource": hydro_by_day.get(s.day_index, {}).get("weather_source", "seasonal_climate_assumption"),
            "cropFailed": hydro_by_day.get(s.day_index, {}).get("crop_failed", False),
        }
        for s in states
    ]
    return data


@router.get("/simulations/{simulation_id}")
async def get_simulation_status(
    simulation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    sim = await db.scalar(
        select(CropSimulation).where(
            CropSimulation.id == simulation_id, CropSimulation.user_id == current_user.id
        )
    )
    if not sim:
        raise AgroTwinError(detail="Simulation not found.", status_code=404, code="NOT_FOUND")
    return _serialize_simulation(sim)


@router.get("/simulations/{simulation_id}/timeline")
async def get_simulation_timeline(
    simulation_id: uuid.UUID,
    limit: int = Query(default=200, ge=1, le=365),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    sim = await db.scalar(
        select(CropSimulation).where(
            CropSimulation.id == simulation_id, CropSimulation.user_id == current_user.id
        )
    )
    if not sim:
        raise AgroTwinError(detail="Simulation not found.", status_code=404, code="NOT_FOUND")
    states = (
        await db.scalars(
            select(SimulationDailyState)
            .where(SimulationDailyState.simulation_id == sim.id)
            .order_by(asc(SimulationDailyState.day_index))
            .limit(limit)
        )
    ).all()
    return {
        "simulation_id": str(sim.id),
        "status": sim.status,
        "count": len(states),
        "daily_states": [
            {
                "day_index": s.day_index,
                "sim_date": s.sim_date.isoformat(),
                "growth_stage": s.growth_stage,
                "gdd_cum": s.gdd_cum,
                "canopy_cover_pct": s.canopy_cover_pct,
                "lai": s.lai,
                "plant_height_m": s.plant_height_m,
                "root_depth_m": s.root_depth_m,
                "soil_moisture_top_pct": s.soil_moisture_top_pct,
                "soil_moisture_root_pct": s.soil_moisture_root_pct,
                "ponded_depth_mm": s.ponded_depth_mm,
                "et0_mm": s.et0_mm,
                "etc_mm": s.etc_mm,
                "irrigation_mm": s.irrigation_mm,
                "rain_mm": s.rain_mm,
                "water_stress_idx": s.water_stress_idx,
                "temp_stress_idx": s.temp_stress_idx,
                "biomass_t_ha": s.biomass_t_ha,
            }
            for s in states
        ],
    }


@router.get("/simulations/farm/{farm_id}")
async def list_farm_simulations(
    farm_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    await get_owned_farm(db, farm_id, current_user.id)
    rows = (
        await db.scalars(
            select(CropSimulation)
            .where(CropSimulation.farm_id == farm_id, CropSimulation.user_id == current_user.id)
            .order_by(desc(CropSimulation.created_at))
            .limit(25)
        )
    ).all()
    return [_serialize_simulation(r) for r in rows]
