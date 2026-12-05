"""Transactional SMS provider integration (Twilio REST API, Vonage SMS API, or HTTP SMS Gateway)."""

import logging
from typing import Any

import httpx

from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError

logger = logging.getLogger(__name__)


def _sms_config_error() -> AgroTwinError:
    return AgroTwinError(
        detail=(
            "SMS delivery provider is not configured on this server. Configure SMS_PROVIDER=twilio "
            "(with TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER), SMS_PROVIDER=vonage, "
            "or SMS_PROVIDER=webhook in backend/.env to send password reset links via SMS."
        ),
        status_code=503,
        code="SMS_PROVIDER_NOT_CONFIGURED",
    )


async def send_sms_message(to_e164: str, body: str) -> dict[str, Any]:
    """Send an SMS message via the configured live SMS provider.

    Raises 503 SMS_PROVIDER_NOT_CONFIGURED when unconfigured — never simulates fake SMS delivery.
    """
    settings = get_settings()
    provider = settings.SMS_PROVIDER

    if provider == "disabled":
        raise _sms_config_error()

    if provider == "twilio":
        sid = settings.TWILIO_ACCOUNT_SID.strip()
        token = settings.TWILIO_AUTH_TOKEN.strip()
        from_num = settings.TWILIO_FROM_NUMBER.strip()
        if not sid or not token or not from_num:
            raise _sms_config_error()

        url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(
                url,
                auth=(sid, token),
                data={"To": to_e164, "From": from_num, "Body": body},
            )
        if resp.status_code >= 400:
            logger.warning("Twilio SMS dispatch failed (%s): %s", resp.status_code, resp.text)
            raise AgroTwinError(
                detail="Failed to dispatch password reset SMS via Twilio. Verify Twilio credentials and destination number.",
                status_code=502,
                code="SMS_DELIVERY_FAILED",
            )
        data = resp.json()
        return {"provider": "twilio", "sid": data.get("sid"), "status": data.get("status")}

    if provider == "vonage":
        api_key = settings.VONAGE_API_KEY.strip()
        api_secret = settings.VONAGE_API_SECRET.strip()
        if not api_key or not api_secret:
            raise _sms_config_error()

        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(
                "https://rest.nexmo.com/sms/json",
                json={
                    "api_key": api_key,
                    "api_secret": api_secret,
                    "from": settings.VONAGE_FROM_NAME or "AgroTwin",
                    "to": to_e164.lstrip("+"),
                    "text": body,
                },
            )
        if resp.status_code >= 400:
            raise AgroTwinError(
                detail="Failed to dispatch password reset SMS via Vonage.",
                status_code=502,
                code="SMS_DELIVERY_FAILED",
            )
        payload = resp.json()
        messages = payload.get("messages") or []
        if messages and str(messages[0].get("status", "0")) != "0":
            err_txt = messages[0].get("error-text") or "Vonage rejected SMS delivery."
            raise AgroTwinError(
                detail=f"Vonage SMS delivery failed: {err_txt}",
                status_code=502,
                code="SMS_DELIVERY_FAILED",
            )
        return {"provider": "vonage", "status": "sent"}

    if provider == "webhook":
        webhook_url = settings.SMS_WEBHOOK_URL.strip()
        if not webhook_url:
            raise _sms_config_error()
        headers = {"Content-Type": "application/json"}
        if settings.SMS_WEBHOOK_AUTH_TOKEN:
            headers["Authorization"] = f"Bearer {settings.SMS_WEBHOOK_AUTH_TOKEN}"
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(
                webhook_url,
                headers=headers,
                json={"to": to_e164, "message": body},
            )
        if resp.status_code >= 400:
            raise AgroTwinError(
                detail=f"SMS webhook provider returned HTTP {resp.status_code}.",
                status_code=502,
                code="SMS_DELIVERY_FAILED",
            )
        return {"provider": "webhook", "status": "sent"}

    raise _sms_config_error()


async def send_password_reset_sms(to_e164: str, username: str, raw_token: str) -> dict[str, Any]:
    """Send an expiring, single-use password reset link via SMS (never plaintext passwords or OTPs)."""
    settings = get_settings()
    reset_url = f"{settings.FRONTEND_BASE_URL.rstrip('/')}/login?reset_token={raw_token}"
    ttl_min = settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES
    body = (
        f"AgroTwin: Hello {username}, reset your password using this single-use link "
        f"(expires in {ttl_min} min): {reset_url}"
    )
    return await send_sms_message(to_e164, body)
