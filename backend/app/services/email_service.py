"""Transactional email service (SMTP in production/Mailpit; safe non-delivery flag when unconfigured)."""

import logging
import smtplib
from email.message import EmailMessage

import anyio

from app.config.settings import get_settings

logger = logging.getLogger(__name__)


def _send_smtp_sync(to_email: str, subject: str, html_body: str, text_body: str) -> bool:
    settings = get_settings()
    if not settings.SMTP_HOST:
        logger.info("SMTP_HOST not configured; skipping outbound email to %s (%s).", to_email, subject)
        return False

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.EMAIL_FROM
    msg["To"] = to_email
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as client:
        if settings.SMTP_USE_TLS:
            client.starttls()
        if settings.SMTP_USER and settings.SMTP_PASSWORD:
            client.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        client.send_message(msg)
    return True


async def send_verification_email(to_email: str, full_name: str, token: str) -> bool:
    settings = get_settings()
    verify_url = f"{settings.FRONTEND_BASE_URL}/login?verify_token={token}"
    subject = "Verify your AgroTwin account"
    text = f"Hello {full_name},\n\nVerify your AgroTwin account: {verify_url}\n"
    html = (
        f"<p>Hello {full_name},</p>"
        f"<p>Welcome to <strong>AgroTwin</strong>. Click below to verify your email:</p>"
        f'<p><a href="{verify_url}">Verify Email Address</a></p>'
    )
    try:
        return await anyio.to_thread.run_sync(_send_smtp_sync, to_email, subject, html, text)
    except Exception as exc:
        logger.warning("Failed sending verification email to %s: %s", to_email, exc)
        return False


async def send_password_reset_email(to_email: str, full_name: str, token: str) -> bool:
    settings = get_settings()
    reset_url = f"{settings.FRONTEND_BASE_URL}/login?reset_token={token}"
    subject = "Reset your AgroTwin password"
    text = f"Hello {full_name},\n\nReset your AgroTwin password: {reset_url}\n"
    html = (
        f"<p>Hello {full_name},</p>"
        f"<p>A password reset was requested for your AgroTwin account.</p>"
        f'<p><a href="{reset_url}">Reset Password</a></p>'
    )
    try:
        return await anyio.to_thread.run_sync(_send_smtp_sync, to_email, subject, html, text)
    except Exception as exc:
        logger.warning("Failed sending password reset email to %s: %s", to_email, exc)
        return False
