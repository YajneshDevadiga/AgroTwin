"""Reproducible Multi-Crop Yield Prediction training pipeline (Random Forest & XGBoost).

Usage:
    python -m app.ml.yield_model.trainer --csv ./datasets/yield/crop_yield_records.csv

Expected CSV columns:
    crop_type, soil_type, irrigation_method, latitude, area_hectares,
    season_rain_mm, season_mean_temp_c, water_supply_mm, fertilizer_level, observed_yield_t_ha
"""

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import KFold, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from app.config.settings import get_settings

REQUIRED_COLUMNS = [
    "crop_type",
    "soil_type",
    "irrigation_method",
    "latitude",
    "area_hectares",
    "season_rain_mm",
    "season_mean_temp_c",
    "water_supply_mm",
    "fertilizer_level",
    "observed_yield_t_ha",
]

CATEGORICAL_FEATURES = ["crop_type", "soil_type", "irrigation_method", "fertilizer_level"]
NUMERIC_FEATURES = [
    "latitude",
    "area_hectares",
    "season_rain_mm",
    "season_mean_temp_c",
    "water_supply_mm",
]
SUPPORTED_CROPS = {"rice", "wheat", "maize"}


def _build_preprocessor() -> ColumnTransformer:
    return ColumnTransformer(
        transformers=[
            ("cat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_FEATURES),
            ("num", StandardScaler(), NUMERIC_FEATURES),
        ]
    )


def train_yield_models(csv_path: Path, output_dir: Path | None = None) -> dict:
    """Train Random Forest & XGBoost pipelines on verified tabular CSV records."""
    if not csv_path.exists():
        raise FileNotFoundError(
            f"Yield training dataset not found at '{csv_path}'. "
            "Place validated Rice/Wheat/Maize tabular records there before training."
        )

    df = pd.read_csv(csv_path)
    missing_cols = [c for c in REQUIRED_COLUMNS if c not in df.columns]
    if missing_cols:
        raise ValueError(f"Yield CSV is missing required columns: {missing_cols}")

    df = df.dropna(subset=REQUIRED_COLUMNS).copy()
    df["crop_type"] = df["crop_type"].astype(str).str.strip().str.lower()
    df = df[df["crop_type"].isin(SUPPORTED_CROPS)]
    if len(df) < 30:
        raise ValueError(
            f"Insufficient valid rows ({len(df)}) for Rice/Wheat/Maize training (minimum 30)."
        )

    X = df[CATEGORICAL_FEATURES + NUMERIC_FEATURES]
    y = df["observed_yield_t_ha"].astype(float).to_numpy()

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42
    )

    out = output_dir or get_settings().YIELD_MODEL_DIR
    out.mkdir(parents=True, exist_ok=True)

    estimators = {
        "random_forest": RandomForestRegressor(
            n_estimators=250, max_depth=14, min_samples_leaf=2, random_state=42, n_jobs=-1
        )
    }

    try:
        from xgboost import XGBRegressor

        estimators["xgboost"] = XGBRegressor(
            n_estimators=250,
            max_depth=6,
            learning_rate=0.06,
            subsample=0.85,
            colsample_bytree=0.85,
            random_state=42,
        )
    except ImportError:
        from sklearn.ensemble import HistGradientBoostingRegressor

        estimators["xgboost"] = HistGradientBoostingRegressor(max_iter=200, random_state=42)

    registry: dict = {
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset_file": csv_path.name,
        "dataset_rows": int(len(df)),
        "crops_present": sorted(df["crop_type"].unique().tolist()),
        "models": {},
    }

    kf = KFold(n_splits=min(5, len(X_train)), shuffle=True, random_state=42)

    for model_key, estimator in estimators.items():
        pipe = Pipeline([("prep", _build_preprocessor()), ("model", estimator)])
        pipe.fit(X_train, y_train)
        preds = pipe.predict(X_test)
        residuals = np.abs(y_test - preds)
        residual_std = float(np.std(residuals))

        cv_rmses: list[float] = []
        for tr_idx, va_idx in kf.split(X_train):
            cv_pipe = Pipeline([("prep", _build_preprocessor()), ("model", estimator)])
            cv_pipe.fit(X_train.iloc[tr_idx], y_train[tr_idx])
            va_preds = cv_pipe.predict(X_train.iloc[va_idx])
            cv_rmses.append(float(root_mean_squared_error(y_train[va_idx], va_preds)))

        artifact_name = f"{model_key}_pipeline.joblib"
        joblib.dump(pipe, out / artifact_name)

        registry["models"][model_key] = {
            "artifact": artifact_name,
            "version": f"1.0.0-{model_key}",
            "estimator_class": estimator.__class__.__name__,
            "metrics": {
                "mae": round(float(mean_absolute_error(y_test, preds)), 4),
                "rmse": round(float(root_mean_squared_error(y_test, preds)), 4),
                "r2": round(float(r2_score(y_test, preds)), 4),
                "cv_rmse_mean": round(float(np.mean(cv_rmses)), 4),
                "residual_interval_half_width": round(1.645 * max(residual_std, 0.15), 4),
            },
        }

    (out / "registry.json").write_text(json.dumps(registry, indent=2), encoding="utf-8")
    return registry


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train AgroTwin Yield ML Models")
    parser.add_argument("--csv", required=True, help="Path to validated CSV yield dataset")
    args = parser.parse_args()
    summary = train_yield_models(Path(args.csv))
    print(json.dumps(summary, indent=2))
