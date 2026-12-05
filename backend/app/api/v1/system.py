"""Health, readiness, and truthful backend capability discovery endpoints."""

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.config.settings import get_settings
from app.database.session import check_database_health

router = APIRouter(tags=["System"])


def _check_redis() -> bool:
    settings = get_settings()
    try:
        import redis

        client = redis.from_url(settings.REDIS_URL, socket_connect_timeout=0.5, socket_timeout=0.5)
        return bool(client.ping())
    except Exception:
        return False


def _has_aquacrop() -> bool:
    try:
        import aquacrop  # noqa: F401

        return True
    except Exception:
        return False


@router.get("/health")
async def health() -> dict[str, str]:
    settings = get_settings()
    return {"status": "ok", "service": settings.APP_NAME, "environment": settings.APP_ENV}


@router.get("/ready")
async def ready():
    db_status = await check_database_health()
    redis_ok = _check_redis()
    if not db_status["connected"]:
        return JSONResponse(
            status_code=503,
            content={"status": "degraded", "database": db_status, "redis": redis_ok},
        )
    return {"status": "ready", "database": db_status, "redis": redis_ok}


@router.get("/system/capabilities")
async def system_capabilities() -> dict:
    settings = get_settings()
    db_status = await check_database_health()
    yield_artifacts = (settings.YIELD_MODEL_DIR / "registry.json").exists()
    disease_artifacts = (settings.DISEASE_MODEL_DIR / "registry.json").exists()

    return {
        "supported_crops": ["rice", "wheat", "maize"],
        "excluded_scopes": [
            "satellite_imagery",
            "market_price_prediction",
            "automated_irrigation_hardware_control",
            "mandatory_iot_drone_sensors",
        ],
        "academic_core_modules": {
            "yield_prediction": {
                "enabled": True,
                "trained_models_available": yield_artifacts,
                "models": ["random_forest", "xgboost"],
            },
            "leaf_disease_detection": {
                "enabled": True,
                "trained_model_available": disease_artifacts,
                "architecture": "MobileNetV2",
            },
        },
        "platform_extensions": {
            "crop_simulation": {
                "enabled": True,
                "aquacrop_ospy_installed": _has_aquacrop(),
                "fallback_engine": "fao56_daily_water_balance",
            },
            "worldwide_gis": {"enabled": True, "postgis_active": bool(db_status.get("postgis"))},
            "weather_intelligence": {"enabled": True, "provider": "open-meteo"},
            "ai_assistant": {
                "enabled": True,
                "llm_provider": settings.LLM_PROVIDER,
                "llm_configured": (
                    (settings.LLM_PROVIDER == "gemini" and bool(settings.GEMINI_API_KEY))
                    or (settings.LLM_PROVIDER == "openai" and bool(settings.OPENAI_API_KEY))
                ),
            },
            "google_oauth_enabled": settings.google_oauth_enabled,
            "smtp_configured": bool(settings.SMTP_HOST),
        },
    }
