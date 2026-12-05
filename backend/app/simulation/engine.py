"""Scientific daily crop simulation engine (AquaCrop-OSPy + FAO-56 soil-water balance)."""

import math
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from app.config.science_loader import get_crop_spec, get_irrigation_spec, get_soil_spec
from app.weather.et0 import compute_daily_gdd, compute_fao56_et0


@dataclass
class SimulationInputs:
    crop_type: str
    crop_variety: str | None
    sowing_date: date
    latitude: float
    elevation_m: float | None
    area_hectares: float
    soil_type: str
    irrigation_method: str
    water_supply_mm: float
    irrigation_frequency: str
    initial_soil_moisture_pct: float
    fertilizer_level: str
    scientific_params: dict[str, Any] | None = None


def _fertilizer_multiplier(level: str) -> float:
    return {
        "none": 0.72,
        "low": 0.78,
        "organic": 0.92,
        "standard": 1.0,
        "balanced_npk": 1.04,
        "high": 1.12,
        "urea_split": 1.10,
        "custom": 1.0,
        "unknown": 0.94,
    }.get(level.lower(), 1.0)


def _irrigation_interval_days(freq: str) -> int:
    return {
        "daily": 1,
        "every_3_days": 3,
        "weekly": 7,
        "biweekly": 14,
        "stage_based": 6,
        "as_needed": 5,
        "rainfed_only": 999,
        "unknown": 7,
    }.get(freq.lower(), 7)


def _stage_from_fraction(frac: float, fractions: dict[str, float]) -> str:
    acc = 0.0
    ordered = [
        ("sowing", fractions.get("sowing_emergence", 0.08)),
        ("germination", fractions.get("germination", 0.12)),
        ("vegetative", fractions.get("vegetative", 0.35)),
        ("reproductive", fractions.get("reproductive", 0.24)),
        ("maturity", fractions.get("maturity", 0.15)),
        ("harvest", fractions.get("harvest", 0.06)),
    ]
    for stage_name, span in ordered:
        acc += span
        if frac <= acc:
            return stage_name
    return "harvest"


def _kc_for_fraction(frac: float, kc_cfg: dict[str, Any]) -> float:
    kc_ini = float(kc_cfg["kc_ini"])
    kc_mid = float(kc_cfg["kc_mid"])
    kc_end = float(kc_cfg["kc_end"])
    if frac < 0.20:
        return kc_ini
    if frac < 0.50:
        t = (frac - 0.20) / 0.30
        return kc_ini + t * (kc_mid - kc_ini)
    if frac < 0.80:
        return kc_mid
    t = min((frac - 0.80) / 0.20, 1.0)
    return kc_mid + t * (kc_end - kc_mid)


def _climatological_weather_series(
    sowing_date: date,
    cycle_days: int,
    latitude: float,
    elevation_m: float | None,
    observed_weather: list[dict[str, Any]] | None,
) -> list[dict[str, Any]]:
    """Build complete daily meteorological series combining observed Archive data with latitude climate profile."""
    obs_by_date = {row["date"]: row for row in (observed_weather or []) if "date" in row}
    abs_lat = abs(latitude)
    elev_cool = max((elevation_m or 200.0) / 1000.0 * 6.0, 0.0)
    base_mean = max(30.0 - 0.38 * abs_lat - elev_cool, 8.0)

    series: list[dict[str, Any]] = []
    for day_idx in range(cycle_days):
        cur_date = sowing_date + timedelta(days=day_idx)
        iso = cur_date.isoformat()
        if iso in obs_by_date:
            row = obs_by_date[iso]
            series.append(
                {
                    "date": cur_date,
                    "t_max_c": float(row["t_max_c"]),
                    "t_min_c": float(row["t_min_c"]),
                    "rain_mm": float(row["rain_mm"]),
                    "et0_mm": float(row["et0_mm"]),
                }
            )
            continue

        doy = cur_date.timetuple().tm_yday
        hemi_sign = 1.0 if latitude >= 0 else -1.0
        seasonal_swing = (4.5 + 0.14 * abs_lat) * math.sin(
            2.0 * math.pi * ((doy - (105 if hemi_sign > 0 else 285)) / 365.0)
        )
        t_mean = base_mean + seasonal_swing
        t_max = round(t_mean + 5.5, 2)
        t_min = round(t_mean - 5.0, 2)
        # Deterministic dry/rain pattern scaled by latitude/monsoon seasonality
        rain_mm = 0.0
        if (day_idx * 7 + int(abs_lat)) % 11 == 0:
            rain_mm = round(4.0 + (12.0 if abs_lat < 25 else 5.0), 2)
        et0 = compute_fao56_et0(t_max, t_min, 62.0, 1.8, None, latitude, elevation_m, cur_date)
        series.append(
            {
                "date": cur_date,
                "t_max_c": t_max,
                "t_min_c": t_min,
                "rain_mm": rain_mm,
                "et0_mm": et0,
            }
        )
    return series


def try_aquacrop_ospy_run(
    inputs: SimulationInputs,
    weather_series: list[dict[str, Any]],
) -> tuple[bool, list[dict[str, Any]] | None, dict[str, Any] | None]:
    """Run AquaCrop-OSPy if installed in runtime container (Linux Python 3.11 Docker)."""
    try:
        import pandas as pd  # noqa: F401
        from aquacrop import AquaCropModel, Crop, InitialWaterContent, IrrigationManagement, Soil
    except Exception:
        return False, None, None

    try:
        crop_name_map = {"rice": "Rice", "wheat": "Wheat", "maize": "Maize"}
        soil_name_map = {
            "clay": "Clay",
            "loamy": "Loam",
            "sandy": "Sand",
            "unknown": "SandyLoam",
        }
        irr_method_id = 0 if inputs.irrigation_method == "rainfed" else 1
        wdf = pd.DataFrame(
            [
                {
                    "MinTemp": row["t_min_c"],
                    "MaxTemp": row["t_max_c"],
                    "Precipitation": row["rain_mm"],
                    "ReferenceET": row["et0_mm"],
                    "Date": pd.Timestamp(row["date"]),
                }
                for row in weather_series
            ]
        )
        model = AquaCropModel(
            sim_start_time=inputs.sowing_date.strftime("%Y/%m/%d"),
            sim_end_time=(inputs.sowing_date + timedelta(days=len(weather_series) - 1)).strftime(
                "%Y/%m/%d"
            ),
            weather_df=wdf,
            soil=Soil(soil_type=soil_name_map.get(inputs.soil_type, "Loam")),
            crop=Crop(
                crop_name_map[inputs.crop_type],
                planting_date=inputs.sowing_date.strftime("%m/%d"),
            ),
            initial_water_content=InitialWaterContent(
                value=[max(min(inputs.initial_soil_moisture_pct, 95.0), 15.0)]
            ),
            irrigation_management=IrrigationManagement(irrigation_method=irr_method_id),
        )
        model.run_model(till_termination=True)
        growth_df = model.get_crop_growth()
        flux_df = model.get_water_flux()
        summary_df = model.get_simulation_results()
        if growth_df is not None and not growth_df.empty:
            summary_row = summary_df.iloc[0].to_dict() if not summary_df.empty else {}
            daily_records = growth_df.to_dict(orient="records")
            flux_records = flux_df.to_dict(orient="records") if flux_df is not None else []
            return True, daily_records, {"summary": summary_row, "flux": flux_records}
    except Exception:
        return False, None, None
    return False, None, None


def run_crop_simulation(
    inputs: SimulationInputs,
    observed_weather: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Execute full daily physiological + water balance crop simulation."""
    crop_spec = get_crop_spec(inputs.crop_type)
    soil_spec = get_soil_spec(inputs.soil_type)
    irrig_spec = get_irrigation_spec(inputs.irrigation_method)

    # Resolve variety thermal duration
    varieties = crop_spec.get("varieties") or []
    var_obj = next(
        (
            v
            for v in varieties
            if v["id"] == (inputs.crop_variety or "").lower()
            or v["name"].lower() == (inputs.crop_variety or "").lower()
        ),
        varieties[0] if varieties else {"cycle_days_typical": 120, "gdd_maturity": 1750},
    )
    cycle_days = int(var_obj.get("cycle_days_typical", 120))
    gdd_target = float(var_obj.get("gdd_maturity", 1750))

    # Apply any advanced scientific overrides provided by farmer
    overrides = inputs.scientific_params or {}
    t_base = float(overrides.get("t_base_c", crop_spec["thermal"]["t_base_c"]))
    t_upper = float(overrides.get("t_upper_c", crop_spec["thermal"]["t_upper_c"]))
    heat_stress_c = float(crop_spec["thermal"]["heat_stress_c"])
    aquacrop_cfg = crop_spec["aquacrop"]
    kc_cfg = crop_spec["fao56_kc"]
    stage_fractions = kc_cfg["stage_fractions"]

    wp_norm = float(overrides.get("water_productivity", aquacrop_cfg["wp_normalized_g_m2"]))
    hi0 = float(overrides.get("harvest_index", aquacrop_cfg["hi0"]))
    cc_x = float(aquacrop_cfg["cc_x"])
    z_min = float(aquacrop_cfg["z_min_m"])
    z_max = float(overrides.get("max_root_depth_m", aquacrop_cfg["z_max_m"])) * float(
        soil_spec["root_penetration_factor"]
    )
    height_max = float(aquacrop_cfg["height_max_m"])
    anaerobic_tolerant = bool(aquacrop_cfg["anaerobic_tolerant"])

    theta_sat = float(soil_spec["theta_sat_pct"])
    theta_fc = float(soil_spec["theta_fc_pct"])
    theta_wp = float(soil_spec["theta_wp_pct"])
    drain_tau = float(soil_spec["drainage_tau"])
    cn = float(soil_spec["curve_number"])
    eff_irrig = float(irrig_spec["application_efficiency"])
    supports_ponding = bool(irrig_spec["supports_ponding"])
    target_ponding = float(irrig_spec["target_ponding_depth_mm"]) if inputs.crop_type == "rice" else 0.0

    weather_series = _climatological_weather_series(
        inputs.sowing_date, cycle_days, inputs.latitude, inputs.elevation_m, observed_weather
    )

    used_aquacrop, aquacrop_daily, aquacrop_meta = try_aquacrop_ospy_run(inputs, weather_series)
    engine_name = "aquacrop_ospy" if used_aquacrop else "fao56_daily_water_balance"

    fert_factor = _fertilizer_multiplier(inputs.fertilizer_level)
    irrig_interval = _irrigation_interval_days(inputs.irrigation_frequency)
    n_irrig_events = max(cycle_days // irrig_interval, 1)
    gross_per_event_mm = (
        round(inputs.water_supply_mm / n_irrig_events, 2)
        if inputs.irrigation_method != "rainfed" and inputs.water_supply_mm > 0
        else 0.0
    )

    # Initial moisture normalized within [theta_wp, theta_sat]
    init_frac = max(min(inputs.initial_soil_moisture_pct / 100.0, 1.0), 0.05)
    vol_moisture_pct = theta_wp + init_frac * (theta_fc - theta_wp)
    ponded_mm = target_ponding * 0.6 if (supports_ponding and inputs.crop_type == "rice") else 0.0

    gdd_cum = 0.0
    biomass_t_ha = 0.02
    total_et0 = 0.0
    total_etc = 0.0
    total_rain = 0.0
    total_irrig_effective = 0.0
    total_drainage = 0.0
    total_runoff = 0.0
    total_infiltration = 0.0
    water_stress_days = 0
    heat_stress_days = 0
    cold_stress_days = 0
    soil_temp_c = float(weather_series[0]["t_min_c"] + weather_series[0]["t_max_c"]) * 0.5 if weather_series else 22.0
    daily_rows: list[dict[str, Any]] = []
    daily_hydrology: list[dict[str, Any]] = []

    for idx, w in enumerate(weather_series):
        daily_gdd = compute_daily_gdd(w["t_max_c"], w["t_min_c"], t_base, t_upper)
        gdd_cum += daily_gdd
        frac = min(max(gdd_cum / gdd_target, (idx + 1) / cycle_days * 0.35), 1.0)
        stage = _stage_from_fraction(frac, stage_fractions)

        # Root & canopy geometry
        root_depth_m = round(z_min + (z_max - z_min) * min(frac / 0.58, 1.0), 3)
        root_depth_mm = root_depth_m * 1000.0

        # Applied irrigation on schedule
        irrig_applied_mm = 0.0
        if gross_per_event_mm > 0 and (idx % irrig_interval == 0):
            if inputs.irrigation_method == "alternate_wetting_drying":
                if ponded_mm <= 5.0 and vol_moisture_pct < theta_sat * 0.92:
                    irrig_applied_mm = gross_per_event_mm * eff_irrig
            else:
                irrig_applied_mm = gross_per_event_mm * eff_irrig

        rain_mm = float(w["rain_mm"])
        # SCS Curve Number runoff approximation for intense rainfall
        s_storage = max((25400.0 / cn) - 254.0, 10.0)
        runoff_mm = 0.0
        if rain_mm > 0.2 * s_storage:
            runoff_mm = ((rain_mm - 0.2 * s_storage) ** 2) / (rain_mm + 0.8 * s_storage)
        infiltration_mm = max(rain_mm - runoff_mm, 0.0) + irrig_applied_mm

        if supports_ponding and inputs.crop_type == "rice":
            ponded_mm += infiltration_mm
            infiltrated_to_soil = min(ponded_mm, 18.0)
            ponded_mm = max(ponded_mm - infiltrated_to_soil, 0.0)
        else:
            infiltrated_to_soil = infiltration_mm

        # Current soil water storage in active root zone (mm)
        current_storage_mm = (vol_moisture_pct / 100.0) * root_depth_mm + infiltrated_to_soil
        sat_storage_mm = (theta_sat / 100.0) * root_depth_mm
        fc_storage_mm = (theta_fc / 100.0) * root_depth_mm
        wp_storage_mm = (theta_wp / 100.0) * root_depth_mm

        # Deep percolation drainage above Field Capacity
        drainage_mm = 0.0
        if current_storage_mm > fc_storage_mm:
            excess = current_storage_mm - fc_storage_mm
            drainage_mm = excess * drain_tau
            current_storage_mm -= drainage_mm
        if current_storage_mm > sat_storage_mm:
            extra = current_storage_mm - sat_storage_mm
            if supports_ponding and inputs.crop_type == "rice":
                ponded_mm += extra
            else:
                drainage_mm += extra
            current_storage_mm = sat_storage_mm

        # Available water depletion stress (Ks)
        taw_mm = max(fc_storage_mm - wp_storage_mm, 15.0)
        raw_mm = taw_mm * float(aquacrop_cfg["p_sto_upper"])
        depletion_mm = max(fc_storage_mm - current_storage_mm, 0.0)
        if ponded_mm > 0.0:
            ks_water = 1.0
        elif depletion_mm <= raw_mm:
            ks_water = 1.0
        else:
            ks_water = max(0.15, (taw_mm - depletion_mm) / max(taw_mm - raw_mm, 1.0))

        # Waterlogging / hypoxia stress for wheat/maize when near saturation
        water_stress_idx = round(1.0 - ks_water, 3)
        if not anaerobic_tolerant and vol_moisture_pct > theta_fc + 0.65 * (theta_sat - theta_fc):
            water_stress_idx = round(max(water_stress_idx, 0.35), 3)
            ks_water = min(ks_water, 0.72)

        temp_stress_idx = 0.0
        if w["t_max_c"] > heat_stress_c:
            temp_stress_idx = round(min((w["t_max_c"] - heat_stress_c) / 8.0, 0.75), 3)
            if temp_stress_idx > 0.2:
                heat_stress_days += 1
        elif w["t_min_c"] < max(t_base - 1.5, 1.5):
            cold_delta = max(t_base - 1.5, 1.5) - w["t_min_c"]
            temp_stress_idx = round(min(cold_delta / 7.5, 0.75), 3)
            if temp_stress_idx > 0.2:
                cold_stress_days += 1
        if water_stress_idx > 0.25:
            water_stress_days += 1

        t_mean_c = (float(w["t_max_c"]) + float(w["t_min_c"])) * 0.5
        soil_temp_c = round(0.72 * soil_temp_c + 0.28 * t_mean_c, 1)

        kc = _kc_for_fraction(frac, kc_cfg)
        et0_mm = float(w["et0_mm"])
        etc_mm = et0_mm * kc * ks_water

        # Extract ET from ponded layer first, then root zone
        if ponded_mm >= etc_mm:
            ponded_mm -= etc_mm
        else:
            rem_et = etc_mm - ponded_mm
            ponded_mm = 0.0
            current_storage_mm = max(current_storage_mm - rem_et, wp_storage_mm * 0.75)

        vol_moisture_pct = max(min((current_storage_mm / root_depth_mm) * 100.0, theta_sat), theta_wp * 0.7)

        # Canopy curve (logistic green-up + maturity senescence)
        if frac < 0.10:
            canopy_frac = frac / 0.10 * 0.12
        elif frac < 0.62:
            t = (frac - 0.10) / 0.52
            canopy_frac = 0.12 + (1.0 - 0.12) * (1.0 / (1.0 + math.exp(-7.0 * (t - 0.45))))
        elif frac < 0.82:
            canopy_frac = 1.0
        else:
            canopy_frac = max(0.32, 1.0 - ((frac - 0.82) / 0.18) * 0.62)

        canopy_cover_pct = round(canopy_frac * cc_x * 100.0 * max(0.65, ks_water ** 0.35), 2)
        lai = round((canopy_cover_pct / 100.0) * (5.2 if inputs.crop_type != "maize" else 4.6), 2)
        plant_height_m = round(
            height_max * min(max((frac - 0.05) / 0.55, 0.04), 1.0) * (0.85 + 0.15 * fert_factor),
            3,
        )

        # AquaCrop biomass accumulation proportional to (Tr / ET0) * WP*
        tr_mm = etc_mm * (canopy_cover_pct / 100.0)
        daily_biomass_g_m2 = wp_norm * (tr_mm / max(et0_mm, 0.5)) * fert_factor * (1.0 - 0.45 * temp_stress_idx)
        biomass_t_ha += max(daily_biomass_g_m2 * 0.01, 0.0)

        total_et0 += et0_mm
        total_etc += etc_mm
        total_rain += rain_mm
        total_irrig_effective += irrig_applied_mm
        total_drainage += drainage_mm
        total_runoff += runoff_mm
        total_infiltration += infiltrated_to_soil

        # Normalized relative moisture % for 3D UI
        rel_moisture_pct = round(
            max(min((vol_moisture_pct - theta_wp) / max(theta_fc - theta_wp, 5.0) * 80.0 + 15.0, 99.0), 8.0),
            1,
        )
        available_water_mm = round(max(current_storage_mm - wp_storage_mm, 0.0), 1)
        daily_hydrology.append(
            {
                "day_index": idx + 1,
                "runoff_mm": round(runoff_mm, 2),
                "infiltration_mm": round(infiltrated_to_soil, 2),
                "drainage_mm": round(drainage_mm, 2),
                "soil_temp_c": soil_temp_c,
                "t_max_c": round(float(w["t_max_c"]), 1),
                "t_min_c": round(float(w["t_min_c"]), 1),
                "available_water_mm": available_water_mm,
            }
        )

        daily_rows.append(
            {
                "day_index": idx + 1,
                "sim_date": w["date"],
                "growth_stage": stage,
                "gdd_cum": round(gdd_cum, 1),
                "canopy_cover_pct": canopy_cover_pct,
                "lai": lai,
                "plant_height_m": plant_height_m,
                "root_depth_m": root_depth_m,
                "soil_moisture_top_pct": round(min(rel_moisture_pct + (8.0 if ponded_mm > 0 else 0.0), 100.0), 1),
                "soil_moisture_root_pct": rel_moisture_pct,
                "ponded_depth_mm": round(ponded_mm, 2),
                "et0_mm": round(et0_mm, 2),
                "etc_mm": round(etc_mm, 2),
                "irrigation_mm": round(irrig_applied_mm, 2),
                "rain_mm": round(rain_mm, 2),
                "water_stress_idx": water_stress_idx,
                "temp_stress_idx": temp_stress_idx,
                "biomass_t_ha": round(biomass_t_ha, 3),
            }
        )

    # Adjust final harvest index mildly for reproductive stress
    stress_penalty = min((water_stress_days + heat_stress_days) / max(cycle_days, 1) * 0.35, 0.30)
    effective_hi = hi0 * (1.0 - stress_penalty)
    final_yield_t_ha = round(max(biomass_t_ha * effective_hi, 0.25), 2)
    if used_aquacrop and aquacrop_meta and aquacrop_meta.get("summary"):
        ac_sum = aquacrop_meta["summary"]
        for key in ("Yield (tonne/ha)", "Dry yield (tonne/ha)"):
            if key in ac_sum and ac_sum[key] is not None:
                final_yield_t_ha = round(float(ac_sum[key]), 2)
                break

    total_water_mm = max(total_rain + total_irrig_effective, 1.0)
    water_productivity_kg_m3 = round((final_yield_t_ha * 1000.0) / (total_water_mm * 10.0), 3)

    # Current stage snapshot relative to today
    today = date.today()
    days_elapsed = max(0, min((today - inputs.sowing_date).days, cycle_days - 1))
    current_row = daily_rows[days_elapsed]

    estimated_harvest_date = (
        weather_series[-1]["date"].isoformat()
        if weather_series
        else (inputs.sowing_date + timedelta(days=cycle_days)).isoformat()
    )

    recommended_irrigation_mm = round(
        max((total_etc - (total_rain - total_runoff) * 0.85) / max(eff_irrig, 0.45), 0.0),
        1,
    )

    summary = {
        "engine": engine_name,
        "cycle_days": cycle_days,
        "estimated_harvest_date": estimated_harvest_date,
        "days_to_harvest": max(cycle_days - (days_elapsed + 1), 0),
        "estimated_yield_t_ha": final_yield_t_ha,
        "estimated_total_tonnes": round(final_yield_t_ha * inputs.area_hectares, 2),
        "final_biomass_t_ha": round(biomass_t_ha, 2),
        "harvest_index": round(effective_hi, 3),
        "total_et0_mm": round(total_et0, 1),
        "total_etc_mm": round(total_etc, 1),
        "total_rain_mm": round(total_rain, 1),
        "total_runoff_mm": round(total_runoff, 1),
        "total_infiltration_mm": round(total_infiltration, 1),
        "total_effective_irrigation_mm": round(total_irrig_effective, 1),
        "total_drainage_mm": round(total_drainage, 1),
        "recommended_irrigation_mm": recommended_irrigation_mm,
        "water_supply_mm": round(inputs.water_supply_mm, 1),
        "water_productivity_kg_m3": water_productivity_kg_m3,
        "water_stress_days": water_stress_days,
        "heat_stress_days": heat_stress_days,
        "cold_stress_days": cold_stress_days,
        "daily_hydrology": daily_hydrology,
    }

    return {
        "engine": engine_name,
        "growth_stage_current": current_row["growth_stage"],
        "days_after_sowing": days_elapsed + 1,
        "summary": summary,
        "scene_state": {
            "growth_stage": current_row["growth_stage"],
            "plant_height_m": current_row["plant_height_m"],
            "root_depth_m": current_row["root_depth_m"],
            "canopy_cover_pct": current_row["canopy_cover_pct"],
            "soil_moisture_pct": current_row["soil_moisture_root_pct"],
            "ponded_depth_mm": current_row["ponded_depth_mm"],
            "water_stress_idx": current_row["water_stress_idx"],
        },
        "daily_states": daily_rows,
    }
