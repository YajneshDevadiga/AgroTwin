"""Domain exceptions and uniform FastAPI JSON error handlers."""

from typing import Any

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class AgroTwinError(HTTPException):
    """Structured HTTP exception aligned with frontend ApiServiceError."""

    def __init__(
        self,
        detail: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        code: str = "BAD_REQUEST",
    ) -> None:
        super().__init__(status_code=status_code, detail=detail)
        self.code = code


def _format_validation_errors(errors: list[Any]) -> str:
    parts: list[str] = []
    for err in errors:
        if isinstance(err, dict):
            loc = ".".join(str(seg) for seg in (err.get("loc") or []) if seg != "body")
            msg = str(err.get("msg") or "Invalid input")
            parts.append(f"{loc}: {msg}" if loc else msg)
        else:
            parts.append(str(err))
    return "; ".join(parts) if parts else "Request validation failed."


def register_exception_handlers(app: FastAPI) -> None:
    """Register global exception handlers producing clean string {detail, code} payloads."""

    @app.exception_handler(AgroTwinError)
    async def agrotwin_error_handler(_request: Request, exc: AgroTwinError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": str(exc.detail), "code": exc.code},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = jsonable_encoder(list(exc.errors()))
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={
                "detail": _format_validation_errors(errors),
                "code": "VALIDATION_ERROR",
                "validation_errors": errors,
            },
        )
