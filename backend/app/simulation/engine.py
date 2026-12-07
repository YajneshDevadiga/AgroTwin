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
    effective_day_index: int = 1
    baseline_water_supply_mm: float | None = None
    include_reference: bool = True


def _fertilizer_multiplier(level: str) -> float:
    return {
        "none": 0.68,
        "low": 0.78,
        "organic": 0.91,
        "standard": 1.0,
        "balanced_npk": 1.03,
        "high": 1.08,
        "urea_split": 1.07,
        "custom": 1.0,
        "unknown": 0.92,
    }.get((level or "balanced_npk").lower(), 1.0)


def _fertility_stress_index(level: str) -> float:
    return {
        "none": 0.34,
        "low": 0.22,
        "organic": 0.08,
        "standard": 0.02,
        "balanced_npk": 0.0,
        "high": 0.0,
        "urea_split": 0.0,
        "custom": 0.03,
        "unknown": 0.09,
    }.get((level or "balanced_npk").lower(), 0.02)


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
    }.get((freq or "weekly").lower(), 7)


def _detailed_stage_from_fraction(frac: float, crop_type: str, crop_failed: bool = False) -> str:
    if crop_failed:
        return "crop_failed"
    if frac < 0.04:
        return "sowing"
    if frac < 0.11:
        return "germination"
    if frac < 0.17:
        return "emergence"
    if frac < 0.32:
        return "tillering" if crop_type in ("rice", "wheat") else "vegetative"
    if frac < 0.50:
        return "stem_elongation"
    if frac < 0.64:
        return "flowering"
    if frac < 0.76:
        return "grain_formation"
    if frac < 0.88:
        return "grain_filling"
    if frac < 0.96:
        return "maturity"
    return "harvest"


def _coarse_stage(detailed: str) -> str:
    mapping = {
        "sowing": "sowing",
        "germination": "germination",
        "emergence": "germination",
        "tillering": "vegetative",
        "vegetative": "vegetative",
        "stem_elongation": "vegetative",
        "flowering": "reproductive",
        "grain_formation": "reproductive",
        "grain_filling": "maturity",
        "maturity": "maturity",
        "harvest": "harvest",
        "crop_failed": "crop_failed",
    }
    return mapping.get(detailed, "vegetative")


def _condition_label(combined_stress: float, crop_failed: bool) -> str:
    if crop_failed or combined_stress >= 0.75:
        return "Critical condition"
    if combined_stress >= 0.52:
        return "Severe stress"
    if combined_stress >= 0.30:
        return "Moderate stress"
    if combined_stress >= 0.12:
        return "Mild stress"
    return "Healthy"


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
    """Build complete daily meteorological series combining observed/forecast data with latitude climate profile."""
    obs_by_date = {str(row["date"]): row for row in (observed_weather or []) if "date" in row}
    abs_lat = abs(latitude)
    elev_cool = max((elevation_m or 200.0) / 1000.0 * 6.0, 0.0)
    base_mean = max(30.0 - 0.38 * abs_lat - elev_cool, 8.0)

    series: list[dict[str, Any]] = []
    for day_idx in range(cycle_days):
        cur_date = sowing_date + timedelta(days=day_idx)
        iso = cur_date.isoformat()
        if iso in obs_by_date:
            row = obs_by_date[iso]
            tmax = float(row["t_max_c"])
            tmin = float(row["t_min_c"])
            rh = float(row.get("rh_mean_pct") if row.get("rh_mean_pct") is not None else 62.0)
            wind_kmh = float(row.get("wind_max_kmh") if row.get("wind_max_kmh") is not None else 10.0)
            solar_mj = float(
                row.get("shortwave_radiation_mj")
                if row.get("shortwave_radiation_mj") is not None
                else 17.5
            )
            et0 = row.get("et0_mm")
            if et0 is None:
                et0 = compute_fao56_et0(
                    tmax, tmin, rh, (wind_kmh / 3.6) * 0.748, solar_mj, latitude, elevation_m, cur_date
                )
            series.append(
                {
                    "date": cur_date,
                    "t_max_c": tmax,
                    "t_min_c": tmin,
                    "rain_mm": float(row["rain_mm"]),
                    "et0_mm": float(et0),
                    "rh_mean_pct": rh,
                    "wind_kmh": wind_kmh,
                    "solar_mj": solar_mj,
                    "weather_source": str(row.get("source") or "observed_or_forecast"),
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
        rain_mm = 0.0
        if (day_idx * 7 + int(abs_lat)) % 11 == 0:
            rain_mm = round(4.0 + (12.0 if abs_lat < 25 else 5.0), 2)
        solar_mj = round(max(11.0, 21.0 - abs_lat * 0.12), 2)
        rh = 64.0
        wind_kmh = 9.5
        et0 = compute_fao56_et0(
            t_max, t_min, rh, (wind_kmh / 3.6) * 0.748, solar_mj, latitude, elevation_m, cur_date
        )
        series.append(
            {
                "date": cur_date,
                "t_max_c": t_max,
                "t_min_c": t_min,
                "rain_mm": rain_mm,
                "et0_mm": et0,
                "rh_mean_pct": rh,
                "wind_kmh": wind_kmh,
                "solar_mj": solar_mj,
                "weather_source": "seasonal_climate_assumption",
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
    nominal_cycle_days = int(var_obj.get("cycle_days_typical", 120))
    max_cycle_days = int(round(nominal_cycle_days * 1.38))
    gdd_target = float(var_obj.get("gdd_maturity", 1750))

    overrides = inputs.scientific_params or {}
    thermal_cfg = crop_spec["thermal"]
    t_base = float(overrides.get("t_base_c", thermal_cfg["t_base_c"]))
    t_upper = float(overrides.get("t_upper_c", thermal_cfg["t_upper_c"]))
    t_opt_min = float(thermal_cfg.get("t_opt_min_c", 18.0))
    t_opt_max = float(thermal_cfg.get("t_opt_max_c", 28.0))
    heat_stress_c = float(thermal_cfg["heat_stress_c"])
    flower_heat_c = float(thermal_cfg.get("flower_heat_c", heat_stress_c - 1.0))
    cold_injury_c = float(thermal_cfg["cold_injury_c"])
    germ_min_temp_c = float(thermal_cfg.get("germ_min_temp_c", t_base + 2.0))
    germ_min_moist_frac = float(thermal_cfg.get("germ_min_moisture_frac", 0.25))

    aquacrop_cfg = crop_spec["aquacrop"]
    kc_cfg = crop_spec["fao56_kc"]
    ky_cfg = kc_cfg.get("ky_stages", {})

    wp_norm = float(overrides.get("water_productivity", aquacrop_cfg["wp_normalized_g_m2"]))
    hi0 = float(overrides.get("harvest_index", aquacrop_cfg["hi0"]))
    cc_x = float(aquacrop_cfg["cc_x"])
    z_min = float(aquacrop_cfg["z_min_m"])
    z_max = float(overrides.get("max_root_depth_m", aquacrop_cfg["z_max_m"])) * float(
        soil_spec["root_penetration_factor"]
    )
    height_max = float(aquacrop_cfg["height_max_m"])
    anaerobic_tolerant = bool(aquacrop_cfg["anaerobic_tolerant"])
    p_exp_upper = float(aquacrop_cfg.get("p_exp_upper", 0.18))
    p_exp_lower = float(aquacrop_cfg.get("p_exp_lower", 0.62))
    p_sto_upper = float(aquacrop_cfg.get("p_sto_upper", 0.50))

    theta_sat = float(overrides.get("saturationPct", soil_spec["theta_sat_pct"]))
    theta_fc = float(overrides.get("fieldCapacityPct", soil_spec["theta_fc_pct"]))
    theta_wp = float(overrides.get("wiltingPointPct", soil_spec["theta_wp_pct"]))
    drain_tau = float(soil_spec["drainage_tau"])
    cn = float(soil_spec["curve_number"])
    eff_irrig = float(irrig_spec["application_efficiency"])
    supports_ponding = bool(irrig_spec["supports_ponding"])
    target_ponding = float(irrig_spec["target_ponding_depth_mm"]) if inputs.crop_type == "rice" else 0.0

    weather_series = _climatological_weather_series(
        inputs.sowing_date, max_cycle_days, inputs.latitude, inputs.elevation_m, observed_weather
    )

    used_aquacrop, _, aquacrop_meta = (
        try_aquacrop_ospy_run(inputs, weather_series[:nominal_cycle_days])
        if inputs.include_reference
        else (False, None, None)
    )
    engine_name = "aquacrop_ospy" if used_aquacrop else "fao56_daily_water_balance"

    fert_factor = _fertilizer_multiplier(inputs.fertilizer_level)
    fertility_stress_idx = _fertility_stress_index(inputs.fertilizer_level)
    irrig_interval = _irrigation_interval_days(inputs.irrigation_frequency)
    n_irrig_events = max(nominal_cycle_days // irrig_interval, 1)

    baseline_ws = (
        float(inputs.baseline_water_supply_mm)
        if inputs.baseline_water_supply_mm is not None
        else float(inputs.water_supply_mm)
    )
    eff_day = max(1, int(inputs.effective_day_index))

    init_frac = max(min(inputs.initial_soil_moisture_pct / 100.0, 1.0), 0.04)
    vol_moisture_pct = theta_wp * 0.75 + init_frac * (theta_fc - theta_wp * 0.75)
    ponded_mm = target_ponding * 0.55 if (supports_ponding and inputs.crop_type == "rice") else 0.0

    gdd_cum = 0.0
    canopy_live_frac = 0.02
    canopy_senesced_frac = 0.0
    biomass_t_ha = 0.01
    current_height_m = 0.03
    current_root_m = z_min
    flowering_stress_accum = 0.0
    flowering_days = 0
    grain_stress_accum = 0.0
    grain_days = 0

    germ_stall_days = 0
    severe_drought_streak = 0
    crop_failed = False
    failure_reason: str | None = None

    total_et0 = 0.0
    total_etc = 0.0
    total_rain = 0.0
    total_irrig_effective = 0.0
    total_irrig_gross = 0.0
    total_drainage = 0.0
    total_runoff = 0.0
    total_infiltration = 0.0
    water_stress_days = 0
    heat_stress_days = 0
    cold_stress_days = 0
    aeration_stress_days = 0
    soil_temp_c = (
        (float(weather_series[0]["t_min_c"]) + float(weather_series[0]["t_max_c"])) * 0.5
        if weather_series
        else 22.0
    )

    daily_rows: list[dict[str, Any]] = []
    daily_hydrology: list[dict[str, Any]] = []

    for idx, w in enumerate(weather_series):
        day_num = idx + 1
        t_max_c = float(w["t_max_c"])
        t_min_c = float(w["t_min_c"])
        t_mean_c = 0.5 * (t_max_c + t_min_c)
        soil_temp_c = round(0.72 * soil_temp_c + 0.28 * t_mean_c, 1)

        # Effective Water Supply applies from effective_day_index onward without erasing earlier stress
        active_ws = float(inputs.water_supply_mm) if day_num >= eff_day else baseline_ws
        gross_per_event_mm = (
            round(active_ws / n_irrig_events, 2)
            if inputs.irrigation_method != "rainfed"
            and inputs.irrigation_frequency != "rainfed_only"
            and active_ws > 0
            else 0.0
        )

        # Evaluate pre-step moisture for germination/cold gate
        avail_frac = max(0.0, (vol_moisture_pct - theta_wp) / max(theta_fc - theta_wp, 5.0))
        early_germ_window = day_num <= 18 and gdd_cum < gdd_target * 0.14
        germ_moist_ok = avail_frac >= germ_min_moist_frac or ponded_mm > 2.0
        germ_temp_ok = t_mean_c >= germ_min_temp_c - 1.0

        # Apply scheduled irrigation
        irrig_gross_today = 0.0
        irrig_applied_mm = 0.0
        if gross_per_event_mm > 0 and (idx % irrig_interval == 0):
            if inputs.irrigation_method == "alternate_wetting_drying":
                if ponded_mm <= 5.0 and vol_moisture_pct < theta_sat * 0.92:
                    irrig_gross_today = gross_per_event_mm
                    irrig_applied_mm = gross_per_event_mm * eff_irrig
            else:
                irrig_gross_today = gross_per_event_mm
                irrig_applied_mm = gross_per_event_mm * eff_irrig

        rain_mm = float(w["rain_mm"])
        # Soil curve number runoff
        s_storage = max((25400.0 / cn) - 254.0, 10.0)
        runoff_mm = 0.0
        if rain_mm > 0.2 * s_storage:
            runoff_mm = ((rain_mm - 0.2 * s_storage) ** 2) / (rain_mm + 0.8 * s_storage)
        water_input_mm = max(rain_mm - runoff_mm, 0.0) + irrig_applied_mm

        if supports_ponding and inputs.crop_type == "rice":
            ponded_mm += water_input_mm
            infiltrated_to_soil = min(ponded_mm, 22.0)
            ponded_mm = max(ponded_mm - infiltrated_to_soil, 0.0)
        else:
            infiltrated_to_soil = water_input_mm

        # Thermal accumulation & growth stage
        if not crop_failed:
            if early_germ_window and (not germ_moist_ok or not germ_temp_ok):
                germ_stall_days += 1
                daily_gdd = compute_daily_gdd(t_max_c, t_min_c, t_base, t_upper) * 0.15
                if germ_stall_days >= 13:
                    crop_failed = True
                    failure_reason = (
                        "Failed crop establishment due to insufficient germination moisture"
                        if not germ_moist_ok
                        else f"Failed germination from sub-threshold cold ({t_mean_c:.1f}°C < {germ_min_temp_c:.1f}°C)"
                    )
            else:
                daily_gdd = compute_daily_gdd(t_max_c, t_min_c, t_base, t_upper)
            gdd_cum += daily_gdd

        frac = min(max(gdd_cum / gdd_target, 0.01), 1.0)
        detailed_stage = _detailed_stage_from_fraction(frac, inputs.crop_type, crop_failed)

        # Soil water balance in current root depth
        root_depth_mm = max(current_root_m, z_min) * 1000.0
        current_storage_mm = (vol_moisture_pct / 100.0) * root_depth_mm + infiltrated_to_soil
        sat_storage_mm = (theta_sat / 100.0) * root_depth_mm
        fc_storage_mm = (theta_fc / 100.0) * root_depth_mm
        wp_storage_mm = (theta_wp / 100.0) * root_depth_mm

        drainage_mm = 0.0
        if current_storage_mm > fc_storage_mm:
            excess = current_storage_mm - fc_storage_mm
            drainage_mm = excess * drain_tau
            current_storage_mm -= drainage_mm

        surface_excess_mm = 0.0
        if current_storage_mm > sat_storage_mm:
            extra = current_storage_mm - sat_storage_mm
            if supports_ponding and inputs.crop_type == "rice":
                ponded_mm += extra
            else:
                if float(soil_spec["ksat_mm_day"]) > 150.0:
                    drainage_mm += extra * 0.75
                    runoff_mm += extra * 0.25
                else:
                    surface_excess_mm = extra * 0.65
                    runoff_mm += extra * 0.35
            current_storage_mm = sat_storage_mm

        vol_pre_et_pct = (current_storage_mm / root_depth_mm) * 100.0

        # Water depletion stress Ks_exp (canopy growth) & Ks_sto (transpiration)
        taw_mm = max(fc_storage_mm - wp_storage_mm, 15.0)
        depletion_mm = max(fc_storage_mm - current_storage_mm, 0.0)
        rel_depletion = min(max(depletion_mm / taw_mm, 0.0), 1.25)

        if ponded_mm > 0.5:
            ks_exp = 1.0
            ks_sto = 1.0
        else:
            if rel_depletion <= p_exp_upper:
                ks_exp = 1.0
            elif rel_depletion >= p_exp_lower:
                ks_exp = 0.0
            else:
                ks_exp = (p_exp_lower - rel_depletion) / max(p_exp_lower - p_exp_upper, 0.05)

            if rel_depletion <= p_sto_upper:
                ks_sto = 1.0
            elif rel_depletion >= 1.0:
                ks_sto = 0.0
            else:
                ks_sto = (1.0 - rel_depletion) / max(1.0 - p_sto_upper, 0.05)

        drought_stress_idx = round(max(0.0, min(1.0, 1.0 - ks_sto)), 3)

        # Aeration / Waterlogging stress
        aeration_stress_idx = 0.0
        if anaerobic_tolerant:
            # Normal paddy depth (<= 140mm) does NOT penalize Rice; extreme submergence (> 180mm) stresses
            if ponded_mm > 180.0:
                aeration_stress_idx = round(min((ponded_mm - 180.0) / 140.0, 0.65), 3)
        else:
            aeration_thresh = theta_fc + 0.55 * (theta_sat - theta_fc)
            if vol_pre_et_pct > aeration_thresh or surface_excess_mm > 2.0:
                over = max(vol_pre_et_pct - aeration_thresh, 0.0) / max(theta_sat - aeration_thresh, 2.0)
                aeration_stress_idx = round(min(max(over, 0.35 if surface_excess_mm > 2.0 else 0.0), 0.85), 3)
                ks_sto = min(ks_sto, 1.0 - 0.55 * aeration_stress_idx)
                ks_exp = min(ks_exp, 1.0 - 0.65 * aeration_stress_idx)

        if aeration_stress_idx > 0.2:
            aeration_stress_days += 1

        # Temperature stress (heat & cold distinct by crop)
        heat_stress_idx = 0.0
        cold_stress_idx = 0.0
        if t_max_c > heat_stress_c:
            heat_stress_idx = round(min((t_max_c - heat_stress_c) / 9.0, 0.88), 3)
            if heat_stress_idx > 0.18:
                heat_stress_days += 1
        if t_min_c < cold_injury_c:
            cold_stress_idx = round(min((cold_injury_c - t_min_c) / 8.0, 0.88), 3)
            if cold_stress_idx > 0.18:
                cold_stress_days += 1

        # Severe frost injury check
        if t_min_c < cold_injury_c - 5.5 and detailed_stage in ("emergence", "tillering", "flowering"):
            crop_failed = True
            failure_reason = f"Severe freeze injury ({t_min_c:.1f}°C below {cold_injury_c:.1f}°C threshold)"

        temp_stress_idx = round(max(heat_stress_idx, cold_stress_idx), 3)
        water_stress_idx = round(max(drought_stress_idx, aeration_stress_idx), 3)
        if water_stress_idx > 0.25:
            water_stress_days += 1

        if drought_stress_idx > 0.68:
            severe_drought_streak += 1
        else:
            severe_drought_streak = 0

        if not crop_failed and severe_drought_streak >= 26 and frac > 0.14:
            crop_failed = True
            failure_reason = "Crop desiccation failure after prolonged severe moisture deficit"

        # Evapotranspiration (elevated mildly under hot dry advection)
        kc = _kc_for_fraction(frac, kc_cfg)
        et0_raw = float(w["et0_mm"])
        et0_adj = round(et0_raw * (1.0 + 0.08 * heat_stress_idx), 2)
        soil_evap_mm = et0_adj * 0.28 * max(1.0 - canopy_live_frac, 0.08) * max(avail_frac, 0.15)
        pot_tr_mm = et0_adj * kc * max(canopy_live_frac, 0.04)
        act_tr_mm = pot_tr_mm * max(ks_sto, 0.05 if not crop_failed else 0.0) * (1.0 - 0.35 * aeration_stress_idx)
        etc_mm = act_tr_mm + soil_evap_mm

        if ponded_mm >= etc_mm:
            ponded_mm -= etc_mm
        else:
            rem_et = etc_mm - ponded_mm
            ponded_mm = 0.0
            current_storage_mm = max(current_storage_mm - rem_et, wp_storage_mm * 0.62)

        vol_moisture_pct = max(
            min((current_storage_mm / root_depth_mm) * 100.0, theta_sat),
            theta_wp * 0.58,
        )

        # Canopy cover, senescence, plant height & root depth (responsive to stresses!)
        if not crop_failed:
            target_root_step = ((z_max - z_min) / max(nominal_cycle_days * 0.58, 1.0)) * (
                1.0 - 0.65 * aeration_stress_idx
            ) * (0.45 + 0.55 * max(ks_exp, 0.15))
            if frac < 0.72:
                current_root_m = round(min(z_max, current_root_m + max(target_root_step, 0.0)), 3)

            if frac < 0.68:
                growth_rate = (
                    float(aquacrop_cfg.get("cgc_per_gdd", 0.008))
                    * max(daily_gdd, 0.0)
                    * max(ks_exp, 0.0)
                    * (1.0 - 0.45 * cold_stress_idx)
                    * (1.0 - 0.35 * fertility_stress_idx)
                )
                canopy_live_frac = min(
                    cc_x * (1.0 - 0.25 * fertility_stress_idx),
                    canopy_live_frac + growth_rate * (1.0 - canopy_live_frac / max(cc_x, 0.2)),
                )
            # Accelerated senescence from sustained water/heat stress OR natural late maturity
            nat_sen = (
                float(aquacrop_cfg.get("cdc_per_gdd", 0.0045)) * max(daily_gdd, 1.0)
                if frac >= 0.78
                else 0.0
            )
            stress_sen = (
                0.028 * max(drought_stress_idx - 0.52, 0.0)
                + 0.018 * max(heat_stress_idx - 0.45, 0.0)
            )
            total_sen = nat_sen + stress_sen
            if total_sen > 0:
                loss = min(canopy_live_frac - 0.02, total_sen)
                if loss > 0:
                    canopy_live_frac -= loss
                    canopy_senesced_frac = min(1.0, canopy_senesced_frac + loss)

            target_h_inc = (
                (height_max / max(nominal_cycle_days * 0.55, 1.0))
                * max(ks_exp, 0.05)
                * fert_factor
                * (1.0 - 0.4 * temp_stress_idx)
            )
            if frac < 0.66:
                current_height_m = round(min(height_max * fert_factor, current_height_m + target_h_inc), 3)
        else:
            canopy_live_frac = max(0.01, canopy_live_frac * 0.85)
            canopy_senesced_frac = min(1.0, canopy_senesced_frac + 0.08)

        canopy_cover_pct = round(max(0.5, canopy_live_frac * 100.0), 2)
        lai = round((canopy_cover_pct / 100.0) * (5.2 if inputs.crop_type != "maize" else 4.6), 2)

        # Biomass accumulation driven by transpiration efficiency WP* & solar radiation
        solar_mj = float(w.get("solar_mj") or 17.5)
        solar_factor = min(max(solar_mj / 14.0, 0.58), 1.05)
        if not crop_failed:
            daily_biomass_g_m2 = (
                wp_norm
                * (act_tr_mm / max(et0_adj, 0.4))
                * fert_factor
                * solar_factor
                * (1.0 - 0.35 * temp_stress_idx)
            )
            biomass_t_ha += max(daily_biomass_g_m2 * 0.01, 0.0)

        # Track stage-critical stress for reproductive Harvest Index adjustment (no biomass double counting)
        if detailed_stage == "flowering":
            flower_heat_pen = max(0.0, (t_max_c - flower_heat_c) / 7.5) if t_max_c > flower_heat_c else 0.0
            flowering_stress_accum += max(drought_stress_idx * 0.85, flower_heat_pen, cold_stress_idx * 0.9)
            flowering_days += 1
        elif detailed_stage in ("grain_formation", "grain_filling"):
            grain_stress_accum += max(drought_stress_idx * 0.7, heat_stress_idx * 0.65, aeration_stress_idx * 0.6)
            grain_days += 1

        # Progressive post-flowering Harvest Index & interim grain estimate (0 pre-flowering!)
        flw_ky = float(ky_cfg.get("flowering", 1.45))
        grn_ky = float(ky_cfg.get("grain_filling", 1.15))
        flw_mean = flowering_stress_accum / max(flowering_days, 1)
        grn_mean = grain_stress_accum / max(grain_days, 1)
        hi_reduction = min(0.95, flw_mean * 0.42 * (flw_ky / 1.4) + grn_mean * 0.32 * (grn_ky / 1.15))
        cur_hi = 0.0 if crop_failed else max(0.04, hi0 * (1.0 - hi_reduction))
        grain_progress = max(0.0, min(1.0, (frac - 0.56) / 0.38))
        daily_yield_t_ha = round(biomass_t_ha * cur_hi * grain_progress, 3)

        total_et0 += et0_adj
        total_etc += etc_mm
        total_rain += rain_mm
        total_irrig_effective += irrig_applied_mm
        total_irrig_gross += irrig_gross_today
        total_drainage += drainage_mm
        total_runoff += runoff_mm
        total_infiltration += infiltrated_to_soil

        rel_moisture_pct = round(
            max(
                min((vol_moisture_pct - theta_wp) / max(theta_fc - theta_wp, 5.0) * 80.0 + 15.0, 99.0),
                6.0,
            ),
            1,
        )
        available_water_mm = round(max(current_storage_mm - wp_storage_mm, 0.0), 1)
        wilting_idx = round(max(0.0, min(1.0, drought_stress_idx * 0.85 + (0.15 if crop_failed else 0.0))), 3)

        daily_rows.append(
            {
                "day_index": day_num,
                "sim_date": w["date"],
                "growth_stage": _coarse_stage(detailed_stage),
                "gdd_cum": round(gdd_cum, 1),
                "canopy_cover_pct": canopy_cover_pct,
                "lai": lai,
                "plant_height_m": current_height_m,
                "root_depth_m": current_root_m,
                "soil_moisture_top_pct": round(min(rel_moisture_pct + (8.0 if ponded_mm > 0 else 0.0), 100.0), 1),
                "soil_moisture_root_pct": rel_moisture_pct,
                "ponded_depth_mm": round(max(ponded_mm, surface_excess_mm), 2),
                "et0_mm": round(et0_adj, 2),
                "etc_mm": round(etc_mm, 2),
                "irrigation_mm": round(irrig_applied_mm, 2),
                "rain_mm": round(rain_mm, 2),
                "water_stress_idx": water_stress_idx,
                "temp_stress_idx": temp_stress_idx,
                "biomass_t_ha": round(biomass_t_ha, 3),
            }
        )
        daily_hydrology.append(
            {
                "day_index": day_num,
                "detailed_stage": detailed_stage,
                "development_pct": round(frac * 100.0, 1),
                "runoff_mm": round(runoff_mm, 2),
                "infiltration_mm": round(infiltrated_to_soil, 2),
                "drainage_mm": round(drainage_mm, 2),
                "soil_temp_c": soil_temp_c,
                "t_max_c": round(t_max_c, 1),
                "t_min_c": round(t_min_c, 1),
                "available_water_mm": available_water_mm,
                "drought_stress_idx": drought_stress_idx,
                "heat_stress_idx": heat_stress_idx,
                "cold_stress_idx": cold_stress_idx,
                "aeration_stress_idx": aeration_stress_idx,
                "fertility_stress_idx": fertility_stress_idx,
                "wilting_idx": wilting_idx,
                "senescence_pct": round(canopy_senesced_frac * 100.0, 1),
                "daily_yield_estimate_t_ha": daily_yield_t_ha,
                "weather_source": w["weather_source"],
                "crop_failed": crop_failed,
            }
        )

        # Stop season upon harvest maturity (after minimum physiological days) or crop failure late window
        if (day_num >= int(nominal_cycle_days * 0.72) and gdd_cum >= gdd_target) or (
            crop_failed and day_num >= min(nominal_cycle_days, day_num + 10)
        ):
            if not crop_failed:
                daily_rows[-1]["growth_stage"] = "harvest"
                daily_hydrology[-1]["detailed_stage"] = "harvest"
            break

    actual_cycle_days = len(daily_rows)
    flw_mean = flowering_stress_accum / max(flowering_days, 1)
    grn_mean = grain_stress_accum / max(grain_days, 1)
    flw_ky = float(ky_cfg.get("flowering", 1.45))
    grn_ky = float(ky_cfg.get("grain_filling", 1.15))
    hi_reduction = min(0.95, flw_mean * 0.42 * (flw_ky / 1.4) + grn_mean * 0.32 * (grn_ky / 1.15))
    effective_hi = 0.0 if crop_failed else max(0.03, hi0 * (1.0 - hi_reduction))

    if crop_failed:
        final_yield_t_ha = 0.0
    else:
        final_yield_t_ha = round(max(biomass_t_ha * effective_hi, 0.0), 2)
        if used_aquacrop and aquacrop_meta and aquacrop_meta.get("summary") and eff_day == 1:
            ac_sum = aquacrop_meta["summary"]
            for key in ("Yield (tonne/ha)", "Dry yield (tonne/ha)"):
                if key in ac_sum and ac_sum[key] is not None:
                    final_yield_t_ha = round(float(ac_sum[key]), 2)
                    break

    if final_yield_t_ha <= 0.15 and not crop_failed:
        failure_reason = failure_reason or "Severe seasonal environmental stress collapsed grain formation"

    total_water_mm = max(total_rain + total_irrig_effective, 1.0)
    water_productivity_kg_m3 = round((final_yield_t_ha * 1000.0) / (total_water_mm * 10.0), 3)

    recommended_irrigation_mm = round(
        max((total_etc - (total_rain - total_runoff) * 0.85) / max(eff_irrig, 0.45), 0.0),
        1,
    )

    # Identify real limiting factors & failure risk strictly from observed stresses
    mean_water_stress = sum(r["water_stress_idx"] for r in daily_rows) / max(actual_cycle_days, 1)
    mean_heat = sum(h["heat_stress_idx"] for h in daily_hydrology) / max(actual_cycle_days, 1)
    mean_cold = sum(h["cold_stress_idx"] for h in daily_hydrology) / max(actual_cycle_days, 1)
    mean_aeration = sum(h["aeration_stress_idx"] for h in daily_hydrology) / max(actual_cycle_days, 1)
    combined_stress = max(
        mean_water_stress,
        mean_heat,
        mean_cold,
        mean_aeration,
        fertility_stress_idx * 0.65,
    )

    limiting_factors: list[str] = []
    if crop_failed and failure_reason:
        limiting_factors.append(failure_reason)
    if water_stress_days > 8 or mean_water_stress > 0.18:
        limiting_factors.append(
            f"Moisture deficit stress ({water_stress_days} stressed days; supply {round(inputs.water_supply_mm, 1)} mm vs demand ~{recommended_irrigation_mm} mm)"
        )
    if aeration_stress_days > 5 or mean_aeration > 0.15:
        limiting_factors.append(
            f"Root-zone waterlogging / aeration stress ({aeration_stress_days} days exceeding soil drainage capacity)"
        )
    if heat_stress_days > 4 or mean_heat > 0.12:
        limiting_factors.append(
            f"High-temperature heat stress ({heat_stress_days} days above {heat_stress_c}°C)"
        )
    if cold_stress_days > 4 or mean_cold > 0.12:
        limiting_factors.append(
            f"Low-temperature cold injury / GDD delay ({cold_stress_days} days below {cold_injury_c}°C)"
        )
    if fertility_stress_idx >= 0.15:
        limiting_factors.append(
            f"Limited nutrient supply tier ({inputs.fertilizer_level.replace('_', ' ')})"
        )
    if not limiting_factors:
        limiting_factors.append("No major abiotic environmental stress detected under modeled weather")

    failure_risk = (
        "Critical / Failed"
        if crop_failed
        else "High"
        if combined_stress >= 0.45 or final_yield_t_ha < 1.2
        else "Moderate"
        if combined_stress >= 0.22
        else "Low"
    )

    # Reference potential simulation under suitable moisture/fertility/temperature for yield gap analysis
    reference_yield_t_ha: float | None = None
    yield_reduction_t_ha: float | None = None
    yield_loss_pct: float | None = None
    ref_biomass_series: list[float] = []
    if inputs.include_reference:
        req_range = thermal_cfg.get("crop_water_req_mm", [650, 950])
        opt_water = float(req_range[1]) if inputs.irrigation_method != "rainfed" else 0.0
        opt_weather = [
            {
                "date": row["date"].isoformat(),
                "t_max_c": min(max(float(row["t_max_c"]), t_opt_min + 2.0), t_opt_max),
                "t_min_c": min(max(float(row["t_min_c"]), t_opt_min - 4.0), t_opt_max - 4.0),
                "rain_mm": max(float(row["rain_mm"]), 5.0 if inputs.irrigation_method == "rainfed" else float(row["rain_mm"])),
                "et0_mm": float(row["et0_mm"]),
                "solar_mj": float(row.get("solar_mj") or 19.0),
                "source": "reference_suitable_baseline",
            }
            for row in weather_series
        ]
        ref_sim = run_crop_simulation(
            SimulationInputs(
                crop_type=inputs.crop_type,
                crop_variety=inputs.crop_variety,
                sowing_date=inputs.sowing_date,
                latitude=inputs.latitude,
                elevation_m=inputs.elevation_m,
                area_hectares=inputs.area_hectares,
                soil_type="loamy" if inputs.soil_type == "unknown" else inputs.soil_type,
                irrigation_method="drip" if inputs.irrigation_method == "rainfed" else inputs.irrigation_method,
                water_supply_mm=max(opt_water, float(req_range[1])),
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=68.0,
                fertilizer_level="balanced_npk",
                scientific_params=inputs.scientific_params,
                include_reference=False,
            ),
            observed_weather=opt_weather,
        )
        reference_yield_t_ha = float(ref_sim["summary"]["estimated_yield_t_ha"])
        ref_biomass_series = [float(r["biomass_t_ha"]) for r in ref_sim["daily_states"]]
        if reference_yield_t_ha > 0:
            yield_reduction_t_ha = round(max(reference_yield_t_ha - final_yield_t_ha, 0.0), 2)
            yield_loss_pct = round(max(0.0, min(100.0, (yield_reduction_t_ha / reference_yield_t_ha) * 100.0)), 1)

    today = date.today()
    days_elapsed = max(0, min((today - inputs.sowing_date).days, actual_cycle_days - 1))
    current_row = daily_rows[days_elapsed]
    current_hydro = daily_hydrology[days_elapsed]
    estimated_harvest_date = weather_series[actual_cycle_days - 1]["date"].isoformat()

    summary = {
        "engine": engine_name,
        "cycle_days": actual_cycle_days,
        "nominal_cycle_days": nominal_cycle_days,
        "estimated_harvest_date": estimated_harvest_date,
        "days_to_harvest": max(actual_cycle_days - (days_elapsed + 1), 0),
        "estimated_yield_t_ha": final_yield_t_ha,
        "estimated_yield_t_acre": round(final_yield_t_ha * 0.404686, 2),
        "estimated_total_tonnes": round(final_yield_t_ha * inputs.area_hectares, 2),
        "reference_potential_yield_t_ha": reference_yield_t_ha,
        "yield_reduction_t_ha": yield_reduction_t_ha,
        "yield_loss_pct": yield_loss_pct,
        "crop_condition": _condition_label(combined_stress, crop_failed),
        "crop_failed": crop_failed,
        "failure_reason": failure_reason,
        "failure_risk": failure_risk,
        "limiting_factors": limiting_factors,
        "final_biomass_t_ha": round(biomass_t_ha, 2),
        "harvest_index": round(effective_hi, 3),
        "total_et0_mm": round(total_et0, 1),
        "total_etc_mm": round(total_etc, 1),
        "total_rain_mm": round(total_rain, 1),
        "total_runoff_mm": round(total_runoff, 1),
        "total_infiltration_mm": round(total_infiltration, 1),
        "total_effective_irrigation_mm": round(total_irrig_effective, 1),
        "total_gross_irrigation_mm": round(total_irrig_gross, 1),
        "total_drainage_mm": round(total_drainage, 1),
        "recommended_irrigation_mm": recommended_irrigation_mm,
        "water_supply_mm": round(inputs.water_supply_mm, 1),
        "effective_day_index": eff_day,
        "water_productivity_kg_m3": water_productivity_kg_m3,
        "water_stress_days": water_stress_days,
        "heat_stress_days": heat_stress_days,
        "cold_stress_days": cold_stress_days,
        "aeration_stress_days": aeration_stress_days,
        "fertility_stress_idx": fertility_stress_idx,
        "mean_water_stress_idx": round(mean_water_stress, 3),
        "mean_heat_stress_idx": round(mean_heat, 3),
        "mean_cold_stress_idx": round(mean_cold, 3),
        "mean_aeration_stress_idx": round(mean_aeration, 3),
        "daily_hydrology": daily_hydrology,
        "reference_biomass_series": ref_biomass_series,
    }

    return {
        "engine": engine_name,
        "growth_stage_current": current_row["growth_stage"],
        "detailed_stage_current": current_hydro["detailed_stage"],
        "days_after_sowing": days_elapsed + 1,
        "summary": summary,
        "scene_state": {
            "growth_stage": current_row["growth_stage"],
            "detailed_stage": current_hydro["detailed_stage"],
            "plant_height_m": current_row["plant_height_m"],
            "root_depth_m": current_row["root_depth_m"],
            "canopy_cover_pct": current_row["canopy_cover_pct"],
            "soil_moisture_pct": current_row["soil_moisture_root_pct"],
            "ponded_depth_mm": current_row["ponded_depth_mm"],
            "water_stress_idx": current_row["water_stress_idx"],
            "crop_failed": crop_failed,
        },
        "daily_states": daily_rows,
    }
