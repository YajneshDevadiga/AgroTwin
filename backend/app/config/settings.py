"""Centralized Pydantic configuration for the AgroTwin backend."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Typed environment settings with startup validation."""

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    APP_NAME: str = "AgroTwin API"
    APP_ENV: Literal["development", "staging", "production", "test"] = "development"
    DEBUG: bool = False
    API_V1_PREFIX: str = "/api/v1"

    SECRET_KEY: str = "agrotwin-dev-only-secret-key-change-in-prod-32"
    JWT_SECRET_KEY: str = "agrotwin-dev-only-jwt-secret-key-change-prod-32"
    JWT_REFRESH_SECRET_KEY: str = "agrotwin-dev-only-refresh-key-change-prod-32"
    CSRF_SECRET_KEY: str = "agrotwin-dev-only-csrf-secret-key-change-prod-32"

    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14
    REFRESH_TOKEN_REMEMBER_DAYS: int = 30
    EMAIL_VERIFY_TOKEN_EXPIRE_HOURS: int = 24
    PASSWORD_RESET_TOKEN_EXPIRE_HOURS: int = 2
    PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: int = 15

    # Transactional SMS Provider (Twilio / Vonage / Webhook) for single-use password reset links
    SMS_PROVIDER: Literal["disabled", "twilio", "vonage", "webhook"] = "disabled"
    TWILIO_ACCOUNT_SID: str = ""
    TWILIO_AUTH_TOKEN: str = ""
    TWILIO_FROM_NUMBER: str = ""
    VONAGE_API_KEY: str = ""
    VONAGE_API_SECRET: str = ""
    VONAGE_FROM_NAME: str = "AgroTwin"
    SMS_WEBHOOK_URL: str = ""
    SMS_WEBHOOK_AUTH_TOKEN: str = ""

    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: Literal["lax", "strict", "none"] = "lax"
    COOKIE_DOMAIN: str | None = None

    ALLOWED_ORIGINS: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "https://pranam4.github.io",
        ]
    )

    # Database: PostgreSQL+PostGIS in production/Docker; local SQLite only for isolated dev/test
    DATABASE_URL: str = f"sqlite+aiosqlite:///{(BACKEND_ROOT / 'storage' / 'agrotwin_dev.db').as_posix()}"
    DATABASE_SYNC_URL: str = f"sqlite:///{(BACKEND_ROOT / 'storage' / 'agrotwin_dev.db').as_posix()}"
    DB_ECHO: bool = False

    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str = "redis://localhost:6379/1"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/2"

    STORAGE_BACKEND: Literal["local", "s3"] = "local"
    STORAGE_LOCAL_DIR: Path = BACKEND_ROOT / "storage"
    MAX_LEAF_UPLOAD_BYTES: int = 10 * 1024 * 1024

    OPEN_METEO_BASE_URL: str = "https://api.open-meteo.com/v1"
    OPEN_METEO_ARCHIVE_URL: str = "https://archive-api.open-meteo.com/v1"
    OPEN_METEO_GEOCODING_URL: str = "https://geocoding-api.open-meteo.com/v1"
    NOMINATIM_BASE_URL: str = "https://nominatim.openstreetmap.org"
    NOMINATIM_USER_AGENT: str = "AgroTwin/1.0 (contact@agrotwin.local)"
    OPEN_ELEVATION_URL: str = "https://api.open-elevation.com/api/v1/lookup"
    WEATHER_CACHE_TTL_SECONDS: int = 1800

    SMTP_HOST: str = ""
    SMTP_PORT: int = 1025
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_USE_TLS: bool = False
    EMAIL_FROM: str = "noreply@agrotwin.local"
    FRONTEND_BASE_URL: str = "http://localhost:5173"

    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""

    LLM_PROVIDER: Literal["disabled", "gemini", "openai"] = "disabled"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    OPENAI_API_KEY: str = ""

    # Hybrid Plant Disease Vision AI Configuration
    DISEASE_AI_PROVIDER: Literal["disabled", "gemini", "openai", "kindwise"] = "disabled"
    DISEASE_AI_API_KEY: str = ""
    DISEASE_AI_MODEL: str = "gemini-3.5-flash-lite"
    DISEASE_ANALYSIS_MODE: Literal["hybrid", "online_ai", "local_cnn"] = "hybrid"
    ENABLE_LOCAL_CNN: bool = True
    ENABLE_ONLINE_VISION: bool = True
    ENABLE_KNOWLEDGE_RETRIEVAL: bool = True
    KINDWISE_API_KEY: str = ""

    YIELD_MODEL_DIR: Path = BACKEND_ROOT / "trained_models" / "yield"
    DISEASE_MODEL_DIR: Path = BACKEND_ROOT / "trained_models" / "disease"
    DISEASE_UNCERTAINTY_THRESHOLD: float = 0.58

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        if self.APP_ENV == "production":
            insecure = (
                self.SECRET_KEY.startswith("agrotwin-dev")
                or self.JWT_SECRET_KEY.startswith("agrotwin-dev")
                or self.JWT_REFRESH_SECRET_KEY.startswith("agrotwin-dev")
                or "CHANGE_ME" in self.SECRET_KEY
            )
            if insecure:
                raise ValueError("Production APP_ENV requires non-default cryptographic secrets.")
            if not self.DATABASE_URL.startswith("postgresql"):
                raise ValueError("Production APP_ENV requires a PostgreSQL + PostGIS DATABASE_URL.")
        return self

    @property
    def is_postgres(self) -> bool:
        return self.DATABASE_URL.startswith("postgresql")

    @property
    def google_oauth_enabled(self) -> bool:
        return bool(self.GOOGLE_CLIENT_ID and self.GOOGLE_CLIENT_SECRET)

    @property
    def effective_disease_ai_provider(self) -> str:
        if self.DISEASE_AI_PROVIDER != "disabled":
            return self.DISEASE_AI_PROVIDER
        if self.GEMINI_API_KEY:
            return "gemini"
        if self.OPENAI_API_KEY:
            return "openai"
        if self.KINDWISE_API_KEY:
            return "kindwise"
        return "disabled"

    @property
    def effective_disease_ai_key(self) -> str:
        if self.DISEASE_AI_API_KEY:
            return self.DISEASE_AI_API_KEY
        provider = self.effective_disease_ai_provider
        if provider == "gemini":
            return self.GEMINI_API_KEY
        if provider == "openai":
            return self.OPENAI_API_KEY
        if provider == "kindwise":
            return self.KINDWISE_API_KEY
        return ""


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()
    settings.STORAGE_LOCAL_DIR.mkdir(parents=True, exist_ok=True)
    for sub in ("uploads", "gradcam", "reports"):
        (settings.STORAGE_LOCAL_DIR / sub).mkdir(parents=True, exist_ok=True)
    return settings
