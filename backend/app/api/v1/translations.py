"""Multilingual translation bundle endpoint backed by verified frontend locale packs + DB overrides."""

import json
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.settings import BACKEND_ROOT
from app.core.exceptions import AgroTwinError
from app.database.session import get_db
from app.models.ml import TranslationOverride

router = APIRouter(prefix="/translations", tags=["Internationalization"])

LOCALES_DIR = BACKEND_ROOT.parent / "frontend" / "src" / "locales"
PRIMARY_LOCALES = {"en", "hi", "kn"}
PACK_LOCALES = {
    "ta", "te", "ml", "mr", "bn", "gu", "pa", "or", "as", "ur", "sa",
    "es", "fr", "de", "pt", "ar", "zh", "ja", "ko", "ru", "id", "ms",
    "vi", "th", "tr", "fa", "sw", "fil", "ne", "si",
}


@router.get("")
async def list_supported_languages() -> dict[str, Any]:
    return {
        "primary": sorted(PRIMARY_LOCALES),
        "packs": sorted(PACK_LOCALES),
        "total_supported": len(PRIMARY_LOCALES | PACK_LOCALES),
        "rtl_languages": ["ar", "fa", "ur"],
    }


@router.get("/{lang}")
async def get_translation_pack(lang: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    code = lang.strip().lower()
    if code not in (PRIMARY_LOCALES | PACK_LOCALES):
        raise AgroTwinError(
            detail=f"Unsupported language code '{lang}'.",
            status_code=404,
            code="UNSUPPORTED_LANGUAGE",
        )

    candidate: Path = (
        LOCALES_DIR / f"{code}.json" if code in PRIMARY_LOCALES else LOCALES_DIR / "packs" / f"{code}.json"
    )
    entries: dict[str, Any] = {}
    if candidate.exists():
        entries = json.loads(candidate.read_text(encoding="utf-8"))

    overrides = (
        await db.scalars(select(TranslationOverride).where(TranslationOverride.language == code))
    ).all()
    for ov in overrides:
        entries[ov.key] = ov.value

    return {
        "language": code,
        "rtl": code in {"ar", "fa", "ur"},
        "entries": entries,
    }
