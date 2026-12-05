"""FastAPI dependencies for authentication, RBAC authorization, and CSRF validation."""

import uuid
from collections.abc import Callable

import jwt
from fastapi import Cookie, Depends, Header, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AgroTwinError
from app.core.security import decode_access_token, verify_csrf_token
from app.database.session import get_db
from app.models.user import User


ACCESS_COOKIE_NAME = "agrotwin_access_token"
REFRESH_COOKIE_NAME = "agrotwin_refresh_token"
CSRF_COOKIE_NAME = "agrotwin_csrf_token"


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
    authorization: str | None = Header(default=None),
    access_cookie: str | None = Cookie(default=None, alias=ACCESS_COOKIE_NAME),
    csrf_cookie: str | None = Cookie(default=None, alias=CSRF_COOKIE_NAME),
    x_csrf_token: str | None = Header(default=None, alias="X-CSRF-Token"),
) -> User:
    """Resolve authenticated user via Bearer token or HTTP-only session cookie."""
    token: str | None = None
    used_cookie_auth = False

    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
    elif access_cookie:
        token = access_cookie
        used_cookie_auth = True

    if not token:
        raise AgroTwinError(
            detail="Authentication required.", status_code=401, code="NOT_AUTHENTICATED"
        )

    # Enforce double-submit CSRF check on cookie-authenticated mutations when CSRF cookie is present.
    if used_cookie_auth and request.method in {"POST", "PUT", "PATCH", "DELETE"} and csrf_cookie:
        if x_csrf_token and not verify_csrf_token(csrf_cookie, x_csrf_token):
            raise AgroTwinError(detail="Invalid CSRF token.", status_code=403, code="CSRF_FAILED")

    try:
        payload = decode_access_token(token)
        user_id = uuid.UUID(str(payload["sub"]))
    except (jwt.PyJWTError, ValueError, KeyError):
        raise AgroTwinError(
            detail="Invalid or expired access token.", status_code=401, code="INVALID_TOKEN"
        )

    user = await db.scalar(select(User).where(User.id == user_id))
    if not user or not user.is_active:
        raise AgroTwinError(
            detail="User account not found or inactive.", status_code=401, code="ACCOUNT_INACTIVE"
        )
    return user


def require_roles(*roles: str) -> Callable[[User], User]:
    """Role-based access control dependency factory."""

    async def _guard(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in roles:
            raise AgroTwinError(
                detail="Insufficient permissions for this resource.",
                status_code=403,
                code="FORBIDDEN",
            )
        return current_user

    return _guard
