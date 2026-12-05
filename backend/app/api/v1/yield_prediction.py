"""Academic Core Module #1: Multi-Crop Yield Prediction (Random Forest & XGBoost) + SHAP."""

import uuid
from datetime import date, timedelta
from typing import Any, Literal

import anyio
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.exceptions import AgroTwinError
from app.database.session import get_db
from app.gis.geometry import area_to_hectares
from app.ml.yield_model.predictor import predict_yield_with_explanation, read_yield_registry
from app.models.ml import YieldPrediction
from app.models.user import User
from app.services.farm_service import get_owned_farm
from app.weather.weather_service import fetch_historical_weather_span

router = APIRouter(prefix="/yield", tags=["Yield Prediction ML"])


class YieldPredictRequest(BaseModel):
    farm_id: uuid.UUID
    model: Literal["random_forest", "xgboost"] = "xgboost"


class DirectYieldPredictRequest(BaseModel):
    crop_type: Literal["rice", "wheat", "maize"]
    soil_type: Literal["clay", "loamy", "sandy", "unknown"] = "loamy"
    irrigation_method: str = "drip"
    fertilizer_level: str = "balanced_npk"
    latitude: float = 20.0
    longitude: float = 77.0
    land_area_value: float = 1.0
    land_area_unit: str = "hectares"
    water_supply_mm: float = 550.0
    sowing_date: date | None = None
    model: Literal["random_forest", "xgboost"] = "xgboost"


@router.get("/models/metrics")
async def get_yield_model_metrics() -> dict[str, Any]:
    """Return actual cross-validated MAE/RMSE/R² metrics from trained artifact registry."""
    registry = read_yield_registry()
    if not registry:
        return {
            "trained": False,
            "supported_crops": ["rice", "wheat", "maize"],
            "models": {},
            "message": "No yield ML artifacts found in trained_models/yield/. Run trainer on real CSV dataset.",
        }
    return {
        "trained": True,
        "trained_at": registry.get("trained_at"),
        "dataset_file": registry.get("dataset_file"),
        "dataset_rows": registry.get("dataset_rows"),
        "crops_present": registry.get("crops_present"),
        "models": registry.get("models", {}),
    }


@router.post("/predict")
async def predict_yield(
    payload: YieldPredictRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    farm = await get_owned_farm(db, payload.farm_id, current_user.id)
    obs = await fetch_historical_weather_span(
        farm.latitude,
        farm.longitude,
        farm.sowing_date,
        min(date.today() - timedelta(days=2), farm.sowing_date + timedelta(days=120)),
    )

    if obs:
        season_rain = round(sum(d["rain_mm"] for d in obs), 2)
        season_temp = round(
            sum(0.5 * (d["t_max_c"] + d["t_min_c"]) for d in obs) / len(obs), 2
        )
    else:
        season_rain = 450.0
        season_temp = max(29.0 - 0.35 * abs(farm.latitude), 12.0)

    feature_vector = {
        "crop_type": farm.crop_type,
        "soil_type": farm.soil_type,
        "irrigation_method": farm.irrigation_method,
        "fertilizer_level": farm.fertilizer_level,
        "latitude": float(farm.latitude),
        "area_hectares": float(farm.area_hectares),
        "season_rain_mm": season_rain,
        "season_mean_temp_c": season_temp,
        "water_supply_mm": float(farm.water_supply_mm),
    }

    result = await anyio.to_thread.run_sync(
        predict_yield_with_explanation,
        payload.model,
        feature_vector,
        float(farm.area_hectares),
    )

    record = YieldPrediction(
        farm_id=farm.id,
        user_id=current_user.id,
        model_type=payload.model,
        model_version=result["model_version"],
        feature_vector_json=feature_vector,
        predicted_yield_t_ha=result["predicted_yield_t_ha"],
        total_production_tonnes=result["total_production_tonnes"],
        confidence_low_t_ha=result["confidence_low_t_ha"],
        confidence_high_t_ha=result["confidence_high_t_ha"],
        validation_metrics_json=result["validation_metrics"],
        shap_values_json={"factors": result["shap_factors"]},
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)

    return {
        "prediction_id": str(record.id),
        "farm_id": str(farm.id),
        "crop_type": farm.crop_type,
        # Frontend YieldPredictionResponse TypeScript contract fields
        "modelName": payload.model,
        "modelVersion": result["model_version"],
        "crop": farm.crop_type,
        "estimatedYieldKgPerHa": round(result["predicted_yield_t_ha"] * 1000.0, 1),
        "estimatedTotalProductionKg": round(result["total_production_tonnes"] * 1000.0, 1),
        "uncertaintyRangeKgPerHa": [
            round(result["confidence_low_t_ha"] * 1000.0, 1),
            round(result["confidence_high_t_ha"] * 1000.0, 1),
        ],
        "shapFactors": [
            {"feature": f["feature"], "impact": f["impact_t_ha"]}
            for f in result["shap_factors"]
        ],
        "generatedAt": record.created_at.isoformat(),
        "source": "ml_backend",
        **result,
        "created_at": record.created_at,
    }


@router.post("/predict-preview")
async def predict_yield_preview(
    payload: DirectYieldPredictRequest,
    _current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Run trained RF/XGBoost model inference from direct farmer parameters when a farm is not yet persisted."""
    area_ha = area_to_hectares(payload.land_area_value, payload.land_area_unit)
    start_d = payload.sowing_date or (date.today() - timedelta(days=90))
    obs = await fetch_historical_weather_span(
        payload.latitude,
        payload.longitude,
        start_d,
        min(date.today() - timedelta(days=2), start_d + timedelta(days=120)),
    )
    if obs:
        season_rain = round(sum(d["rain_mm"] for d in obs), 2)
        season_temp = round(sum(0.5 * (d["t_max_c"] + d["t_min_c"]) for d in obs) / len(obs), 2)
    else:
        season_rain = 450.0
        season_temp = max(29.0 - 0.35 * abs(payload.latitude), 12.0)

    feature_vector = {
        "crop_type": payload.crop_type,
        "soil_type": payload.soil_type,
        "irrigation_method": payload.irrigation_method,
        "fertilizer_level": payload.fertilizer_level,
        "latitude": float(payload.latitude),
        "area_hectares": float(area_ha),
        "season_rain_mm": season_rain,
        "season_mean_temp_c": season_temp,
        "water_supply_mm": float(payload.water_supply_mm),
    }

    result = await anyio.to_thread.run_sync(
        predict_yield_with_explanation,
        payload.model,
        feature_vector,
        float(area_ha),
    )

    return {
        "crop_type": payload.crop_type,
        "modelName": payload.model,
        "modelVersion": result["model_version"],
        "crop": payload.crop_type,
        "estimatedYieldKgPerHa": round(result["predicted_yield_t_ha"] * 1000.0, 1),
        "estimatedTotalProductionKg": round(result["total_production_tonnes"] * 1000.0, 1),
        "uncertaintyRangeKgPerHa": [
            round(result["confidence_low_t_ha"] * 1000.0, 1),
            round(result["confidence_high_t_ha"] * 1000.0, 1),
        ],
        "shapFactors": [
            {"feature": f["feature"], "impact": f["impact_t_ha"]}
            for f in result["shap_factors"]
        ],
        "generatedAt": date.today().isoformat(),
        "source": "ml_backend",
        **result,
    }


@router.get("/history/{farm_id}")
async def list_yield_history(
    farm_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    await get_owned_farm(db, farm_id, current_user.id)
    rows = (
        await db.scalars(
            select(YieldPrediction)
            .where(YieldPrediction.farm_id == farm_id, YieldPrediction.user_id == current_user.id)
            .order_by(desc(YieldPrediction.created_at))
            .limit(30)
        )
    ).all()
    return [
        {
            "prediction_id": str(r.id),
            "model_type": r.model_type,
            "model_version": r.model_version,
            "predicted_yield_t_ha": r.predicted_yield_t_ha,
            "total_production_tonnes": r.total_production_tonnes,
            "confidence_low_t_ha": r.confidence_low_t_ha,
            "confidence_high_t_ha": r.confidence_high_t_ha,
            "validation_metrics": r.validation_metrics_json,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.get("/{prediction_id}/explanation")
async def get_yield_explanation(
    prediction_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    row = await db.scalar(
        select(YieldPrediction).where(
            YieldPrediction.id == prediction_id, YieldPrediction.user_id == current_user.id
        )
    )
    if not row:
        raise AgroTwinError(detail="Yield prediction record not found.", status_code=404, code="NOT_FOUND")
    return {
        "prediction_id": str(row.id),
        "model_type": row.model_type,
        "features": row.feature_vector_json,
        "shap_factors": row.shap_values_json.get("factors", []),
    }
