"""Core ML models (Yield RF/XGBoost + Leaf Disease CNN) and platform records."""

import uuid

from sqlalchemy import Boolean, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, GUID, JSONVariant, TimestampMixin, UUIDPrimaryKeyMixin


class YieldPrediction(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Academic Core Deliverable: RF / XGBoost yield prediction + SHAP attribution."""

    __tablename__ = "yield_predictions"

    farm_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    model_type: Mapped[str] = mapped_column(String(32), nullable=False)  # random_forest | xgboost
    model_version: Mapped[str] = mapped_column(String(64), nullable=False)
    feature_vector_json: Mapped[dict] = mapped_column(JSONVariant(), nullable=False)
    predicted_yield_t_ha: Mapped[float] = mapped_column(Float, nullable=False)
    total_production_tonnes: Mapped[float] = mapped_column(Float, nullable=False)
    confidence_low_t_ha: Mapped[float] = mapped_column(Float, nullable=False)
    confidence_high_t_ha: Mapped[float] = mapped_column(Float, nullable=False)
    validation_metrics_json: Mapped[dict] = mapped_column(JSONVariant(), nullable=False)
    shap_values_json: Mapped[dict] = mapped_column(JSONVariant(), nullable=False)


class DiseaseScan(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Academic Core Deliverable: MobileNetV2 leaf disease inference + Grad-CAM."""

    __tablename__ = "disease_scans"

    farm_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("farms.id", ondelete="SET NULL"), nullable=True, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    crop_type: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    image_path: Mapped[str] = mapped_column(String(512), nullable=False)
    gradcam_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    predicted_class: Mapped[str] = mapped_column(String(120), nullable=False)
    confidence_score: Mapped[float] = mapped_column(Float, nullable=False)
    is_uncertain: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    severity_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    top_probabilities_json: Mapped[dict] = mapped_column(JSONVariant(), nullable=False)
    model_version: Mapped[str] = mapped_column(String(64), nullable=False)
    advisory_json: Mapped[dict | None] = mapped_column(JSONVariant(), nullable=True)


class Report(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Generated PDF digital twin dossiers."""

    __tablename__ = "reports"

    farm_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    simulation_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("crop_simulations.id", ondelete="SET NULL"), nullable=True
    )
    yield_prediction_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("yield_predictions.id", ondelete="SET NULL"), nullable=True
    )
    disease_scan_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("disease_scans.id", ondelete="SET NULL"), nullable=True
    )
    language: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    file_path: Mapped[str] = mapped_column(String(512), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="completed")


class AssistantConversation(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Agronomic AI Assistant chat thread."""

    __tablename__ = "assistant_conversations"

    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    farm_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("farms.id", ondelete="SET NULL"), nullable=True
    )
    language: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    title: Mapped[str] = mapped_column(String(180), nullable=False, default="Agronomic Consultation")


class AssistantMessage(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Message row inside an assistant thread."""

    __tablename__ = "assistant_messages"

    conversation_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("assistant_conversations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False)  # user | assistant
    content: Mapped[str] = mapped_column(Text, nullable=False)
    sources_json: Mapped[list | None] = mapped_column(JSONVariant(), nullable=True)
    token_count: Mapped[int | None] = mapped_column(Integer, nullable=True)


class TranslationOverride(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Runtime/curated backend i18n dictionary entries and user-facing labels."""

    __tablename__ = "translation_overrides"

    language: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    key: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)


class ContactInquiry(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Homepage Contact Us inquiries persisted securely."""

    __tablename__ = "contact_inquiries"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    subject: Mapped[str] = mapped_column(String(180), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    language: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
