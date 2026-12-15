"""Grounded AI Agronomist Assistant service backed by live farm state & FAO/IRRI parameters."""

import uuid
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.science_loader import get_crop_spec, get_irrigation_spec, get_soil_spec
from app.config.settings import get_settings
from app.models.farm import Farm
from app.models.ml import AssistantConversation, AssistantMessage
from app.models.simulation import CropSimulation


async def _gather_farm_context(
    db: AsyncSession,
    user_id: uuid.UUID,
    farm_id: uuid.UUID | None,
    fallback_context: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], list[str]]:
    sources: list[str] = []
    farm = None
    if farm_id:
        farm = await db.scalar(
            select(Farm).where(Farm.id == farm_id, Farm.user_id == user_id, Farm.is_deleted.is_(False))
        )
    if not farm:
        farm = await db.scalar(
            select(Farm)
            .where(Farm.user_id == user_id, Farm.is_deleted.is_(False))
            .order_by(desc(Farm.updated_at))
        )
    if not farm:
        if not fallback_context or not fallback_context.get("crop_type"):
            return {}, sources
        crop_type = str(fallback_context.get("crop_type", "rice")).lower()
        soil_type = str(fallback_context.get("soil_type", "loamy")).lower()
        irrigation_method = str(fallback_context.get("irrigation_method", "drip")).lower()
        crop_spec = get_crop_spec(crop_type)
        soil_spec = get_soil_spec(soil_type)
        irrig_spec = get_irrigation_spec(irrigation_method)
        farm_name = str(fallback_context.get("farm_name") or "Active Farm Parcel")
        location_label = str(fallback_context.get("location_label") or "Configured Location")
        sources.extend(
            [
                f"Active Farm Context: {farm_name} ({crop_type}, {soil_type} soil, {irrigation_method})",
                f"FAO-56 Crop Parameters: {crop_spec['scientific_name']}",
                f"Soil Hydraulics Reference: {soil_spec['name']}",
            ]
        )
        return {
            "farm_name": farm_name,
            "crop": crop_type,
            "country": location_label,
            "area_hectares": fallback_context.get("area_hectares"),
            "irrigation_frequency": fallback_context.get("irrigation_frequency"),
            "sowing_date": fallback_context.get("sowing_date"),
            "soil": soil_spec,
            "irrigation": irrig_spec,
            "crop_spec": crop_spec,
            "simulation_summary": fallback_context.get("simulation_summary"),
            "growth_stage": fallback_context.get("growth_stage"),
        }, sources

    crop_spec = get_crop_spec(farm.crop_type)
    soil_spec = get_soil_spec(farm.soil_type)
    irrig_spec = get_irrigation_spec(farm.irrigation_method)
    sim = await db.scalar(
        select(CropSimulation)
        .where(CropSimulation.farm_id == farm.id, CropSimulation.status == "completed")
        .order_by(desc(CropSimulation.completed_at))
    )

    sources.extend(
        [
            f"Farm Profile: {farm.name} ({farm.crop_type}, {farm.soil_type} soil, {farm.irrigation_method})",
            f"FAO-56 Crop Parameters: {crop_spec['scientific_name']}",
            f"Soil Hydraulics Reference: {soil_spec['name']}",
        ]
    )
    if sim:
        sources.append(f"Latest Simulation ({sim.engine}): stage={sim.growth_stage_current}")

    return {
        "farm_name": farm.name,
        "crop": farm.crop_type,
        "country": farm.country,
        "soil": soil_spec,
        "irrigation": irrig_spec,
        "crop_spec": crop_spec,
        "simulation_summary": sim.summary_json if sim else None,
        "growth_stage": sim.growth_stage_current if sim else None,
    }, sources


def _build_grounded_advisory_reply(
    message: str, ctx: dict[str, Any], language: str
) -> str:
    """Provide structured deterministic agronomy guidance strictly grounded in FAO/AgroTwin parameters."""
    if not ctx:
        return (
            "Select an active Rice, Wheat, or Maize farm parcel so I can ground irrigation, soil moisture, "
            "and growth-stage guidance in your field telemetry. Note: External LLM generation is currently "
            "disabled on this server; this guidance is derived strictly from AgroTwin FAO-56 science references."
        )

    crop_name = ctx["crop"].title()
    soil = ctx["soil"]
    irrig = ctx["irrigation"]
    crop_spec = ctx["crop_spec"]
    sim_sum = ctx.get("simulation_summary")

    lower = message.lower()
    parts: list[str] = [
        f"Field Brief for {ctx['farm_name']} ({crop_name}, {ctx['country']}, lang={language}):"
    ]

    if "irrig" in lower or "water" in lower or "moist" in lower:
        parts.append(
            f"Your parcel uses {irrig['name']} (efficiency {int(irrig['application_efficiency'] * 100)}%) "
            f"on {soil['name']} (Field Capacity {soil['theta_fc_pct']}%, Wilting Point {soil['theta_wp_pct']}%). "
            f"{irrig['notes']}"
        )
    elif "soil" in lower or "fert" in lower or "root" in lower:
        parts.append(
            f"{soil['name']} holds {soil['available_water_capacity_mm_per_m']} mm/m available water "
            f"with max {crop_name} root depth up to {crop_spec['aquacrop']['z_max_m']} m."
        )
    else:
        parts.append(
            f"{crop_name} thermal bounds: Tbase={crop_spec['thermal']['t_base_c']}°C, "
            f"recommended irrigation methods: {', '.join(crop_spec['recommended_irrigation'])}."
        )

    if sim_sum:
        parts.append(
            f"Latest {sim_sum['engine']} simulation ({ctx.get('growth_stage')} stage) projects "
            f"{sim_sum['estimated_yield_t_ha']} t/ha with {sim_sum['total_etc_mm']} mm crop ET "
            f"and {sim_sum['water_stress_days']} water-stress days."
        )

    return " ".join(parts)


async def handle_assistant_message(
    db: AsyncSession,
    user_id: uuid.UUID,
    message: str,
    language: str,
    farm_id: uuid.UUID | None = None,
    fallback_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    settings = get_settings()
    ctx, sources = await _gather_farm_context(db, user_id, farm_id, fallback_context=fallback_context)

    convo = await db.scalar(
        select(AssistantConversation)
        .where(
            AssistantConversation.user_id == user_id,
            AssistantConversation.farm_id == farm_id,
        )
        .order_by(desc(AssistantConversation.updated_at))
    )
    if not convo:
        convo = AssistantConversation(user_id=user_id, farm_id=farm_id, language=language)
        db.add(convo)
        await db.flush()

    db.add(AssistantMessage(conversation_id=convo.id, role="user", content=message.strip()))

    reply_text: str | None = None
    if settings.LLM_PROVIDER == "gemini" and settings.GEMINI_API_KEY:
        try:
            from google import genai

            client = genai.Client(api_key=settings.GEMINI_API_KEY)
            prompt = (
                f"You are AgroTwin Agronomist Assistant. Reply in language '{language}'. "
                f"Use ONLY verified farm facts below and never invent satellite data or market prices.\n"
                f"Farm Context: {ctx}\nUser Question: {message}"
            )
            primary_model = settings.GEMINI_MODEL or "gemini-3.5-flash-lite"
            for candidate_model in dict.fromkeys([primary_model, "gemini-3-flash-preview"]):
                try:
                    resp = client.models.generate_content(
                        model=candidate_model,
                        contents=prompt,
                    )
                    reply_text = (resp.text or "").strip() or None
                    if reply_text:
                        sources.append(f"Gemini Agronomic Reasoning ({candidate_model})")
                        break
                except Exception:
                    continue
        except Exception:
            reply_text = None
    elif settings.LLM_PROVIDER == "openai" and settings.OPENAI_API_KEY:
        try:
            from openai import OpenAI

            client = OpenAI(api_key=settings.OPENAI_API_KEY)
            completion = client.chat.completions.create(
                model="gpt-4o-mini",
                messages=[
                    {
                        "role": "system",
                        "content": (
                            f"You are AgroTwin Agronomist Assistant. Reply in language '{language}'. "
                            f"Use ONLY verified farm context: {ctx}"
                        ),
                    },
                    {"role": "user", "content": message},
                ],
            )
            reply_text = completion.choices[0].message.content
            sources.append("OpenAI Agronomic Reasoning (Grounded)")
        except Exception:
            reply_text = None

    if not reply_text:
        reply_text = _build_grounded_advisory_reply(message, ctx, language)

    db.add(
        AssistantMessage(
            conversation_id=convo.id, role="assistant", content=reply_text, sources_json=sources
        )
    )
    await db.commit()

    return {
        "conversation_id": str(convo.id),
        "reply": reply_text,
        "sources": sources,
        "llm_mode": settings.LLM_PROVIDER,
    }
