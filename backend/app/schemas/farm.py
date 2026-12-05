"""Pydantic schemas for GIS locations, boundary validation, and farm parcels aligned with frontend FarmProfile."""

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator


SupportedCropLiteral = Literal["rice", "wheat", "maize"]
SoilTypeLiteral = Literal["clay", "loamy", "sandy", "unknown"]
LandShapeLiteral = Literal["rectangular", "square", "irregular"]
LandUnitLiteral = Literal["acres", "hectares", "sqm", "sqft", "bigha", "guntha"]
IrrigationMethodLiteral = Literal[
    "flood",
    "drip",
    "sprinkler",
    "furrow",
    "rainfed",
    "alternate_wetting_drying",
]
IrrigationFrequencyLiteral = Literal[
    "daily",
    "every_3_days",
    "weekly",
    "biweekly",
    "stage_based",
    "rainfed_only",
    "as_needed",
    "unknown",
]
FertilizerLiteral = Literal[
    "none",
    "organic",
    "balanced_npk",
    "urea_split",
    "custom",
    "unknown",
    "low",
    "standard",
    "high",
]


class GlobalLocationDTO(BaseModel):
    label: str | None = None
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    elevationMeters: float | None = None
    country: str | None = "International"
    countryCode: str | None = None
    region: str | None = ""
    state: str | None = ""
    district: str | None = ""
    locality: str | None = ""
    timezone: str | None = None
    climateZone: str | None = ""
    source: str | None = "search"


class LandAreaDTO(BaseModel):
    value: float = Field(gt=0)
    unit: LandUnitLiteral = "hectares"
    hectares: float | None = None


class DimensionsDTO(BaseModel):
    lengthMeters: float | None = Field(default=None, gt=0)
    widthMeters: float | None = Field(default=None, gt=0)


class PolygonValidateRequest(BaseModel):
    coordinates: list[list[float]] = Field(min_length=3)
    declared_area_value: float | None = Field(default=None, gt=0)
    declared_area_unit: LandUnitLiteral = "hectares"


class FarmCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=140)
    location: GlobalLocationDTO
    landArea: LandAreaDTO
    landShape: LandShapeLiteral = "rectangular"
    dimensions: DimensionsDTO | None = None
    polygon: list[dict[str, float]] | None = None
    geoPolygon: list[list[float]] | None = None
    boundaryPolygon: list[list[float]] | None = None
    cropType: SupportedCropLiteral
    sowingDate: date
    soilType: SoilTypeLiteral = "loamy"
    irrigationMethod: IrrigationMethodLiteral = "drip"
    waterSupplyMm: float | None = Field(default=550.0, ge=0.0, le=5000.0)
    irrigationFrequency: IrrigationFrequencyLiteral = "weekly"
    initialSoilMoisture: float | str = "moist"
    initialSoilMoisturePct: float | None = Field(default=None, ge=0.0, le=100.0)
    fertilizerApplication: FertilizerLiteral = "balanced_npk"
    optionalFertilizer: str | None = None
    cropVariety: str | None = None
    scientificParams: dict[str, Any] | None = None

    @model_validator(mode="after")
    def normalize_defaults(self) -> "FarmCreateRequest":
        if self.irrigationMethod == "rainfed":
            self.waterSupplyMm = 0.0
        elif self.waterSupplyMm is None:
            self.waterSupplyMm = 500.0
        if not self.location.country:
            self.location.country = "International"
        return self


class FarmUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=140)
    location: GlobalLocationDTO | None = None
    landArea: LandAreaDTO | None = None
    landShape: LandShapeLiteral | None = None
    dimensions: DimensionsDTO | None = None
    polygon: list[dict[str, float]] | None = None
    geoPolygon: list[list[float]] | None = None
    boundaryPolygon: list[list[float]] | None = None
    cropType: SupportedCropLiteral | None = None
    sowingDate: date | None = None
    soilType: SoilTypeLiteral | None = None
    irrigationMethod: IrrigationMethodLiteral | None = None
    waterSupplyMm: float | None = Field(default=None, ge=0.0, le=5000.0)
    irrigationFrequency: IrrigationFrequencyLiteral | None = None
    initialSoilMoisture: float | str | None = None
    initialSoilMoisturePct: float | None = Field(default=None, ge=0.0, le=100.0)
    fertilizerApplication: FertilizerLiteral | None = None
    optionalFertilizer: str | None = None
    cropVariety: str | None = None
    scientificParams: dict[str, Any] | None = None


class FarmProfileDTO(BaseModel):
    id: uuid.UUID
    name: str
    updatedAt: datetime
    location: GlobalLocationDTO
    landArea: LandAreaDTO
    areaHectares: float
    landShape: str
    dimensions: DimensionsDTO | None = None
    polygon: list[dict[str, float]] | None = None
    geoPolygon: list[list[float]] | None = None
    boundaryPolygon: list[list[float]] | None = None
    boundaryWarning: str | None = None
    cropType: str
    sowingDate: date
    soilType: str
    irrigationMethod: str
    waterSupplyMm: float | None
    irrigationFrequency: str
    initialSoilMoisture: str
    initialSoilMoisturePct: float
    fertilizerApplication: str
    cropVariety: str | None = None
    scientificParams: dict[str, Any] | None = None
