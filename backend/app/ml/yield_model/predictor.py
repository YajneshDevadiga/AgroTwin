"""Yield prediction inference and SHAP feature-attribution service."""

import json
from typing import Any

import joblib
import numpy as np
import pandas as pd

from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError
from app.ml.yield_model.trainer import CATEGORICAL_FEATURES, NUMERIC_FEATURES


def read_yield_registry() -> dict[str, Any] | None:
    registry_path = get_settings().YIELD_MODEL_DIR / "registry.json"
    if not registry_path.exists():
        return None
    return json.loads(registry_path.read_text(encoding="utf-8"))


def predict_yield_with_explanation(
    model_type: str,
    features: dict[str, Any],
    area_hectares: float,
) -> dict[str, Any]:
    """Run Random Forest or XGBoost yield inference using verified trained artifacts."""
    registry = read_yield_registry()
    if not registry or model_type not in registry.get("models", {}):
        raise AgroTwinError(
            detail=(
                f"Trained yield model '{model_type}' is not available. "
                "Place validated Rice/Wheat/Maize CSV records in backend/datasets/yield/ and train "
                "via `python -m app.ml.yield_model.trainer --csv ...`."
            ),
            status_code=503,
            code="YIELD_MODEL_NOT_TRAINED",
        )

    model_info = registry["models"][model_type]
    artifact_path = get_settings().YIELD_MODEL_DIR / model_info["artifact"]
    if not artifact_path.exists():
        raise AgroTwinError(
            detail=f"Model artifact missing at '{artifact_path.name}'. Retrain yield models.",
            status_code=503,
            code="YIELD_ARTIFACT_MISSING",
        )

    pipe = joblib.load(artifact_path)
    row_df = pd.DataFrame([features])[CATEGORICAL_FEATURES + NUMERIC_FEATURES]
    pred_t_ha = float(pipe.predict(row_df)[0])
    pred_t_ha = round(max(pred_t_ha, 0.1), 3)

    metrics = model_info["metrics"]
    half_width = float(metrics.get("residual_interval_half_width", 0.5))
    conf_low = round(max(pred_t_ha - half_width, 0.1), 3)
    conf_high = round(pred_t_ha + half_width, 3)

    shap_factors = _compute_feature_attribution(pipe, row_df, features)

    return {
        "model_type": model_type,
        "model_version": model_info["version"],
        "predicted_yield_t_ha": pred_t_ha,
        "total_production_tonnes": round(pred_t_ha * area_hectares, 2),
        "confidence_low_t_ha": conf_low,
        "confidence_high_t_ha": conf_high,
        "validation_metrics": {
            "mae": metrics["mae"],
            "rmse": metrics["rmse"],
            "r2": metrics["r2"],
            "dataset_rows": registry.get("dataset_rows"),
            "trained_at": registry.get("trained_at"),
        },
        "shap_factors": shap_factors,
    }


def _compute_feature_attribution(
    pipe: Any, row_df: pd.DataFrame, raw_features: dict[str, Any]
) -> list[dict[str, Any]]:
    """Compute true SHAP values when `shap` is installed, or single-feature sensitivity deltas."""
    prep = pipe.named_steps["prep"]
    estimator = pipe.named_steps["model"]
    transformed = prep.transform(row_df)
    feature_names = list(prep.get_feature_names_out())

    try:
        import shap

        explainer = shap.TreeExplainer(estimator)
        sv = explainer.shap_values(transformed)
        arr = np.asarray(sv)[0]
        grouped: dict[str, float] = {}
        for name, val in zip(feature_names, arr):
            base_name = name.split("__", 1)[-1].split("_", 1)[0]
            if base_name in {"crop", "soil", "irrigation", "fertilizer"}:
                key_map = {
                    "crop": "crop_type",
                    "soil": "soil_type",
                    "irrigation": "irrigation_method",
                    "fertilizer": "fertilizer_level",
                }
                base_name = key_map[base_name]
            else:
                base_name = name.split("__", 1)[-1]
            grouped[base_name] = grouped.get(base_name, 0.0) + float(val)
        return [
            {
                "feature": k,
                "value": raw_features.get(k),
                "impact_t_ha": round(v, 4),
                "direction": "positive" if v >= 0 else "negative",
            }
            for k, v in sorted(grouped.items(), key=lambda kv: abs(kv[1]), reverse=True)
        ]
    except Exception:
        # True Leave-One-Feature-Perturbed sensitivity against the trained model baseline
        base_pred = float(pipe.predict(row_df)[0])
        neutral_defaults = {
            "season_rain_mm": 600.0,
            "season_mean_temp_c": 25.0,
            "water_supply_mm": 500.0,
            "latitude": 23.0,
            "area_hectares": 2.0,
            "soil_type": "loamy",
            "irrigation_method": "drip",
            "fertilizer_level": "standard",
        }
        items: list[dict[str, Any]] = []
        for col, ref_val in neutral_defaults.items():
            perturbed = row_df.copy()
            perturbed[col] = ref_val
            delta = base_pred - float(pipe.predict(perturbed)[0])
            items.append(
                {
                    "feature": col,
                    "value": raw_features.get(col),
                    "impact_t_ha": round(delta, 4),
                    "direction": "positive" if delta >= 0 else "negative",
                }
            )
        items.sort(key=lambda x: abs(x["impact_t_ha"]), reverse=True)
        return items
