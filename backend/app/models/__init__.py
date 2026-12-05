"""Export all SQLAlchemy ORM models for Alembic metadata discovery."""

from app.database.base import Base
from app.models.farm import Farm, WeatherAlert, WeatherCache
from app.models.ml import (
    AssistantConversation,
    AssistantMessage,
    ContactInquiry,
    DiseaseScan,
    Report,
    TranslationOverride,
    YieldPrediction,
)
from app.models.simulation import CropSimulation, Scenario, SimulationDailyState
from app.models.user import AccountToken, AuditLog, AuthSession, Notification, OAuthAccount, User

__all__ = [
    "AccountToken",
    "AssistantConversation",
    "AssistantMessage",
    "AuditLog",
    "AuthSession",
    "Base",
    "ContactInquiry",
    "CropSimulation",
    "DiseaseScan",
    "Farm",
    "Notification",
    "OAuthAccount",
    "Report",
    "Scenario",
    "SimulationDailyState",
    "TranslationOverride",
    "User",
    "WeatherAlert",
    "WeatherCache",
    "YieldPrediction",
]
