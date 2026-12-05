"""Simulation persistence and Celery background task execution."""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import anyio
from sqlalchemy import select

from app.database.session import SyncSessionLocal
from app.models.farm import Farm
from app.models.simulation import CropSimulation, SimulationDailyState
from app.simulation.engine import SimulationInputs, run_crop_simulation
from app.tasks.celery_app import celery_app


def execute_simulation_sync(
    simulation_id: str,
    observed_weather: list[dict[str, Any]] | None = None,
    overrides: dict[str, Any] | None = None,
) -> str:
    """Run crop simulation and persist daily state rows to database."""
    sim_uuid = uuid.UUID(simulation_id)
    with SyncSessionLocal() as db:
        sim = db.scalar(select(CropSimulation).where(CropSimulation.id == sim_uuid))
        if not sim:
            return "not_found"

        farm = db.scalar(select(Farm).where(Farm.id == sim.farm_id))
        if not farm:
            sim.status = "failed"
            sim.error_message = "Associated farm not found."
            db.commit()
            return "failed"

        sim.status = "running"
        sim.started_at = datetime.now(timezone.utc)
        sim.progress_pct = 20
        db.commit()

        try:
            ovr = overrides or {}
            inputs = SimulationInputs(
                crop_type=ovr.get("crop_type", farm.crop_type),
                crop_variety=ovr.get("crop_variety", farm.crop_variety),
                sowing_date=ovr.get("sowing_date", farm.sowing_date),
                latitude=farm.latitude,
                elevation_m=farm.elevation_m,
                area_hectares=farm.area_hectares,
                soil_type=ovr.get("soil_type", farm.soil_type),
                irrigation_method=ovr.get("irrigation_method", farm.irrigation_method),
                water_supply_mm=float(ovr.get("water_supply_mm", farm.water_supply_mm)),
                irrigation_frequency=ovr.get("irrigation_frequency", farm.irrigation_frequency),
                initial_soil_moisture_pct=float(
                    ovr.get("initial_soil_moisture_pct", farm.initial_soil_moisture_pct)
                ),
                fertilizer_level=ovr.get("fertilizer_level", farm.fertilizer_level),
                scientific_params=farm.scientific_params_json,
            )

            result = run_crop_simulation(inputs, observed_weather=observed_weather)
            sim.engine = result["engine"]
            sim.growth_stage_current = result["growth_stage_current"]
            sim.days_after_sowing = result["days_after_sowing"]
            sim.summary_json = result["summary"]
            sim.scene_state_json = result["scene_state"]
            sim.progress_pct = 100
            sim.status = "completed"
            sim.completed_at = datetime.now(timezone.utc)

            daily_objs = [
                SimulationDailyState(simulation_id=sim.id, **row)
                for row in result["daily_states"]
            ]
            db.add_all(daily_objs)
            db.commit()
            return "completed"
        except Exception as exc:
            sim.status = "failed"
            sim.error_message = str(exc)
            db.commit()
            return "failed"


@celery_app.task(name="agrotwin.run_crop_simulation")
def celery_run_crop_simulation(
    simulation_id: str,
    observed_weather: list[dict[str, Any]] | None = None,
    overrides: dict[str, Any] | None = None,
) -> str:
    return execute_simulation_sync(simulation_id, observed_weather, overrides)


async def run_simulation_inline_async(
    simulation_id: str,
    observed_weather: list[dict[str, Any]] | None = None,
    overrides: dict[str, Any] | None = None,
) -> str:
    return await anyio.to_thread.run_sync(
        execute_simulation_sync, simulation_id, observed_weather, overrides
    )
