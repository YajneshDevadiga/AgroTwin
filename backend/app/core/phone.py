"""Worldwide E.164 mobile phone validation and normalization utilities."""

import re

from app.core.exceptions import AgroTwinError

_E164_RE = re.compile(r"^\+[1-9]\d{6,14}$")
_COUNTRY_CODE_RE = re.compile(r"^\+[1-9]\d{0,3}$")


def normalize_country_code(country_code: str) -> str:
    """Validate and normalize an ITU international dialing code (e.g. '91' or '+91' -> '+91')."""
    cleaned = re.sub(r"[\s\-()]", "", (country_code or "").strip())
    if not cleaned:
        raise AgroTwinError(
            detail="Please select a valid country code.",
            status_code=422,
            code="INVALID_COUNTRY_CODE",
        )
    if not cleaned.startswith("+"):
        cleaned = f"+{cleaned}"
    if not _COUNTRY_CODE_RE.match(cleaned):
        raise AgroTwinError(
            detail=f"Invalid country dialing code '{country_code}'. Expected format like +1, +44, +91.",
            status_code=422,
            code="INVALID_COUNTRY_CODE",
        )
    return cleaned


def normalize_mobile_number(mobile_number: str, country_code: str | None = None) -> tuple[str, str]:
    """Validate and normalize a mobile number with country code into canonical E.164 format.

    Returns (e164_mobile, normalized_country_code).
    """
    raw = re.sub(r"[\s\-().]", "", (mobile_number or "").strip())
    if not raw:
        raise AgroTwinError(
            detail="Please enter a mobile number.",
            status_code=422,
            code="INVALID_MOBILE_NUMBER",
        )

    if raw.startswith("00"):
        raw = f"+{raw[2:]}"

    if raw.startswith("+"):
        if country_code:
            cc = normalize_country_code(country_code)
            digits_only = re.sub(r"\D", "", raw)
            cc_digits = cc[1:]
            if not digits_only.startswith(cc_digits):
                # User pasted full international number with different prefix -> validate full number directly
                cc = f"+{digits_only[:2]}"
            e164 = f"+{digits_only}"
        else:
            digits_only = re.sub(r"\D", "", raw)
            e164 = f"+{digits_only}"
            cc = f"+{digits_only[:2]}"
    else:
        cc = normalize_country_code(country_code or "+91")
        national_digits = re.sub(r"\D", "", raw).lstrip("0")
        if not national_digits:
            raise AgroTwinError(
                detail="Please enter a valid mobile number.",
                status_code=422,
                code="INVALID_MOBILE_NUMBER",
            )
        # If caller entered country code inside national box cleanly without '+' (e.g. 919876543210 with cc +91 & len >= 12)
        cc_digits = cc[1:]
        if national_digits.startswith(cc_digits) and len(national_digits) > 10:
            e164 = f"+{national_digits}"
        else:
            e164 = f"{cc}{national_digits}"

    if not _E164_RE.match(e164):
        raise AgroTwinError(
            detail="Please enter a valid mobile number (7 to 15 digits including country code).",
            status_code=422,
            code="INVALID_MOBILE_NUMBER",
        )

    return e164, cc
