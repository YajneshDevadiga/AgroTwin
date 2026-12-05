"""Mobile-first authentication, rotating session management, SMS password reset, and audit service."""

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError
from app.core.phone import normalize_mobile_number
from app.core.security import (
    create_access_token,
    generate_opaque_token,
    hash_opaque_token,
    hash_password,
    password_needs_rehash,
    verify_password,
)
from app.models.user import AccountToken, AuditLog, AuthSession, Notification, User
from app.schemas.auth import AuthUserDTO
from app.services.sms_service import send_password_reset_sms


def user_to_dto(user: User) -> AuthUserDTO:
    return AuthUserDTO(
        id=user.id,
        name=user.full_name,
        username=user.full_name,
        mobileNumber=user.mobile_number,
        countryCode=user.country_code,
        email=user.email,
        role=user.role,
        preferredLanguage=user.preferred_language,
        preferredLandUnit=user.preferred_land_unit,
        isVerified=True,
        emailVerified=True,
    )


async def record_audit(
    db: AsyncSession,
    action: str,
    resource_type: str,
    user_id: uuid.UUID | None = None,
    resource_id: str | None = None,
    ip_address: str | None = None,
    metadata: dict | None = None,
) -> None:
    db.add(
        AuditLog(
            user_id=user_id,
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            ip_address=ip_address,
            metadata_json=metadata,
        )
    )


async def _issue_session_tokens(
    db: AsyncSession,
    user: User,
    remember_me: bool,
    device_info: str | None,
    ip_address: str | None,
) -> tuple[str, int, str, int]:
    """Create access JWT and persistent rotating refresh token.

    Returns (access_token, access_ttl_sec, raw_refresh_token, refresh_ttl_sec).
    """
    settings = get_settings()
    access_token, access_ttl = create_access_token(user.id, user.role)
    raw_refresh = generate_opaque_token(48)
    refresh_days = (
        settings.REFRESH_TOKEN_REMEMBER_DAYS if remember_me else settings.REFRESH_TOKEN_EXPIRE_DAYS
    )
    expires_at = datetime.now(timezone.utc) + timedelta(days=refresh_days)
    db.add(
        AuthSession(
            user_id=user.id,
            refresh_token_hash=hash_opaque_token(raw_refresh),
            device_info=(device_info or "")[:250] or None,
            ip_address=ip_address,
            remember_me=remember_me,
            expires_at=expires_at,
        )
    )
    return access_token, access_ttl, raw_refresh, int(timedelta(days=refresh_days).total_seconds())


async def register_user(
    db: AsyncSession,
    username: str,
    country_code: str,
    mobile_number: str,
    password: str,
    preferred_language: str,
    ip_address: str | None,
    device_info: str | None,
) -> tuple[User, str, int, str, int]:
    e164_mobile, norm_cc = normalize_mobile_number(mobile_number, country_code)

    existing = await db.scalar(select(User).where(User.mobile_number == e164_mobile))
    if existing:
        raise AgroTwinError(
            detail="An account with this mobile number already exists.",
            status_code=409,
            code="MOBILE_ALREADY_REGISTERED",
        )

    clean_username = username.strip()
    user = User(
        email=None,
        mobile_number=e164_mobile,
        country_code=norm_cc,
        password_hash=hash_password(password),
        full_name=clean_username,
        role="farmer",
        preferred_language=preferred_language or "en",
        preferred_land_unit="hectares",
        is_verified=True,
        is_active=True,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    await db.flush()

    db.add(
        Notification(
            user_id=user.id,
            category="account",
            severity="info",
            title="Welcome to AgroTwin",
            body="Configure your first farm parcel in Farm Inputs to unlock scientific simulation and yield insights.",
        )
    )
    await record_audit(
        db,
        action="user.registered",
        resource_type="user",
        user_id=user.id,
        resource_id=str(user.id),
        ip_address=ip_address,
    )
    access_token, access_ttl, raw_refresh, refresh_ttl = await _issue_session_tokens(
        db, user, remember_me=True, device_info=device_info, ip_address=ip_address
    )
    await db.commit()
    await db.refresh(user)
    return user, access_token, access_ttl, raw_refresh, refresh_ttl


async def login_user(
    db: AsyncSession,
    country_code: str,
    mobile_number: str,
    password: str,
    remember_me: bool,
    ip_address: str | None,
    device_info: str | None,
) -> tuple[User, str, int, str, int]:
    e164_mobile, _ = normalize_mobile_number(mobile_number, country_code)
    user = await db.scalar(select(User).where(User.mobile_number == e164_mobile))
    if not user or not verify_password(password, user.password_hash):
        await record_audit(
            db,
            action="auth.login_failed",
            resource_type="user",
            ip_address=ip_address,
            metadata={"mobile_suffix": e164_mobile[-4:]},
        )
        await db.commit()
        raise AgroTwinError(
            detail="Invalid mobile number or password.",
            status_code=401,
            code="INVALID_CREDENTIALS",
        )
    if not user.is_active:
        raise AgroTwinError(
            detail="This account has been deactivated.",
            status_code=403,
            code="ACCOUNT_DISABLED",
        )

    if user.password_hash and password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    user.last_login_at = datetime.now(timezone.utc)

    await record_audit(
        db,
        action="auth.login",
        resource_type="user",
        user_id=user.id,
        resource_id=str(user.id),
        ip_address=ip_address,
    )
    access_token, access_ttl, raw_refresh, refresh_ttl = await _issue_session_tokens(
        db, user, remember_me=remember_me, device_info=device_info, ip_address=ip_address
    )
    await db.commit()
    await db.refresh(user)
    return user, access_token, access_ttl, raw_refresh, refresh_ttl


async def refresh_user_session(
    db: AsyncSession,
    raw_refresh_token: str | None,
    ip_address: str | None,
    device_info: str | None,
) -> tuple[User, str, int, str, int]:
    if not raw_refresh_token:
        raise AgroTwinError(detail="Missing refresh token.", status_code=401, code="MISSING_REFRESH")

    token_hash = hash_opaque_token(raw_refresh_token)
    session_row = await db.scalar(
        select(AuthSession).where(AuthSession.refresh_token_hash == token_hash)
    )
    now = datetime.now(timezone.utc)

    if not session_row:
        raise AgroTwinError(detail="Invalid refresh session.", status_code=401, code="INVALID_REFRESH")

    if session_row.revoked_at is not None:
        await db.execute(
            update(AuthSession)
            .where(AuthSession.user_id == session_row.user_id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await record_audit(
            db,
            action="auth.refresh_reuse_revoked",
            resource_type="auth_session",
            user_id=session_row.user_id,
            ip_address=ip_address,
        )
        await db.commit()
        raise AgroTwinError(
            detail="Session expired or compromised. Please sign in again.",
            status_code=401,
            code="SESSION_REVOKED",
        )

    expires_at = session_row.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        raise AgroTwinError(detail="Refresh session expired.", status_code=401, code="SESSION_EXPIRED")

    user = await db.scalar(select(User).where(User.id == session_row.user_id))
    if not user or not user.is_active:
        raise AgroTwinError(detail="User account inactive.", status_code=401, code="ACCOUNT_DISABLED")

    session_row.revoked_at = now
    access_token, access_ttl, new_refresh, refresh_ttl = await _issue_session_tokens(
        db, user, remember_me=session_row.remember_me, device_info=device_info, ip_address=ip_address
    )
    await db.commit()
    return user, access_token, access_ttl, new_refresh, refresh_ttl


async def revoke_refresh_session(db: AsyncSession, raw_refresh_token: str | None) -> None:
    if not raw_refresh_token:
        return
    token_hash = hash_opaque_token(raw_refresh_token)
    session_row = await db.scalar(
        select(AuthSession).where(AuthSession.refresh_token_hash == token_hash)
    )
    if session_row and session_row.revoked_at is None:
        session_row.revoked_at = datetime.now(timezone.utc)
        await db.commit()


async def request_password_reset_sms(
    db: AsyncSession, country_code: str, mobile_number: str, ip_address: str | None = None
) -> None:
    e164_mobile, _ = normalize_mobile_number(mobile_number, country_code)
    settings = get_settings()
    if settings.SMS_PROVIDER == "disabled":
        raise AgroTwinError(
            detail=(
                "SMS delivery provider is not configured on this server. Configure SMS_PROVIDER=twilio "
                "(or vonage / webhook) in backend/.env to deliver password reset links via SMS."
            ),
            status_code=503,
            code="SMS_PROVIDER_NOT_CONFIGURED",
        )

    user = await db.scalar(select(User).where(User.mobile_number == e164_mobile))
    if not user:
        # Preserve account enumeration protection while only validating SMS configuration truthfully.
        return

    now = datetime.now(timezone.utc)
    # Invalidate prior unused reset tokens for this account so only the latest SMS link stays active.
    await db.execute(
        update(AccountToken)
        .where(
            AccountToken.user_id == user.id,
            AccountToken.purpose == "reset_password",
            AccountToken.used_at.is_(None),
        )
        .values(used_at=now)
    )

    raw_token = generate_opaque_token(32)
    db.add(
        AccountToken(
            user_id=user.id,
            purpose="reset_password",
            token_hash=hash_opaque_token(raw_token),
            expires_at=now + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES),
        )
    )
    await record_audit(
        db,
        action="auth.password_reset_sms_requested",
        resource_type="user",
        user_id=user.id,
        resource_id=str(user.id),
        ip_address=ip_address,
    )
    await db.commit()

    await send_password_reset_sms(e164_mobile, user.full_name, raw_token)


async def validate_reset_token(db: AsyncSession, raw_token: str) -> bool:
    token_hash = hash_opaque_token(raw_token)
    record = await db.scalar(
        select(AccountToken).where(
            AccountToken.token_hash == token_hash, AccountToken.purpose == "reset_password"
        )
    )
    if not record or record.used_at is not None:
        return False
    now = datetime.now(timezone.utc)
    exp = record.expires_at if record.expires_at.tzinfo else record.expires_at.replace(tzinfo=timezone.utc)
    return exp > now


async def reset_password_with_token(db: AsyncSession, raw_token: str, new_password: str) -> None:
    token_hash = hash_opaque_token(raw_token)
    record = await db.scalar(
        select(AccountToken).where(
            AccountToken.token_hash == token_hash, AccountToken.purpose == "reset_password"
        )
    )
    now = datetime.now(timezone.utc)
    if not record or record.used_at is not None:
        raise AgroTwinError(
            detail="This password reset link is invalid or has already been used.",
            status_code=400,
            code="INVALID_RESET_TOKEN",
        )
    exp = record.expires_at if record.expires_at.tzinfo else record.expires_at.replace(tzinfo=timezone.utc)
    if exp <= now:
        raise AgroTwinError(
            detail="This password reset link has expired. Please request a new SMS reset link.",
            status_code=400,
            code="EXPIRED_RESET_TOKEN",
        )

    user = await db.scalar(select(User).where(User.id == record.user_id))
    if not user:
        raise AgroTwinError(detail="User account not found.", status_code=404, code="NOT_FOUND")

    record.used_at = now
    user.password_hash = hash_password(new_password)
    await db.execute(
        update(AuthSession)
        .where(AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    await record_audit(db, "auth.password_reset_completed", "user", user.id, str(user.id))
    await db.commit()
