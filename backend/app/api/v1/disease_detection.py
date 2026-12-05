"""Hybrid AI Plant Disease Detection API router: multi-image analysis, RAG KB, follow-up chat, history & PDF."""

import uuid
from datetime import date
from pathlib import Path
from typing import Any

import anyio
from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError
from app.database.session import get_db
from app.ml.disease_model.disease_report_pdf import build_disease_report_pdf
from app.ml.disease_model.hybrid_engine import (
    _RETRIEVER,
    answer_disease_followup,
    run_hybrid_disease_analysis,
)
from app.ml.disease_model.knowledge_base import DISEASE_KNOWLEDGE_ENTRIES, VERIFIED_SOURCES
from app.ml.disease_model.predictor import read_disease_registry
from app.ml.disease_model.trainer import SUPPORTED_DISEASE_CLASSES
from app.models.farm import Farm
from app.models.ml import DiseaseScan
from app.models.user import User
from app.weather.weather_service import get_weather_bundle

router = APIRouter(prefix="/disease", tags=["AI Plant Disease Detection"])


class DiseaseFollowupRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1200)
    language: str = Field(default="en", max_length=16)


@router.get("/capabilities")
async def get_disease_engine_capabilities() -> dict[str, Any]:
    """Report live readiness of Local MobileNetV2 CNN, Online Vision AI, and RAG knowledge base."""
    settings = get_settings()
    cnn_reg = read_disease_registry()
    provider = settings.effective_disease_ai_provider
    has_key = bool(settings.effective_disease_ai_key)
    online_ready = settings.ENABLE_ONLINE_VISION and provider != "disabled" and has_key

    setup_hint = None
    if not online_ready and not cnn_reg:
        setup_hint = (
            "Configure Gemini Vision (free tier via Google AI Studio), OpenAI Vision, or Kindwise crop.health "
            "by setting DISEASE_AI_PROVIDER=gemini and DISEASE_AI_API_KEY=<your_key> in backend/.env, "
            "or train local MobileNetV2 weights via `python -m app.ml.disease_model.trainer`."
        )

    return {
        "supported_crops": ["rice", "wheat", "maize"],
        "analysis_modes": ["hybrid", "online_ai", "local_cnn"],
        "default_mode": settings.DISEASE_ANALYSIS_MODE,
        "local_cnn": {
            "enabled": settings.ENABLE_LOCAL_CNN,
            "trained_weights_available": cnn_reg is not None,
            "architecture": "MobileNetV2",
            "registry": cnn_reg,
        },
        "online_vision": {
            "enabled": settings.ENABLE_ONLINE_VISION,
            "provider": provider,
            "model": settings.DISEASE_AI_MODEL,
            "configured_and_ready": online_ready,
        },
        "knowledge_base": {
            "enabled": settings.ENABLE_KNOWLEDGE_RETRIEVAL,
            "documented_conditions": len(DISEASE_KNOWLEDGE_ENTRIES),
            "verified_sources": list(VERIFIED_SOURCES.values()),
        },
        "setup_instructions": setup_hint,
    }


@router.get("/supported-classes")
async def get_supported_classes() -> dict[str, Any]:
    caps = await get_disease_engine_capabilities()
    return {
        "supported_crops": ["rice", "wheat", "maize"],
        "cnn_reference_classes": SUPPORTED_DISEASE_CLASSES,
        "documented_knowledge_entries": [
            {"id": e["id"], "name": e["name"], "crop": e["crop"], "category": e["category"]}
            for e in DISEASE_KNOWLEDGE_ENTRIES
        ],
        "capabilities": caps,
    }


@router.get("/knowledge")
async def search_disease_knowledge(
    q: str = Query(default="", max_length=160),
    crop: str | None = Query(default=None),
) -> dict[str, Any]:
    if not q.strip():
        entries = [
            e
            for e in DISEASE_KNOWLEDGE_ENTRIES
            if not crop or e["crop"] in {crop.strip().lower(), "all"}
        ]
        return {"count": len(entries), "entries": entries}
    hits = _RETRIEVER.retrieve(crop=crop, query_text=q, top_k=6)
    return {"query": q, "count": len(hits), "entries": hits}


async def _gather_farm_env_context(
    db: AsyncSession, farm_id: uuid.UUID | None, user_id: uuid.UUID
) -> dict[str, Any] | None:
    if not farm_id:
        return None
    farm = await db.scalar(
        select(Farm).where(Farm.id == farm_id, Farm.user_id == user_id, Farm.is_deleted.is_(False))
    )
    if not farm:
        return None

    ctx: dict[str, Any] = {
        "farm_name": farm.name,
        "country": farm.country,
        "crop_type": farm.crop_type,
        "crop_variety": farm.crop_variety,
        "soil_type": farm.soil_type,
        "irrigation_method": farm.irrigation_method,
        "water_supply_mm": farm.water_supply_mm,
        "initial_soil_moisture_pct": farm.initial_soil_moisture_pct,
        "sowing_date": farm.sowing_date.isoformat(),
        "days_since_sowing": max(1, (date.today() - farm.sowing_date).days),
    }
    try:
        wx = await get_weather_bundle(db, farm.latitude, farm.longitude, farm.elevation_m)
        ctx["temperature_c"] = wx["current"].get("temperature")
        ctx["humidity_pct"] = wx["current"].get("humidity")
        ctx["rain_7d_mm"] = wx["summary"].get("rainfall_next_7d_mm")
    except Exception:
        pass
    return ctx


@router.post("/predict")
@router.post("/analyze")
async def predict_plant_disease(
    crop: str = Form(default="auto"),
    farm_id: str | None = Form(default=None),
    analysis_mode: str = Form(default="hybrid"),
    language: str = Form(default="en"),
    plant_parts: list[str] = Form(default=[]),
    image: UploadFile | None = File(default=None),
    images: list[UploadFile] = File(default=[]),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Analyze single or multiple crop plant images using Hybrid AI (Vision AI + Local CNN + RAG)."""
    parsed_farm_id: uuid.UUID | None = None
    if farm_id and farm_id.strip():
        try:
            parsed_farm_id = uuid.UUID(farm_id.strip())
        except ValueError:
            # Demo or client-only parcel IDs (e.g. 'demo-farm-1') are valid UI contexts, not DB foreign keys
            parsed_farm_id = None

    all_files: list[UploadFile] = []
    if image is not None:
        all_files.append(image)
    if images:
        all_files.extend(images)
    if not all_files:
        raise AgroTwinError(
            detail="Please select at least one plant photograph (JPEG, PNG, or WEBP).",
            status_code=422,
            code="NO_IMAGES_UPLOADED",
        )

    uploaded_payloads: list[tuple[bytes, str | None, str, str]] = []
    for idx, f in enumerate(all_files[:5]):
        raw = await f.read()
        hint = plant_parts[idx] if idx < len(plant_parts) else "leaf"
        uploaded_payloads.append((raw, f.content_type, f.filename or f"plant_{idx}.jpg", hint))

    farm_ctx = await _gather_farm_env_context(db, parsed_farm_id, current_user.id)

    result = await anyio.to_thread.run_sync(
        run_hybrid_disease_analysis,
        uploaded_payloads,
        crop,
        analysis_mode,
        language,
        farm_ctx,
    )

    image_path = result.pop("_image_path", "")
    gradcam_path = result.pop("_gradcam_path", None)

    scan = DiseaseScan(
        id=uuid.UUID(result["scan_id"]),
        farm_id=parsed_farm_id,
        user_id=current_user.id,
        crop_type=result["crop"],
        image_path=image_path,
        gradcam_path=gradcam_path,
        predicted_class=result["suspected_disease"],
        confidence_score=float(result["confidence"]),
        is_uncertain=bool(result["uncertainty_status"]),
        top_probabilities_json={"top": result.get("top_probabilities", [])},
        model_version=result["model_version"],
        advisory_json=result,
    )
    db.add(scan)
    await db.commit()
    return result


@router.get("/history")
async def list_disease_history(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        await db.scalars(
            select(DiseaseScan)
            .where(DiseaseScan.user_id == current_user.id)
            .order_by(desc(DiseaseScan.created_at))
            .limit(40)
        )
    ).all()
    items: list[dict[str, Any]] = []
    for r in rows:
        adv = r.advisory_json if isinstance(r.advisory_json, dict) else {}
        items.append(
            {
                "scan_id": str(r.id),
                "farm_id": str(r.farm_id) if r.farm_id else None,
                "crop": adv.get("crop_name") or r.crop_type,
                "predictedClass": adv.get("suspected_disease") or r.predicted_class,
                "predicted_class": r.predicted_class,
                "confidence": r.confidence_score,
                "qualitative_uncertainty": adv.get("qualitative_uncertainty"),
                "analysis_engine": adv.get("analysis_engine") or r.model_version,
                "gradcam_url": f"/api/v1/disease/{r.id}/gradcam" if r.gradcam_path else None,
                "report_url": f"/api/v1/disease/{r.id}/report",
                "analyzedAt": r.created_at.isoformat(),
                "full_result": adv,
            }
        )
    return items


@router.delete("/{scan_id}")
async def delete_disease_scan(
    scan_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    scan = await db.scalar(
        select(DiseaseScan).where(DiseaseScan.id == scan_id, DiseaseScan.user_id == current_user.id)
    )
    if not scan:
        raise AgroTwinError(detail="Disease scan not found.", status_code=404, code="NOT_FOUND")
    for p_str in (scan.image_path, scan.gradcam_path):
        if p_str:
            Path(p_str).unlink(missing_ok=True)
    await db.delete(scan)
    await db.commit()
    return {"ok": True}


@router.post("/{scan_id}/ask")
async def ask_disease_followup(
    scan_id: uuid.UUID,
    payload: DiseaseFollowupRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    scan = await db.scalar(
        select(DiseaseScan).where(DiseaseScan.id == scan_id, DiseaseScan.user_id == current_user.id)
    )
    if not scan:
        raise AgroTwinError(detail="Disease scan not found.", status_code=404, code="NOT_FOUND")

    scan_data = (
        scan.advisory_json
        if isinstance(scan.advisory_json, dict) and scan.advisory_json
        else {
            "crop_name": scan.crop_type,
            "suspected_disease": scan.predicted_class,
            "visible_symptoms": [],
            "immediate_management_guidance": [],
        }
    )
    farm_ctx = await _gather_farm_env_context(db, scan.farm_id, current_user.id)
    return await anyio.to_thread.run_sync(
        answer_disease_followup,
        payload.question,
        scan_data,
        farm_ctx,
        payload.language,
    )


@router.get("/{scan_id}/report")
async def download_disease_report_pdf(
    scan_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    scan = await db.scalar(
        select(DiseaseScan).where(DiseaseScan.id == scan_id, DiseaseScan.user_id == current_user.id)
    )
    if not scan:
        raise AgroTwinError(detail="Disease scan not found.", status_code=404, code="NOT_FOUND")

    out_pdf = get_settings().STORAGE_LOCAL_DIR / "reports" / f"disease_{scan.id}.pdf"
    scan_data = (
        scan.advisory_json
        if isinstance(scan.advisory_json, dict) and scan.advisory_json
        else {
            "crop_name": scan.crop_type,
            "suspected_disease": scan.predicted_class,
            "analyzed_at": scan.created_at.isoformat(),
            "analysis_engine": scan.model_version,
        }
    )
    await anyio.to_thread.run_sync(
        build_disease_report_pdf, out_pdf, scan_data, scan.image_path, scan.gradcam_path
    )
    return FileResponse(
        out_pdf,
        media_type="application/pdf",
        filename=f"AgroTwin_Disease_Report_{scan.id}.pdf",
    )


@router.get("/{scan_id}/gradcam")
async def download_gradcam_overlay(
    scan_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    scan = await db.scalar(
        select(DiseaseScan).where(DiseaseScan.id == scan_id, DiseaseScan.user_id == current_user.id)
    )
    if not scan or not scan.gradcam_path or not Path(scan.gradcam_path).exists():
        raise AgroTwinError(detail="Grad-CAM heatmap image not found.", status_code=404, code="NOT_FOUND")
    return FileResponse(scan.gradcam_path, media_type="image/png", filename=f"gradcam_{scan.id}.png")
