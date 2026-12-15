"""Configurable Multimodal Vision AI provider abstraction (Gemini Vision, OpenAI Vision, Kindwise crop.health)."""

import base64
import json
from typing import Any

import httpx

from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError
from app.ml.disease_model.schemas import VisionAIAnalysisResult


VISION_SYSTEM_PROMPT = """You are a senior agricultural plant pathologist analyzing farmer photographs for AgroTwin.

STRICT RULES:
1. Supported crops are ONLY: Rice, Wheat, and Maize.
   - Recognize the actual crop from the uploaded image(s).
   - If the crop is clearly NOT rice, wheat, or maize (e.g. tomato, potato, cotton, rose, tree), set:
     recognized_crop="unsupported", unsupported_crop_name="<detected crop>", qualitative_uncertainty="unsupported_crop".
   - If no plant/crop tissue is visible (e.g. selfie, car, document, solid wall, sky), set:
     is_plant_visible=false, plant_condition="non_plant", recognized_crop="uncertain", qualitative_uncertainty="insufficient_visual_evidence".
2. Carefully inspect visible evidence from ALL uploaded images:
   - Plant part (leaf, leaf underside, sheath, stem, stalk, root, panicle/head/ear, whole plant)
   - Leaf color, lesions (diamond/spindle blast vs circular brown spot vs narrow rectangular GLS vs cigar-shaped NCLB vs shiny black tar spots), rust pustules (scattered brown vs linear yellow stripes vs torn black stem pustules), white powdery colonies, chlorosis pattern (older lower leaf tip/margins vs upper young interveinal), wilting, drying, leaf curling, chewed holes/frass, or mechanical tears.
3. Distinguish infectious fungal/bacterial/viral diseases vs nutrient deficiencies (N, P, K, Zn, Fe, Mg) vs environmental stress (drought, heat, cold, waterlogging, salinity) vs insect/physical damage. Do NOT assume every damaged/yellow leaf is an infectious disease.
4. NEVER invent numerical confidence percentages or severity percentages. Use qualitative_uncertainty only:
   "likely_condition" | "multiple_possible_conditions" | "insufficient_visual_evidence" | "unsupported_crop" | "unknown_condition" | "additional_photographs_required".
5. If leaves alone are insufficient (e.g., suspected sheath rot, stem rust, head blight, smut, root rot), specify exact additional_photographs_required (e.g. "Close-up of panicle/ear", "Lower leaf sheath near soil").
6. Return valid JSON matching the requested schema strictly.
"""


def _build_user_prompt(
    manual_crop: str | None,
    part_hints: list[str],
    farm_context: dict[str, Any] | None,
) -> str:
    ctx_str = json.dumps(farm_context or {}, default=str)
    return (
        f"Farmer optional manual crop hint: {manual_crop or 'auto-detect'}.\n"
        f"Uploaded image plant-part labels: {part_hints}.\n"
        f"Farm environmental context (use ONLY as supporting risk context, never diagnose from weather alone): {ctx_str}.\n"
        "Analyze the uploaded image(s) as primary visual evidence and return strict JSON matching the schema with keys: "
        "is_plant_visible, recognized_crop, unsupported_crop_name, plant_part_detected, plant_condition, "
        "suspected_disease, scientific_pathogen, disease_category, visible_symptoms (list of str), "
        "visual_evidence_explanation (str), alternative_possible_conditions (list of {name, scientific_name, category, rationale}), "
        "possible_causes (list of str), qualitative_uncertainty, additional_photographs_required (list of str), limitations (str)."
    )


def analyze_with_online_vision(
    images_jpeg_bytes: list[bytes],
    manual_crop: str | None,
    part_hints: list[str],
    farm_context: dict[str, Any] | None = None,
) -> tuple[VisionAIAnalysisResult, str, str]:
    """Dispatch multi-image analysis to the configured Multimodal Vision AI provider.

    Returns (validated_result, engine_name, model_version).
    """
    settings = get_settings()
    provider = settings.effective_disease_ai_provider
    api_key = settings.effective_disease_ai_key
    model_name = settings.DISEASE_AI_MODEL

    if provider == "disabled" or not api_key:
        raise AgroTwinError(
            detail=(
                "Online Vision AI provider is not configured. Set DISEASE_AI_PROVIDER=gemini "
                "(or openai / kindwise) and supply DISEASE_AI_API_KEY in backend/.env."
            ),
            status_code=503,
            code="VISION_AI_NOT_CONFIGURED",
        )

    prompt = _build_user_prompt(manual_crop, part_hints, farm_context)

    if provider == "gemini":
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=api_key)
            contents: list[Any] = [prompt]
            for img_bytes in images_jpeg_bytes:
                contents.append(types.Part.from_bytes(data=img_bytes, mime_type="image/jpeg"))

            config = types.GenerateContentConfig(
                system_instruction=VISION_SYSTEM_PROMPT,
                response_mime_type="application/json",
                response_schema=VisionAIAnalysisResult,
                temperature=0.15,
            )
            primary_model = model_name or "gemini-3.5-flash-lite"
            response = None
            used_model = primary_model
            last_exc: Exception | None = None
            for candidate_model in dict.fromkeys([primary_model, "gemini-3-flash-preview"]):
                try:
                    response = client.models.generate_content(
                        model=candidate_model,
                        contents=contents,
                        config=config,
                    )
                    used_model = candidate_model
                    break
                except Exception as candidate_exc:
                    last_exc = candidate_exc
                    if "503" in str(candidate_exc) or "unavailable" in str(candidate_exc).lower():
                        continue
                    raise
            if response is None and last_exc is not None:
                raise last_exc
            if getattr(response, "parsed", None) is not None and isinstance(
                response.parsed, VisionAIAnalysisResult
            ):
                parsed = response.parsed
            else:
                raw_text = (response.text or "").strip()
                if raw_text.startswith("```"):
                    raw_text = raw_text.strip("`").lstrip("json").strip()
                if not raw_text:
                    raise AgroTwinError(
                        detail="Google Gemini Vision returned an empty response for this photograph.",
                        status_code=502,
                        code="VISION_AI_EMPTY_RESPONSE",
                    )
                parsed = VisionAIAnalysisResult.model_validate_json(raw_text)
            return parsed, "Online Vision AI (Google Gemini)", used_model
        except AgroTwinError:
            raise
        except Exception as exc:
            msg = str(exc)
            if "429" in msg or "quota" in msg.lower():
                raise AgroTwinError(
                    detail="Gemini Vision API rate limit or quota reached. Retry shortly or check API billing.",
                    status_code=429,
                    code="VISION_AI_RATE_LIMITED",
                )
            raise AgroTwinError(
                detail=f"Google Gemini Vision request failed: {msg}",
                status_code=502,
                code="VISION_AI_UPSTREAM_ERROR",
            )

    if provider == "openai":
        try:
            from openai import OpenAI

            client = OpenAI(api_key=api_key, timeout=25.0)
            chosen_model = model_name if model_name and "gpt" in model_name.lower() else "gpt-4o-mini"
            user_content: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
            for img_bytes in images_jpeg_bytes:
                b64 = base64.b64encode(img_bytes).decode("ascii")
                user_content.append(
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/jpeg;base64,{b64}", "detail": "high"},
                    }
                )
            completion = client.chat.completions.create(
                model=chosen_model,
                response_format={"type": "json_object"},
                temperature=0.15,
                messages=[
                    {"role": "system", "content": VISION_SYSTEM_PROMPT},
                    {"role": "user", "content": user_content},
                ],
            )
            raw_json = completion.choices[0].message.content or "{}"
            parsed = VisionAIAnalysisResult.model_validate_json(raw_json)
            return parsed, "Online Vision AI (OpenAI)", chosen_model
        except AgroTwinError:
            raise
        except Exception as exc:
            raise AgroTwinError(
                detail=f"OpenAI Vision request failed: {exc}",
                status_code=502,
                code="VISION_AI_UPSTREAM_ERROR",
            )

    if provider == "kindwise":
        try:
            b64_images = [base64.b64encode(b).decode("ascii") for b in images_jpeg_bytes]
            with httpx.Client(timeout=20.0) as client:
                resp = client.post(
                    "https://crop.health/api/v1/identification",
                    headers={"Api-Key": api_key, "Content-Type": "application/json"},
                    json={"images": b64_images, "similar_images": False},
                )
            if resp.status_code == 429:
                raise AgroTwinError(
                    detail="Kindwise crop.health rate limit reached.",
                    status_code=429,
                    code="VISION_AI_RATE_LIMITED",
                )
            if resp.status_code >= 400:
                raise AgroTwinError(
                    detail=f"Kindwise crop.health returned HTTP {resp.status_code}.",
                    status_code=502,
                    code="VISION_AI_UPSTREAM_ERROR",
                )
            data = resp.json()
            result = data.get("result") or {}
            is_plant = bool((result.get("is_plant") or {}).get("binary", True))
            crops = (result.get("crop") or {}).get("suggestions") or []
            diseases = (result.get("disease") or {}).get("suggestions") or []

            top_crop_raw = str(crops[0].get("name", "uncertain")).lower() if crops else "uncertain"
            rec_crop = "uncertain"
            unsupported_name = None
            for sup in ("rice", "wheat", "maize", "corn"):
                if sup in top_crop_raw:
                    rec_crop = "maize" if sup == "corn" else sup
                    break
            if rec_crop == "uncertain" and crops:
                rec_crop = "unsupported"
                unsupported_name = crops[0].get("name")

            top_dis = diseases[0] if diseases else {}
            dis_name = str(top_dis.get("name") or "Unknown condition")
            dis_prob = float(top_dis.get("probability") or 0.0)
            is_healthy = "healthy" in dis_name.lower()

            parsed = VisionAIAnalysisResult(
                is_plant_visible=is_plant,
                recognized_crop=rec_crop,
                unsupported_crop_name=unsupported_name,
                plant_part_detected=part_hints[0] if part_hints else "leaf",
                plant_condition="non_plant" if not is_plant else ("healthy" if is_healthy else "diseased"),
                suspected_disease=dis_name,
                scientific_pathogen=top_dis.get("scientific_name"),
                disease_category="healthy" if is_healthy else "unknown",
                visible_symptoms=[f"Kindwise identification matched visual morphology for {dis_name}."],
                visual_evidence_explanation=f"Evaluated {len(images_jpeg_bytes)} plant photograph(s) via Kindwise crop.health.",
                alternative_possible_conditions=[
                    {
                        "name": str(d.get("name")),
                        "scientific_name": d.get("scientific_name"),
                        "category": "candidate",
                        "rationale": f"Kindwise score {float(d.get('probability', 0.0)):.2f}",
                    }
                    for d in diseases[1:4]
                ],
                possible_causes=[],
                qualitative_uncertainty=(
                    "unsupported_crop"
                    if rec_crop == "unsupported"
                    else ("likely_condition" if dis_prob >= 0.65 else "multiple_possible_conditions")
                ),
                additional_photographs_required=[],
                limitations="Specialized crop.health identification should be verified against field conditions.",
            )
            return parsed, "Online Vision AI (Kindwise crop.health)", "crop.health-v1"
        except AgroTwinError:
            raise
        except Exception as exc:
            raise AgroTwinError(
                detail=f"Kindwise crop.health request failed: {exc}",
                status_code=502,
                code="VISION_AI_UPSTREAM_ERROR",
            )

    raise AgroTwinError(
        detail=f"Unsupported DISEASE_AI_PROVIDER '{provider}'.",
        status_code=400,
        code="UNSUPPORTED_VISION_PROVIDER",
    )


def translate_advisory_if_configured(payload: dict[str, Any], language: str) -> tuple[dict[str, Any], str | None]:
    """Optionally translate farmer-facing summary/guidance strings while preserving Latin pathogen names."""
    lang = (language or "en").strip().lower()
    if lang in {"en", "en-us", "en-gb"}:
        return payload, None

    settings = get_settings()
    provider = settings.effective_disease_ai_provider
    api_key = settings.effective_disease_ai_key
    if provider not in {"gemini", "openai"} or not api_key:
        return payload, f"Displayed in English (configure Gemini/OpenAI API key for runtime diagnostic translation to '{lang}')."

    translatable = {
        "suspected_disease": payload.get("suspected_disease"),
        "visible_symptoms": payload.get("visible_symptoms", []),
        "visual_evidence_explanation": payload.get("visual_evidence_explanation", ""),
        "possible_causes": payload.get("possible_causes", []),
        "environmental_risk_factors": payload.get("environmental_risk_factors", []),
        "immediate_management_guidance": payload.get("immediate_management_guidance", []),
        "long_term_prevention": payload.get("long_term_prevention", []),
        "cultural_management_practices": payload.get("cultural_management_practices", []),
        "ipm_guidance": payload.get("ipm_guidance", []),
        "recommended_next_steps": payload.get("recommended_next_steps", []),
        "limitations": payload.get("limitations", ""),
    }

    instruction = (
        f"Translate the JSON values into language code '{lang}' using clear agricultural terminology. "
        "Keep exact JSON keys unchanged, and preserve scientific Latin pathogen names in English/Latin."
    )

    try:
        if provider == "gemini":
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=api_key)
            resp = client.models.generate_content(
                model=settings.DISEASE_AI_MODEL or "gemini-2.5-flash",
                contents=f"{instruction}\n\n{json.dumps(translatable)}",
                config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0.1),
            )
            translated = json.loads(resp.text)
        else:
            from openai import OpenAI

            client = OpenAI(api_key=api_key, timeout=15.0)
            resp = client.chat.completions.create(
                model="gpt-4o-mini",
                response_format={"type": "json_object"},
                temperature=0.1,
                messages=[{"role": "user", "content": f"{instruction}\n\n{json.dumps(translatable)}"}],
            )
            translated = json.loads(resp.choices[0].message.content or "{}")

        merged = {**payload}
        for k, v in translated.items():
            if k in translatable and v:
                merged[k] = v
        return merged, f"Machine-translated to '{lang}' (scientific pathogen names preserved)."
    except Exception:
        return payload, None
