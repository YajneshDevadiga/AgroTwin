"""Crop simulation runs, daily scientific timeline states, and scenario comparisons."""

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, GUID, JSONVariant, TimestampMixin, UUIDPrimaryKeyMixin


class CropSimulation(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Parent metadata record for an AquaCrop-OSPy / FAO-56 simulation job."""

    __tablename__ = "crop_simulations"

    farm_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    engine: Mapped[str] = mapped_column(String(40), nullable=False, default="aquacrop_ospy")
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="queued")
    celery_task_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    progress_pct: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    growth_stage_current: Mapped[str | None] = mapped_column(String(48), nullable=True)
    days_after_sowing: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    summary_json: Mapped[dict | None] = mapped_column(JSONVariant(), nullable=True)
    scene_state_json: Mapped[dict | None] = mapped_column(JSONVariant(), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    daily_states: Mapped[list["SimulationDailyState"]] = relationship(
        back_populates="simulation", cascade="all, delete-orphan"
    )


class SimulationDailyState(Base, UUIDPrimaryKeyMixin):
    """Daily physiological and hydrological output row."""

    __tablename__ = "simulation_daily_states"

    simulation_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("crop_simulations.id", ondelete="CASCADE"), nullable=False
    )
    day_index: Mapped[int] = mapped_column(Integer, nullable=False)
    sim_date: Mapped[date] = mapped_column(Date, nullable=False)
    growth_stage: Mapped[str] = mapped_column(String(48), nullable=False)
    gdd_cum: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    canopy_cover_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    lai: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    plant_height_m: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    root_depth_m: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    soil_moisture_top_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    soil_moisture_root_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    ponded_depth_mm: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    et0_mm: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    etc_mm: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    irrigation_mm: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    rain_mm: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    water_stress_idx: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    temp_stress_idx: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    biomass_t_ha: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)

    simulation: Mapped["CropSimulation"] = relationship(back_populates="daily_states")

    __table_args__ = (Index("ix_sim_daily_sim_day", "simulation_id", "day_index", unique=True),)


class Scenario(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Saved 'what-if' scenario comparison configuration and deltas."""

    __tablename__ = "scenarios"

    farm_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    baseline_simulation_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("crop_simulations.id", ondelete="SET NULL"), nullable=True
    )
    scenario_simulation_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("crop_simulations.id", ondelete="SET NULL"), nullable=True
    )
    overrides_json: Mapped[dict] = mapped_column(JSONVariant(), nullable=False)
    comparison_delta_json: Mapped[dict | None] = mapped_column(JSONVariant(), nullable=True)
