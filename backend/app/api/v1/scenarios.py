"""Scenario Lab what-if comparison endpoints."""

import uuid
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.exceptions import AgroTwinError
from app.database.session import get_db
from app.models.simulation import CropSimulation, Scenario
from app.models.user import User
from app.services.farm_service import get_owned_farm
from app.api.v1.simulations import _launch_simulation

router = APIRouter(prefix="/scenarios", tags=["Scenario Lab"])


class ScenarioOverridesDTO(BaseModel):
    crop_type: Literal["rice", "wheat", "maize"] | None = None
    soil_type: Literal["clay", "loamy", "sandy", "unknown"] | None = None
    irrigation_method: (
        Literal["flood", "drip", "sprinkler", "furrow", "rainfed", "alternate_wetting_drying"]
        | None
    ) = None
    water_supply_mm: float | None = Field(default=None, ge=0.0, le=5000.0)
    irrigation_frequency: str | None = None
    fertilizer_level: Literal["low", "standard", "high"] | None = None
    sowing_date: date | None = None


class ScenarioCreateRequest(BaseModel):
    farm_id: uuid.UUID
    name: str = Field(min_length=2, max_length=140)
    overrides: ScenarioOverridesDTO


def _compute_deltas(base_sum: dict[str, Any], alt_sum: dict[str, Any]) -> dict[str, Any]:
    base_y = float(base_sum.get("estimated_yield_t_ha", 0.0))
    alt_y = float(alt_sum.get("estimated_yield_t_ha", 0.0))
    base_w = float(base_sum.get("total_effective_irrigation_mm", 0.0))
    alt_w = float(alt_sum.get("total_effective_irrigation_mm", 0.0))
    base_wp = float(base_sum.get("water_productivity_kg_m3", 0.0))
    alt_wp = float(alt_sum.get("water_productivity_kg_m3", 0.0))
    return {
        "yield_delta_t_ha": round(alt_y - base_y, 2),
        "yield_delta_pct": round(((alt_y - base_y) / max(base_y, 0.1)) * 100.0, 1),
        "water_saved_mm": round(base_w - alt_w, 1),
        "water_productivity_delta_kg_m3": round(alt_wp - base_wp, 3),
        "stress_days_delta": int(alt_sum.get("water_stress_days", 0))
        - int(base_sum.get("water_stress_days", 0)),
    }


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_and_run_scenario(
    payload: ScenarioCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    farm = await get_owned_farm(db, payload.farm_id, current_user.id)

    baseline = await db.scalar(
        select(CropSimulation)
        .where(CropSimulation.farm_id == farm.id, CropSimulation.status == "completed")
        .order_by(desc(CropSimulation.completed_at))
    )
    if not baseline:
        baseline = await _launch_simulation(db, farm.id, current_user.id, prefer_async=False)

    overrides_dict = payload.overrides.model_dump(exclude_none=True, mode="json")
    # Convert sowing_date back for simulation runner if provided
    runner_overrides = payload.overrides.model_dump(exclude_none=True)
    scenario_sim = await _launch_simulation(
        db, farm.id, current_user.id, prefer_async=False, overrides=runner_overrides
    )

    delta = _compute_deltas(baseline.summary_json or {}, scenario_sim.summary_json or {})
    scenario = Scenario(
        farm_id=farm.id,
        user_id=current_user.id,
        name=payload.name.strip(),
        baseline_simulation_id=baseline.id,
        scenario_simulation_id=scenario_sim.id,
        overrides_json=overrides_dict,
        comparison_delta_json=delta,
    )
    db.add(scenario)
    await db.commit()
    await db.refresh(scenario)

    return {
        "id": str(scenario.id),
        "farm_id": str(scenario.farm_id),
        "name": scenario.name,
        "overrides": scenario.overrides_json,
        "baseline_summary": baseline.summary_json,
        "scenario_summary": scenario_sim.summary_json,
        "deltas": scenario.comparison_delta_json,
        "created_at": scenario.created_at,
    }


@router.get("/farm/{farm_id}")
async def list_farm_scenarios(
    farm_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    await get_owned_farm(db, farm_id, current_user.id)
    rows = (
        await db.scalars(
            select(Scenario)
            .where(Scenario.farm_id == farm_id, Scenario.user_id == current_user.id)
            .order_by(desc(Scenario.created_at))
        )
    ).all()
    return [
        {
            "id": str(s.id),
            "farm_id": str(s.farm_id),
            "name": s.name,
            "overrides": s.overrides_json,
            "deltas": s.comparison_delta_json,
            "created_at": s.created_at,
        }
        for s in rows
    ]


@router.post("/{scenario_id}/compare")
async def get_scenario_comparison(
    scenario_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    scenario = await db.scalar(
        select(Scenario).where(Scenario.id == scenario_id, Scenario.user_id == current_user.id)
    )
    if not scenario:
        raise AgroTwinError(detail="Scenario not found.", status_code=404, code="NOT_FOUND")
    base = await db.scalar(
        select(CropSimulation).where(CropSimulation.id == scenario.baseline_simulation_id)
    )
    alt = await db.scalar(
        select(CropSimulation).where(CropSimulation.id == scenario.scenario_simulation_id)
    )
    return {
        "id": str(scenario.id),
        "name": scenario.name,
        "overrides": scenario.overrides_json,
        "baseline_summary": base.summary_json if base else None,
        "scenario_summary": alt.summary_json if alt else None,
        "deltas": scenario.comparison_delta_json,
    }
