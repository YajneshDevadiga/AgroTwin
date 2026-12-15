"""Hybrid AI Plant Disease Orchestrator: Validation + Local CNN + Online Vision AI + RAG Knowledge."""

import io
import uuid
from datetime import datetime, timezone
from typing import Any

from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError
from app.ml.disease_model.image_validator import validate_and_inspect_image
from app.ml.disease_model.knowledge_base import AgronomicDiseaseKnowledgeRetriever
from app.ml.disease_model.predictor import analyze_leaf_image, read_disease_registry
from app.ml.disease_model.schemas import (
    AlternativeConditionDTO,
    DiseaseAnalysisResponseDTO,
    ImageQualityReportDTO,
    ScientificReferenceDTO,
    VisionAIAnalysisResult,
)
from app.ml.disease_model.vision_providers import (
    analyze_with_online_vision,
    translate_advisory_if_configured,
)

_RETRIEVER = AgronomicDiseaseKnowledgeRetriever()

SUPPORTED_CROPS = {"rice", "wheat", "maize"}


def _derive_environmental_risk_factors(farm_context: dict[str, Any] | None) -> list[str]:
    if not farm_context:
        return [
            "Link a farm parcel in Farm Inputs to incorporate local temperature, humidity, rainfall, and soil moisture risk factors."
        ]

    factors: list[str] = []
    temp = farm_context.get("temperature_c")
    hum = farm_context.get("humidity_pct")
    rain = farm_context.get("rain_7d_mm")
    irrig = farm_context.get("irrigation_method")
    soil = farm_context.get("soil_type")
    stage = farm_context.get("growth_stage")

    if hum is not None and hum >= 78:
        factors.append(
            f"Measured/forecast relative humidity ({hum}%) favors fungal spore germination and prolonged leaf wetness."
        )
    if temp is not None:
        if temp >= 34:
            factors.append(
                f"Elevated canopy temperature ({temp}°C) increases heat and evaporative leaf-tip stress risk."
            )
        elif temp <= 15:
            factors.append(
                f"Cool temperatures ({temp}°C) elevate susceptibility to stripe/yellow rust and chilling chlorosis."
            )
    if rain is not None and rain >= 25:
        factors.append(
            f"Recent/forecast rainfall ({rain} mm) promotes splash dispersal of bacterial streaks and foliar blights."
        )
    if irrig:
        factors.append(
            f"Current field practice ({irrig} on {soil or 'loamy'} soil, {stage or 'vegetative'} stage) shapes canopy microclimate."
        )

    return factors or [
        f"Context synced for {farm_context.get('farm_name')} ({farm_context.get('crop_type')}, {farm_context.get('country')})."
    ]


def _normalize_crop_label(raw: str | None) -> str:
    txt = (raw or "uncertain").strip().lower()
    if "rice" in txt or "paddy" in txt or "oryza" in txt:
        return "rice"
    if "wheat" in txt or "triticum" in txt:
        return "wheat"
    if "maize" in txt or "corn" in txt or "zea" in txt:
        return "maize"
    if "unsupported" in txt:
        return "unsupported"
    return "uncertain"


def run_hybrid_disease_analysis(
    uploaded_files: list[tuple[bytes, str | None, str, str]],  # (bytes, content_type, filename, part_hint)
    manual_crop: str | None = None,
    analysis_mode: str = "hybrid",
    language: str = "en",
    farm_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Execute the full 14-step Hybrid AI Plant Pathology workflow."""
    if not uploaded_files:
        raise AgroTwinError(
            detail="Please upload at least one plant photograph to analyze.",
            status_code=422,
            code="NO_IMAGES_UPLOADED",
        )

    settings = get_settings()
    scan_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()

    # Step 1 & 2: Validate every uploaded image and inspect blur/blankness
    decoded_images: list[tuple[Any, bytes, ImageQualityReportDTO]] = []
    for idx, (raw_bytes, ctype, fname, part_hint) in enumerate(uploaded_files[:5]):
        pil_img, q_report = validate_and_inspect_image(
            raw_bytes, ctype, filename=fname, image_index=idx, plant_part_hint=part_hint
        )
        buf = io.BytesIO()
        pil_img.save(buf, format="JPEG", quality=92)
        jpeg_bytes = buf.getvalue()
        decoded_images.append((pil_img, jpeg_bytes, q_report))

    quality_reports = [q for _, _, q in decoded_images]

    # Save primary image cleanly to local storage for history & PDF embedding
    primary_img, primary_jpeg, primary_q = decoded_images[0]
    upload_path = settings.STORAGE_LOCAL_DIR / "uploads" / f"{scan_id}.jpg"
    upload_path.write_bytes(primary_jpeg)

    if all(q.is_low_detail_or_blank for q in quality_reports):
        raise AgroTwinError(
            detail=(
                "Uploaded photo lacks visible plant leaf texture or appears blank. "
                "Please upload a sharp daylight photograph of a rice, wheat, or maize plant."
            ),
            status_code=422,
            code="NON_PLANT_OR_BLANK_IMAGE",
        )

    mode = (analysis_mode or settings.DISEASE_ANALYSIS_MODE).lower()
    if mode not in {"hybrid", "online_ai", "local_cnn"}:
        mode = "hybrid"

    cnn_available = settings.ENABLE_LOCAL_CNN and read_disease_registry() is not None
    online_available = (
        settings.ENABLE_ONLINE_VISION
        and settings.effective_disease_ai_provider != "disabled"
        and bool(settings.effective_disease_ai_key)
    )

    if mode == "local_cnn" and not cnn_available:
        raise AgroTwinError(
            detail=(
                "Local MobileNetV2 CNN weights are not trained yet under backend/trained_models/disease/. "
                "Switch to Online AI / Hybrid mode with a Vision AI key, or run `python -m app.ml.disease_model.trainer`."
            ),
            status_code=503,
            code="CNN_WEIGHTS_MISSING",
        )

    if mode == "online_ai" and not online_available:
        raise AgroTwinError(
            detail=(
                "Online Vision AI is not configured. Add DISEASE_AI_PROVIDER=gemini (or openai/kindwise) "
                "and DISEASE_AI_API_KEY in backend/.env to enable instant multimodal plant diagnostics."
            ),
            status_code=503,
            code="VISION_AI_NOT_CONFIGURED",
        )

    if mode == "hybrid" and not cnn_available and not online_available:
        raise AgroTwinError(
            detail=(
                "No disease analysis engine is currently active: trained MobileNetV2 weights are missing "
                "and no Online Vision AI API key (Gemini, OpenAI, or Kindwise) is configured in backend/.env."
            ),
            status_code=503,
            code="DISEASE_ENGINE_UNAVAILABLE",
        )

    manual_norm = manual_crop.strip().lower() if manual_crop and manual_crop != "auto" else None
    part_hints = [q.plant_part_hint for q in quality_reports]

    vision_res: VisionAIAnalysisResult | None = None
    vision_engine_label: str | None = None
    vision_model_version: str | None = None
    vision_error_note: str | None = None

    if mode in {"hybrid", "online_ai"} and online_available:
        try:
            vision_res, vision_engine_label, vision_model_version = analyze_with_online_vision(
                [jpeg for _, jpeg, _ in decoded_images],
                manual_crop=manual_norm,
                part_hints=part_hints,
                farm_context=farm_context,
            )
        except AgroTwinError as exc:
            if mode == "online_ai" or not cnn_available:
                raise
            vision_error_note = exc.detail

    cnn_res: dict[str, Any] | None = None
    if mode in {"hybrid", "local_cnn"} and cnn_available:
        cnn_crop_hint = (
            _normalize_crop_label(vision_res.recognized_crop)
            if vision_res and _normalize_crop_label(vision_res.recognized_crop) in SUPPORTED_CROPS
            else (manual_norm or "rice")
        )
        try:
            cnn_res = analyze_leaf_image(primary_jpeg, "image/jpeg", cnn_crop_hint)
        except AgroTwinError as exc:
            if mode == "local_cnn":
                raise
            vision_error_note = f"{vision_error_note or ''} Local CNN unavailable: {exc.detail}".strip()

    # Evaluate combined Hybrid / Single Engine results
    recognized_crop = "uncertain"
    unsupported_name = None
    is_plant_visible = True

    if vision_res:
        is_plant_visible = vision_res.is_plant_visible
        recognized_crop = _normalize_crop_label(vision_res.recognized_crop)
        unsupported_name = vision_res.unsupported_crop_name
    elif cnn_res:
        recognized_crop = manual_norm or cnn_res.get("crop_type", "rice")

    if not is_plant_visible or (vision_res and vision_res.plant_condition == "non_plant"):
        raise AgroTwinError(
            detail=(
                "No crop plant, leaf, stem, or panicle was clearly visible in the uploaded image. "
                "Please photograph a close-up of the affected Rice, Wheat, or Maize plant."
            ),
            status_code=422,
            code="NO_PLANT_VISIBLE",
        )

    if recognized_crop == "unsupported":
        raise AgroTwinError(
            detail=(
                f"Detected crop '{unsupported_name or 'Non-supported plant'}' is outside AgroTwin's "
                "supported scientific scope. AgroTwin strictly supports Rice, Wheat, and Maize only."
            ),
            status_code=422,
            code="UNSUPPORTED_CROP_DETECTED",
        )

    effective_crop = (
        recognized_crop
        if recognized_crop in SUPPORTED_CROPS
        else (manual_norm if manual_norm in SUPPORTED_CROPS else "uncertain")
    )
    crop_mismatch = bool(
        manual_norm
        and recognized_crop in SUPPORTED_CROPS
        and manual_norm in SUPPORTED_CROPS
        and manual_norm != recognized_crop
    )

    # Determine primary diagnosis, symptoms, alternatives, and disagreement
    if vision_res and cnn_res:
        engine_label = f"Hybrid AI ({vision_engine_label} + Local MobileNetV2 CNN)"
        model_ver = f"{vision_model_version} + {cnn_res['model_version']}"
        suspected = vision_res.suspected_disease
        cnn_label = cnn_res["predicted_class"]
        disagreement = None
        if (
            not cnn_res["is_uncertain"]
            and cnn_label.lower().replace("_", " ") not in suspected.lower()
            and suspected.lower() not in cnn_label.lower().replace("_", " ")
        ):
            disagreement = (
                f"Engine disagreement detected: Online Vision AI indicates '{suspected}', whereas "
                f"Local MobileNetV2 CNN indicates '{cnn_label}' ({cnn_res['confidence_score']*100:.1f}%). "
                "Inspect additional plant parts or consult a specialist before applying treatments."
            )
    elif vision_res:
        engine_label = vision_engine_label or "Online Vision AI"
        model_ver = vision_model_version or "multimodal"
        suspected = vision_res.suspected_disease
        disagreement = None
    else:
        assert cnn_res is not None
        engine_label = "Local CNN (MobileNetV2)"
        model_ver = cnn_res["model_version"]
        suspected = cnn_res["predicted_class"]
        disagreement = None

    visible_symptoms = (
        list(vision_res.visible_symptoms)
        if vision_res and vision_res.visible_symptoms
        else [cnn_res["advisory"]["summary"]] if cnn_res else []
    )
    if any(q.is_blurry for q in quality_reports):
        visible_symptoms.append("Image sharpness warning: one or more uploaded images showed slight motion blur.")

    # Step 9: Retrieve verified knowledge from IRRI / CIMMYT / ICAR / TNAU / FAO / CABI KB
    kb_hits: list[dict[str, Any]] = []
    if settings.ENABLE_KNOWLEDGE_RETRIEVAL:
        rag_query = f"{suspected} {' '.join(visible_symptoms)}"
        kb_hits = _RETRIEVER.retrieve(
            crop=effective_crop if effective_crop in SUPPORTED_CROPS else None,
            query_text=rag_query,
            top_k=3,
        )

    top_kb = kb_hits[0] if kb_hits else None
    is_healthy = (
        (vision_res is not None and vision_res.plant_condition == "healthy")
        or ("healthy" in suspected.lower() and not (vision_res and vision_res.visible_symptoms and "spot" in " ".join(vision_res.visible_symptoms).lower()))
    )

    immediate_mgmt: list[str] = []
    prevention_list: list[str] = []
    cultural_list: list[str] = []
    ipm_list: list[str] = []
    refs: list[ScientificReferenceDTO] = []

    if top_kb:
        immediate_mgmt.append(top_kb["immediate_actions"])
        prevention_list.append(top_kb["prevention"])
        cultural_list.append(top_kb["cultural_management"])
        ipm_list.append(top_kb["ipm"])
        refs = [ScientificReferenceDTO(**r) for r in top_kb["references"]]

    if cnn_res and cnn_res.get("advisory", {}).get("action"):
        if cnn_res["advisory"]["action"] not in immediate_mgmt:
            immediate_mgmt.append(cnn_res["advisory"]["action"])

    if not immediate_mgmt:
        immediate_mgmt.append("Inspect additional affected plant tissues and consult a certified agricultural extension officer.")

    extra_photos = list(vision_res.additional_photographs_required) if vision_res else []
    if any(q.is_blurry for q in quality_reports):
        extra_photos.append("Sharp daylight close-up of lesion margins")
    if effective_crop == "rice" and any(k in suspected.lower() for k in ("smut", "sheath", "bakanae")):
        extra_photos.append("Lower stem/sheath near waterline and panicle close-up")
    if effective_crop == "wheat" and any(k in suspected.lower() for k in ("fusarium", "smut", "bunt", "stem rust")):
        extra_photos.append("Wheat head/spike close-up and lower stem sheath")

    qual_uncertainty = vision_res.qualitative_uncertainty if vision_res else (
        "insufficient_visual_evidence" if (cnn_res and cnn_res["is_uncertain"]) else "likely_condition"
    )
    if crop_mismatch or disagreement:
        qual_uncertainty = "multiple_possible_conditions"

    is_uncertain = qual_uncertainty != "likely_condition"
    env_risks = _derive_environmental_risk_factors(farm_context)

    alternatives: list[AlternativeConditionDTO] = (
        list(vision_res.alternative_possible_conditions) if vision_res else []
    )
    for hit in kb_hits[1:]:
        if hit["name"].lower() not in suspected.lower() and not any(
            a.name.lower() == hit["name"].lower() for a in alternatives
        ):
            alternatives.append(
                AlternativeConditionDTO(
                    name=hit["name"],
                    scientific_name=hit["pathogen"],
                    category=hit["category"],
                    rationale=f"Matched symptom similarity score ({hit['similarity_score']}) in verified agronomy KB.",
                )
            )

    cnn_conf = float(cnn_res["confidence_score"]) if cnn_res else 0.0
    gradcam_url = f"/api/v1/disease/{scan_id}/gradcam" if (cnn_res and cnn_res.get("gradcam_path")) else None

    limitations = (
        (vision_res.limitations if vision_res and vision_res.limitations else "")
        or "AI-assisted visual plant assessment is not a laboratory-confirmed diagnosis. Confirm critical spray decisions with local extension specialists and product labels."
    )
    if vision_error_note:
        limitations = f"{limitations} ({vision_error_note})"

    response_dict: dict[str, Any] = {
        "scan_id": scan_id,
        "crop_name": effective_crop,
        "recognized_crop": recognized_crop,
        "manual_crop_selected": manual_norm,
        "crop_mismatch_requires_confirmation": crop_mismatch,
        "plant_part": vision_res.plant_part_detected if vision_res else part_hints[0],
        "plant_condition": vision_res.plant_condition if vision_res else ("healthy" if is_healthy else "diseased"),
        "suspected_disease": suspected,
        "scientific_pathogen": (
            (vision_res.scientific_pathogen if vision_res else None)
            or (top_kb["pathogen"] if top_kb else None)
        ),
        "disease_category": (
            (vision_res.disease_category if vision_res else None)
            or (top_kb["category"] if top_kb else "unknown")
        ),
        "visible_symptoms": visible_symptoms,
        "visual_evidence_explanation": (
            vision_res.visual_evidence_explanation
            if vision_res and vision_res.visual_evidence_explanation
            else "Visual classification based on uploaded plant photograph regions."
        ),
        "alternative_possible_diseases": [a.model_dump() for a in alternatives[:4]],
        "possible_causes": (
            vision_res.possible_causes
            if vision_res and vision_res.possible_causes
            else ([top_kb["causes"]] if top_kb else ["Biotic pathogen or abiotic crop stress under field conditions."])
        ),
        "environmental_risk_factors": env_risks,
        "confidence_score": cnn_conf if cnn_res else None,
        "qualitative_uncertainty": qual_uncertainty,
        "severity_estimate": "Severity not available (no calibrated tissue segmentation model loaded)",
        "immediate_management_guidance": immediate_mgmt,
        "long_term_prevention": prevention_list or ["Follow seasonal sanitation, certified clean seed, and varietal rotation."],
        "cultural_management_practices": cultural_list or ["Maintain optimal spacing, drainage, and balanced N-P-K fertility."],
        "ipm_guidance": ipm_list or ["Monitor disease progression across 5+ representative spots before applying labeled interventions."],
        "additional_photographs_required": list(dict.fromkeys(extra_photos)),
        "recommended_next_steps": [
            "Review observed visual symptoms against multiple plants in the field.",
            *(
                ["Upload requested close-up plant part photos if diagnosis remains uncertain."]
                if extra_photos
                else ["Save or download PDF assessment report for extension consultation."]
            ),
        ],
        "scientific_references": [r.model_dump() for r in refs],
        "analysis_engine": engine_label,
        "analysis_mode": mode,
        "model_version": model_ver,
        "analyzed_at": now_iso,
        "uncertainty_status": is_uncertain,
        "engine_disagreement": disagreement,
        "limitations": limitations,
        "language": language,
        "machine_translated_notice": None,
        "image_quality_reports": [q.model_dump() for q in quality_reports],
        "gradcam_url": gradcam_url,
        "_image_path": str(upload_path),
        "_gradcam_path": cnn_res.get("gradcam_path") if cnn_res else None,
        # Existing DiseaseDetectionResponse contract compatibility
        "crop": effective_crop if effective_crop in SUPPORTED_CROPS else (manual_norm or "rice"),
        "predictedClass": suspected,
        "isHealthy": is_healthy,
        "confidence": cnn_conf,
        "gradCamHeatmapUrl": gradcam_url,
        "symptoms": visible_symptoms,
        "managementGuidance": immediate_mgmt + prevention_list,
        "modelArchitecture": "mobilenetv2" if (cnn_res and not vision_res) else engine_label,
        "analyzedAt": now_iso,
        "source": "hybrid_backend" if (cnn_res and vision_res) else ("vision_ai_backend" if vision_res else "cnn_backend"),
        "top_probabilities": cnn_res["top_probabilities"] if cnn_res else [],
    }

    response_dict, translation_note = translate_advisory_if_configured(response_dict, language)
    response_dict["machine_translated_notice"] = translation_note
    # Keep compatibility aliases synchronized if translated
    response_dict["predictedClass"] = response_dict["suspected_disease"]
    response_dict["symptoms"] = response_dict["visible_symptoms"]
    response_dict["managementGuidance"] = (
        response_dict["immediate_management_guidance"] + response_dict["long_term_prevention"]
    )

    validated = DiseaseAnalysisResponseDTO(**{k: v for k, v in response_dict.items() if not k.startswith("_")})
    out = validated.model_dump()
    out["_image_path"] = response_dict["_image_path"]
    out["_gradcam_path"] = response_dict["_gradcam_path"]
    return out


def answer_disease_followup(
    question: str,
    scan_data: dict[str, Any],
    farm_context: dict[str, Any] | None = None,
    language: str = "en",
) -> dict[str, Any]:
    """Answer farmer follow-up questions grounded strictly in the completed scan + RAG + farm context."""
    crop = scan_data.get("crop_name") or scan_data.get("crop")
    suspected = scan_data.get("suspected_disease") or scan_data.get("predictedClass")
    kb_hits = _RETRIEVER.retrieve(crop=crop, query_text=f"{suspected} {question}", top_k=2)

    settings = get_settings()
    provider = settings.effective_disease_ai_provider
    api_key = settings.effective_disease_ai_key

    context_blob = {
        "scan_summary": {
            "crop": crop,
            "plant_part": scan_data.get("plant_part"),
            "suspected_disease": suspected,
            "scientific_pathogen": scan_data.get("scientific_pathogen"),
            "visible_symptoms": scan_data.get("visible_symptoms"),
            "qualitative_uncertainty": scan_data.get("qualitative_uncertainty"),
            "environmental_risk_factors": scan_data.get("environmental_risk_factors"),
            "immediate_management_guidance": scan_data.get("immediate_management_guidance"),
        },
        "farm_context": farm_context or {},
        "verified_knowledge": kb_hits,
    }

    if provider in {"gemini", "openai"} and api_key:
        prompt = (
            f"You are AgroTwin's Agricultural Plant Pathology Assistant. Answer concisely in language '{language}'. "
            "Use ONLY verified facts from the scan summary, farm context, and verified agronomy references below. "
            "Do not invent pesticide dosages, do not fabricate missing measurements, and clarify uncertainty clearly.\n"
            f"Context: {context_blob}\nFarmer Question: {question}"
        )
        try:
            if provider == "gemini":
                from google import genai

                client = genai.Client(api_key=api_key)
                resp = client.models.generate_content(
                    model=settings.DISEASE_AI_MODEL or "gemini-3.5-flash-lite",
                    contents=prompt,
                )
                return {
                    "reply": resp.text,
                    "sources": [r["url"] for hit in kb_hits for r in hit.get("references", [])],
                    "engine": "Online Vision AI (Google Gemini Grounded)",
                }
            else:
                from openai import OpenAI

                client = OpenAI(api_key=api_key, timeout=15.0)
                comp = client.chat.completions.create(
                    model="gpt-4o-mini",
                    messages=[{"role": "user", "content": prompt}],
                )
                return {
                    "reply": comp.choices[0].message.content,
                    "sources": [r["url"] for hit in kb_hits for r in hit.get("references", [])],
                    "engine": "Online AI (OpenAI Grounded)",
                }
        except Exception:
            pass

    # Deterministic RAG-grounded response fallback using actual scan + KB facts
    hit = kb_hits[0] if kb_hits else None
    parts = [f"Regarding your {crop} scan ('{suspected}'):"]
    if hit:
        parts.append(f"Cause/Transmission: {hit['causes']} {hit['transmission']}")
        parts.append(f"Recommended action: {hit['immediate_actions']}")
        parts.append(f"Cultural & IPM prevention: {hit['cultural_management']} {hit['ipm']}")
    else:
        parts.extend(scan_data.get("immediate_management_guidance") or [])

    if farm_context:
        parts.append(
            f"Farm risk context: {farm_context.get('irrigation_method')} irrigation on "
            f"{farm_context.get('soil_type')} soil ({farm_context.get('growth_stage', 'active')} stage)."
        )

    return {
        "reply": " ".join(parts),
        "sources": [r["url"] for h in kb_hits for r in h.get("references", [])],
        "engine": "AgroTwin Verified Knowledge Base (Grounded)",
    }
