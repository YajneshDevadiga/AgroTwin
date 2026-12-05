"""Mobile-first Authentication API router: register, login, refresh rotation, logout, SMS reset link."""

from fastapi import APIRouter, Cookie, Depends, Header, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    get_current_user,
)
from app.config.settings import get_settings
from app.core.rate_limit import rate_limiter
from app.core.security import create_csrf_token
from app.database.session import get_db
from app.models.user import User
from app.schemas.auth import (
    AuthSessionResponse,
    AuthUserDTO,
    LoginRequest,
    OkResponse,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    RegisterRequest,
)
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _set_auth_cookies(
    response: Response,
    access_token: str,
    access_ttl: int,
    refresh_token: str,
    refresh_ttl: int,
) -> None:
    settings = get_settings()
    common = {
        "secure": settings.COOKIE_SECURE,
        "samesite": settings.COOKIE_SAMESITE,
        "domain": settings.COOKIE_DOMAIN or None,
    }
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        max_age=access_ttl,
        httponly=True,
        path="/",
        **common,
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=refresh_ttl,
        httponly=True,
        path=f"{settings.API_V1_PREFIX}/auth",
        **common,
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=create_csrf_token(),
        max_age=refresh_ttl,
        httponly=False,
        path="/",
        **common,
    )


def _clear_auth_cookies(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(ACCESS_COOKIE_NAME, path="/", domain=settings.COOKIE_DOMAIN or None)
    response.delete_cookie(
        REFRESH_COOKIE_NAME,
        path=f"{settings.API_V1_PREFIX}/auth",
        domain=settings.COOKIE_DOMAIN or None,
    )
    response.delete_cookie(CSRF_COOKIE_NAME, path="/", domain=settings.COOKIE_DOMAIN or None)


@router.post(
    "/register",
    response_model=AuthSessionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limiter("auth_register", max_requests=12, window_seconds=300))],
)
async def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    user_agent: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> AuthSessionResponse:
    ip = request.client.host if request.client else None
    user, access_token, access_ttl, refresh_token, refresh_ttl = await auth_service.register_user(
        db=db,
        username=payload.username,
        country_code=payload.country_code,
        mobile_number=payload.mobile_number,
        password=payload.password,
        preferred_language=payload.preferred_language,
        ip_address=ip,
        device_info=user_agent,
    )
    _set_auth_cookies(response, access_token, access_ttl, refresh_token, refresh_ttl)
    return AuthSessionResponse(
        user=auth_service.user_to_dto(user),
        access_token=access_token,
        expires_in=access_ttl,
        verificationRequired=False,
    )


@router.post(
    "/login",
    response_model=AuthSessionResponse,
    dependencies=[Depends(rate_limiter("auth_login", max_requests=10, window_seconds=300))],
)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    user_agent: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> AuthSessionResponse:
    ip = request.client.host if request.client else None
    user, access_token, access_ttl, refresh_token, refresh_ttl = await auth_service.login_user(
        db=db,
        country_code=payload.country_code,
        mobile_number=payload.mobile_number,
        password=payload.password,
        remember_me=payload.remember_me,
        ip_address=ip,
        device_info=user_agent,
    )
    _set_auth_cookies(response, access_token, access_ttl, refresh_token, refresh_ttl)
    return AuthSessionResponse(
        user=auth_service.user_to_dto(user),
        access_token=access_token,
        expires_in=access_ttl,
        verificationRequired=False,
    )


@router.post("/refresh", response_model=AuthSessionResponse)
async def refresh(
    request: Request,
    response: Response,
    refresh_cookie: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
    user_agent: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> AuthSessionResponse:
    ip = request.client.host if request.client else None
    user, access_token, access_ttl, refresh_token, refresh_ttl = (
        await auth_service.refresh_user_session(
            db=db,
            raw_refresh_token=refresh_cookie,
            ip_address=ip,
            device_info=user_agent,
        )
    )
    _set_auth_cookies(response, access_token, access_ttl, refresh_token, refresh_ttl)
    return AuthSessionResponse(
        user=auth_service.user_to_dto(user),
        access_token=access_token,
        expires_in=access_ttl,
        verificationRequired=False,
    )


@router.post("/logout", response_model=OkResponse)
async def logout(
    response: Response,
    refresh_cookie: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
    db: AsyncSession = Depends(get_db),
) -> OkResponse:
    await auth_service.revoke_refresh_session(db, refresh_cookie)
    _clear_auth_cookies(response)
    return OkResponse(ok=True, message="Signed out cleanly.")


@router.get("/me")
async def me(current_user: User = Depends(get_current_user)) -> dict[str, AuthUserDTO]:
    return {"user": auth_service.user_to_dto(current_user)}


@router.post(
    "/forgot-password",
    response_model=OkResponse,
    dependencies=[Depends(rate_limiter("auth_forgot_password", max_requests=5, window_seconds=900))],
)
@router.post(
    "/password-reset",
    response_model=OkResponse,
    dependencies=[Depends(rate_limiter("auth_password_reset", max_requests=5, window_seconds=900))],
)
async def forgot_password(
    payload: PasswordResetRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> OkResponse:
    ip = request.client.host if request.client else None
    await auth_service.request_password_reset_sms(
        db=db,
        country_code=payload.country_code,
        mobile_number=payload.mobile_number,
        ip_address=ip,
    )
    return OkResponse(
        ok=True,
        message="If an account is registered with that mobile number, a secure single-use password reset link has been sent via SMS.",
    )


@router.get("/reset-password/validate")
async def validate_password_reset_link(
    token: str = Query(..., min_length=16, max_length=256),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    valid = await auth_service.validate_reset_token(db, token)
    return {"valid": valid}


@router.post(
    "/reset-password",
    response_model=OkResponse,
    dependencies=[Depends(rate_limiter("auth_reset_confirm", max_requests=10, window_seconds=900))],
)
async def reset_password(
    payload: PasswordResetConfirmRequest, db: AsyncSession = Depends(get_db)
) -> OkResponse:
    await auth_service.reset_password_with_token(db, payload.token, payload.new_password)
    return OkResponse(ok=True, message="Password updated successfully. You may now sign in.")
