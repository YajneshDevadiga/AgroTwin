"""Farm digital twin CRUD, GIS boundary normalization, and 3D scene state projection."""

import math
import uuid
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.science_loader import get_crop_spec, get_irrigation_spec, get_soil_spec
from app.core.exceptions import AgroTwinError
from app.gis.geometry import (
    area_to_hectares,
    infer_climate_zone,
    validate_and_measure_polygon,
)
from app.gis.locations_service import lookup_elevation
from app.models.farm import Farm
from app.models.simulation import CropSimulation, SimulationDailyState
from app.schemas.farm import (
    DimensionsDTO,
    FarmCreateRequest,
    FarmProfileDTO,
    FarmUpdateRequest,
    GlobalLocationDTO,
    LandAreaDTO,
)
from app.services.auth_service import record_audit


def _moisture_to_pct_and_label(
    moisture: float | str | None, moisture_pct: float | None
) -> tuple[float, str]:
    if moisture_pct is not None:
        pct = float(moisture_pct)
    elif isinstance(moisture, (int, float)):
        pct = float(moisture)
    else:
        pct = {"dry": 28.0, "moist": 60.0, "saturated": 92.0, "unknown": 55.0}.get(
            str(moisture or "moist").lower(), 55.0
        )

    if isinstance(moisture, str) and moisture.lower() in {"dry", "moist", "saturated", "unknown"}:
        label = moisture.lower()
    elif pct < 40.0:
        label = "dry"
    elif pct > 80.0:
        label = "saturated"
    else:
        label = "moist"
    return pct, label


def _normalize_boundary_to_geojson(
    boundary_polygon: list[list[float]] | None,
    declared_hectares: float,
) -> tuple[dict | None, str | None, str | None, str | None]:
    if not boundary_polygon:
        return None, None, None, None

    geojson_coords = [
        [float(pt[1]), float(pt[0])]
        if len(pt) >= 2 and abs(pt[0]) <= 90 and abs(pt[1]) > 90
        else [float(pt[0]), float(pt[1])]
        for pt in boundary_polygon
    ]
    measured = validate_and_measure_polygon(geojson_coords, declared_hectares=declared_hectares)
    return (
        {"type": "Polygon", "coordinates": [boundary_polygon], "geojson_lonlat": measured["geojson"]},
        measured["wkt_polygon"],
        measured["wkt_centroid"],
        measured["warning"],
    )


def farm_to_dto(farm: Farm, boundary_warning: str | None = None) -> FarmProfileDTO:
    raw_poly = None
    if farm.boundary_geojson and isinstance(farm.boundary_geojson, dict):
        coords = farm.boundary_geojson.get("coordinates")
        if coords and isinstance(coords, list):
            raw_poly = coords[0]

    dims_data = farm.dimensions_json or {}
    dims = None
    if dims_data.get("lengthMeters") and dims_data.get("widthMeters"):
        dims = DimensionsDTO(
            lengthMeters=dims_data.get("lengthMeters"),
            widthMeters=dims_data.get("widthMeters"),
        )
    local_poly = dims_data.get("localPolygon")
    _, moisture_label = _moisture_to_pct_and_label(
        dims_data.get("initialMoistureLabel"), farm.initial_soil_moisture_pct
    )
    loc_label = dims_data.get("locationLabel") or ", ".join(
        [p for p in [farm.locality, farm.district, farm.state, farm.country] if p]
    )

    return FarmProfileDTO(
        id=farm.id,
        name=farm.name,
        updatedAt=farm.updated_at,
        location=GlobalLocationDTO(
            label=loc_label or farm.country,
            latitude=farm.latitude,
            longitude=farm.longitude,
            elevationMeters=farm.elevation_m,
            country=farm.country,
            countryCode=dims_data.get("countryCode"),
            region=dims_data.get("region") or farm.state or "",
            state=farm.state or "",
            district=farm.district or "",
            locality=farm.locality or "",
            timezone=dims_data.get("timezone"),
            climateZone=farm.climate_zone or infer_climate_zone(farm.latitude),
            source=dims_data.get("locationSource") or "search",
        ),
        landArea=LandAreaDTO(
            value=farm.land_area_value,
            unit=farm.land_area_unit,  # type: ignore[arg-type]
            hectares=farm.area_hectares,
        ),
        areaHectares=farm.area_hectares,
        landShape=farm.land_shape,
        dimensions=dims,
        polygon=local_poly,
        geoPolygon=raw_poly,
        boundaryPolygon=raw_poly,
        boundaryWarning=boundary_warning,
        cropType=farm.crop_type,
        sowingDate=farm.sowing_date,
        soilType=farm.soil_type,
        irrigationMethod=farm.irrigation_method,
        waterSupplyMm=farm.water_supply_mm,
        irrigationFrequency=farm.irrigation_frequency,
        initialSoilMoisture=moisture_label,
        initialSoilMoisturePct=farm.initial_soil_moisture_pct,
        fertilizerApplication=farm.fertilizer_level,
        cropVariety=farm.crop_variety,
        scientificParams=farm.scientific_params_json,
    )


async def list_user_farms(db: AsyncSession, user_id: uuid.UUID) -> list[FarmProfileDTO]:
    rows = (
        await db.scalars(
            select(Farm)
            .where(Farm.user_id == user_id, Farm.is_deleted.is_(False))
            .order_by(desc(Farm.updated_at))
        )
    ).all()
    return [farm_to_dto(r) for r in rows]


async def get_owned_farm(db: AsyncSession, farm_id: uuid.UUID, user_id: uuid.UUID) -> Farm:
    farm = await db.scalar(
        select(Farm).where(Farm.id == farm_id, Farm.user_id == user_id, Farm.is_deleted.is_(False))
    )
    if not farm:
        raise AgroTwinError(detail="Farm not found.", status_code=404, code="FARM_NOT_FOUND")
    return farm


async def create_farm(
    db: AsyncSession, user_id: uuid.UUID, payload: FarmCreateRequest
) -> FarmProfileDTO:
    area_ha = area_to_hectares(payload.landArea.value, payload.landArea.unit)
    poly_coords = payload.boundaryPolygon or payload.geoPolygon
    geojson_obj, wkt_poly, wkt_point, warning = _normalize_boundary_to_geojson(poly_coords, area_ha)

    elev = payload.location.elevationMeters
    if elev is None:
        elev = await lookup_elevation(payload.location.latitude, payload.location.longitude)

    climate = payload.location.climateZone or infer_climate_zone(payload.location.latitude)
    crop_spec = get_crop_spec(payload.cropType)
    moisture_pct, moisture_label = _moisture_to_pct_and_label(
        payload.initialSoilMoisture, payload.initialSoilMoisturePct
    )

    dims_json = payload.dimensions.model_dump() if payload.dimensions else {}
    if payload.polygon:
        dims_json["localPolygon"] = payload.polygon
    dims_json["initialMoistureLabel"] = moisture_label
    dims_json["locationLabel"] = payload.location.label
    dims_json["region"] = payload.location.region
    dims_json["countryCode"] = payload.location.countryCode
    dims_json["timezone"] = payload.location.timezone
    dims_json["locationSource"] = payload.location.source

    farm = Farm(
        user_id=user_id,
        name=payload.name.strip(),
        crop_type=payload.cropType,
        crop_variety=payload.cropVariety or crop_spec.get("default_variety"),
        sowing_date=payload.sowingDate,
        land_area_value=payload.landArea.value,
        land_area_unit=payload.landArea.unit,
        area_hectares=area_ha,
        land_shape=payload.landShape,
        dimensions_json=dims_json,
        boundary_geojson=geojson_obj,
        boundary_geom=wkt_poly,
        centroid_geom=wkt_point or f"POINT({payload.location.longitude} {payload.location.latitude})",
        latitude=payload.location.latitude,
        longitude=payload.location.longitude,
        elevation_m=elev,
        country=(payload.location.country or "International").strip(),
        state=(payload.location.state or payload.location.region or "").strip() or None,
        district=(payload.location.district or "").strip() or None,
        locality=(payload.location.locality or "").strip() or None,
        climate_zone=climate,
        soil_type=payload.soilType,
        irrigation_method=payload.irrigationMethod,
        water_supply_mm=float(payload.waterSupplyMm or 0.0),
        irrigation_frequency=payload.irrigationFrequency,
        initial_soil_moisture_pct=moisture_pct,
        fertilizer_level=payload.fertilizerApplication,
        scientific_params_json=payload.scientificParams,
    )
    db.add(farm)
    await db.flush()
    await record_audit(db, "farm.created", "farm", user_id, str(farm.id))
    await db.commit()
    await db.refresh(farm)
    return farm_to_dto(farm, boundary_warning=warning)


async def update_farm(
    db: AsyncSession, farm_id: uuid.UUID, user_id: uuid.UUID, payload: FarmUpdateRequest
) -> FarmProfileDTO:
    farm = await get_owned_farm(db, farm_id, user_id)
    warning: str | None = None
    dims_json = dict(farm.dimensions_json or {})

    if payload.name is not None:
        farm.name = payload.name.strip()
    if payload.location is not None:
        farm.latitude = payload.location.latitude
        farm.longitude = payload.location.longitude
        farm.elevation_m = payload.location.elevationMeters
        farm.country = (payload.location.country or "International").strip()
        farm.state = (payload.location.state or payload.location.region or "").strip() or None
        farm.district = (payload.location.district or "").strip() or None
        farm.locality = (payload.location.locality or "").strip() or None
        farm.climate_zone = payload.location.climateZone or infer_climate_zone(
            payload.location.latitude
        )
        farm.centroid_geom = f"POINT({farm.longitude} {farm.latitude})"
        dims_json["locationLabel"] = payload.location.label
        dims_json["region"] = payload.location.region
        dims_json["countryCode"] = payload.location.countryCode
        dims_json["timezone"] = payload.location.timezone
    if payload.landArea is not None:
        farm.land_area_value = payload.landArea.value
        farm.land_area_unit = payload.landArea.unit
        farm.area_hectares = area_to_hectares(payload.landArea.value, payload.landArea.unit)
    if payload.landShape is not None:
        farm.land_shape = payload.landShape
    if payload.dimensions is not None:
        dims_json.update(payload.dimensions.model_dump())
    if payload.polygon is not None:
        dims_json["localPolygon"] = payload.polygon
    poly_coords = payload.boundaryPolygon or payload.geoPolygon
    if poly_coords is not None:
        geojson_obj, wkt_poly, wkt_point, warning = _normalize_boundary_to_geojson(
            poly_coords, farm.area_hectares
        )
        farm.boundary_geojson = geojson_obj
        farm.boundary_geom = wkt_poly
        if wkt_point:
            farm.centroid_geom = wkt_point
    if payload.cropType is not None:
        farm.crop_type = payload.cropType
    if payload.sowingDate is not None:
        farm.sowing_date = payload.sowingDate
    if payload.soilType is not None:
        farm.soil_type = payload.soilType
    if payload.irrigationMethod is not None:
        farm.irrigation_method = payload.irrigationMethod
        if payload.irrigationMethod == "rainfed":
            farm.water_supply_mm = 0.0
    if payload.waterSupplyMm is not None and farm.irrigation_method != "rainfed":
        farm.water_supply_mm = payload.waterSupplyMm
    if payload.irrigationFrequency is not None:
        farm.irrigation_frequency = payload.irrigationFrequency
    if payload.initialSoilMoisture is not None or payload.initialSoilMoisturePct is not None:
        moisture_pct, moisture_label = _moisture_to_pct_and_label(
            payload.initialSoilMoisture, payload.initialSoilMoisturePct
        )
        farm.initial_soil_moisture_pct = moisture_pct
        dims_json["initialMoistureLabel"] = moisture_label
    if payload.fertilizerApplication is not None:
        farm.fertilizer_level = payload.fertilizerApplication
    if payload.cropVariety is not None:
        farm.crop_variety = payload.cropVariety
    if payload.scientificParams is not None:
        farm.scientific_params_json = payload.scientificParams

    farm.dimensions_json = dims_json
    await record_audit(db, "farm.updated", "farm", user_id, str(farm.id))
    await db.commit()
    await db.refresh(farm)
    return farm_to_dto(farm, boundary_warning=warning)


async def soft_delete_farm(db: AsyncSession, farm_id: uuid.UUID, user_id: uuid.UUID) -> None:
    farm = await get_owned_farm(db, farm_id, user_id)
    farm.is_deleted = True
    await record_audit(db, "farm.deleted", "farm", user_id, str(farm.id))
    await db.commit()


async def build_farm_3d_state(db: AsyncSession, farm: Farm) -> dict[str, Any]:
    """Build synchronized Three.js scene state from parcel geometry, soil/crop constants, and latest simulation."""
    crop_spec = get_crop_spec(farm.crop_type)
    soil_spec = get_soil_spec(farm.soil_type)
    irrig_spec = get_irrigation_spec(farm.irrigation_method)

    area_sqm = max(farm.area_hectares * 10000.0, 100.0)
    dims = farm.dimensions_json or {}
    if dims.get("lengthMeters") and dims.get("widthMeters"):
        length_m = float(dims["lengthMeters"])
        width_m = float(dims["widthMeters"])
    elif farm.land_shape == "square":
        side = math.sqrt(area_sqm)
        length_m = width_m = round(side, 2)
    else:
        width_m = round(math.sqrt(area_sqm / 1.5), 2)
        length_m = round(width_m * 1.5, 2)

    latest_sim = await db.scalar(
        select(CropSimulation)
        .where(CropSimulation.farm_id == farm.id, CropSimulation.status == "completed")
        .order_by(desc(CropSimulation.completed_at))
    )
    latest_day: SimulationDailyState | None = None
    if latest_sim:
        latest_day = await db.scalar(
            select(SimulationDailyState)
            .where(SimulationDailyState.simulation_id == latest_sim.id)
            .order_by(desc(SimulationDailyState.day_index))
        )

    soil_moisture_pct = (
        latest_day.soil_moisture_root_pct if latest_day else farm.initial_soil_moisture_pct
    )
    ponded_depth_mm = (
        latest_day.ponded_depth_mm
        if latest_day
        else (
            irrig_spec.get("target_ponding_depth_mm", 0.0)
            if farm.crop_type == "rice" and irrig_spec.get("supports_ponding")
            else 0.0
        )
    )

    return {
        "farm_id": str(farm.id),
        "crop_type": farm.crop_type,
        "soil_type": farm.soil_type,
        "irrigation_method": farm.irrigation_method,
        "land_shape": farm.land_shape,
        "area_hectares": farm.area_hectares,
        "dimensions_m": {"length": length_m, "width": width_m},
        "boundary_geojson": farm.boundary_geojson,
        "crop_spacing": crop_spec["spacing"],
        "soil_hydraulics": {
            "theta_fc_pct": soil_spec["theta_fc_pct"],
            "theta_wp_pct": soil_spec["theta_wp_pct"],
            "theta_sat_pct": soil_spec["theta_sat_pct"],
        },
        "visualization": {
            "growth_stage": latest_day.growth_stage if latest_day else "vegetative",
            "plant_height_m": latest_day.plant_height_m if latest_day else 0.45,
            "root_depth_m": latest_day.root_depth_m if latest_day else 0.38,
            "canopy_cover_pct": latest_day.canopy_cover_pct if latest_day else 62.0,
            "soil_moisture_pct": round(soil_moisture_pct, 1),
            "ponded_depth_mm": round(ponded_depth_mm, 1),
            "water_stress_idx": latest_day.water_stress_idx if latest_day else 0.0,
            "simulation_linked": latest_sim is not None,
        },
    }
