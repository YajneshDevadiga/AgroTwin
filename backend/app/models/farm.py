"""Farm parcel (PostGIS polygon + 12 farmer inputs) and Weather cache/alert models."""

import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import (
    Base,
    GUID,
    JSONVariant,
    PostGISGeometryFallback,
    TimestampMixin,
    UUIDPrimaryKeyMixin,
)


class Farm(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Farmer field digital twin definition and GIS boundary."""

    __tablename__ = "farms"

    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    crop_type: Mapped[str] = mapped_column(String(16), nullable=False, index=True)  # rice|wheat|maize
    crop_variety: Mapped[str | None] = mapped_column(String(120), nullable=True)
    sowing_date: Mapped[date] = mapped_column(Date, nullable=False)

    land_area_value: Mapped[float] = mapped_column(Float, nullable=False)
    land_area_unit: Mapped[str] = mapped_column(String(16), nullable=False, default="hectares")
    area_hectares: Mapped[float] = mapped_column(Float, nullable=False)
    land_shape: Mapped[str] = mapped_column(String(24), nullable=False, default="rectangular")
    dimensions_json: Mapped[dict | None] = mapped_column(JSONVariant(), nullable=True)
    boundary_geojson: Mapped[dict | None] = mapped_column(JSONVariant(), nullable=True)
    boundary_geom: Mapped[str | None] = mapped_column(
        PostGISGeometryFallback("POLYGON", 4326), nullable=True
    )
    centroid_geom: Mapped[str | None] = mapped_column(
        PostGISGeometryFallback("POINT", 4326), nullable=True
    )

    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    elevation_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    country: Mapped[str] = mapped_column(String(100), nullable=False)
    state: Mapped[str | None] = mapped_column(String(100), nullable=True)
    district: Mapped[str | None] = mapped_column(String(100), nullable=True)
    locality: Mapped[str | None] = mapped_column(String(140), nullable=True)
    climate_zone: Mapped[str | None] = mapped_column(String(64), nullable=True)

    soil_type: Mapped[str] = mapped_column(String(24), nullable=False, default="loamy")
    irrigation_method: Mapped[str] = mapped_column(String(40), nullable=False, default="drip")
    water_supply_mm: Mapped[float] = mapped_column(Float, nullable=False, default=550.0)
    irrigation_frequency: Mapped[str] = mapped_column(String(32), nullable=False, default="weekly")
    initial_soil_moisture_pct: Mapped[float] = mapped_column(Float, nullable=False, default=55.0)
    fertilizer_level: Mapped[str] = mapped_column(String(32), nullable=False, default="standard")
    scientific_params_json: Mapped[dict | None] = mapped_column(JSONVariant(), nullable=True)

    is_deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    user: Mapped["User"] = relationship(back_populates="farms")  # type: ignore[name-defined]


class WeatherCache(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Normalized meteorological & FAO-56 ET0 cache keyed by rounded coordinates."""

    __tablename__ = "weather_cache"

    lat_rounded: Mapped[float] = mapped_column(Float, nullable=False)
    lon_rounded: Mapped[float] = mapped_column(Float, nullable=False)
    provider: Mapped[str] = mapped_column(String(32), nullable=False, default="open-meteo")
    data_type: Mapped[str] = mapped_column(String(24), nullable=False)  # current|forecast|archive
    target_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    et0_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    payload_json: Mapped[dict] = mapped_column(JSONVariant(), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (
        Index("ix_weather_cache_lookup", "lat_rounded", "lon_rounded", "data_type", "target_date"),
    )


class WeatherAlert(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Farm-specific weather hazard warnings."""

    __tablename__ = "weather_alerts"

    farm_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("farms.id", ondelete="CASCADE"), nullable=False, index=True
    )
    alert_type: Mapped[str] = mapped_column(String(48), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    valid_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    valid_until: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
