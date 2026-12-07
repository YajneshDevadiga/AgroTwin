"""Dynamic crop cultivation roadmap and simulation-backed yield improvement recommendations."""

from datetime import date, timedelta
from typing import Any

from app.simulation.engine import SimulationInputs, run_crop_simulation


_CROP_REFERENCES: dict[str, str] = {
    "rice": "IRRI Rice Production Manual & FAO-56 Paddy Guidelines",
    "wheat": "CIMMYT Wheat Agronomy Handbook & ICAR Package of Practices",
    "maize": "CIMMYT Maize Production Guide & FAO-56 Crop Evapotranspiration",
}

_SPACING_GUIDANCE: dict[str, str] = {
    "rice": "20 cm × 15 cm hill spacing; 2–3 cm depth (transplanted or direct-seeded)",
    "wheat": "20–22.5 cm row spacing; 4–5 cm sowing depth into moist seedbed",
    "maize": "60–75 cm ridge-furrow row spacing × 20–25 cm plant spacing; 4–5 cm depth",
}


def _stage_day_lookup(
    daily_states: list[dict[str, Any]], daily_hydrology: list[dict[str, Any]], nominal_cycle: int
) -> dict[str, int]:
    """Find the first simulated day index for key crop developmental milestones."""
    found: dict[str, int] = {}
    for row, hydro in zip(daily_states, daily_hydrology):
        st = str(hydro.get("detailed_stage") or row.get("growth_stage") or "")
        if st and st not in found:
            found[st] = int(row["day_index"])
    return {
        "sowing": found.get("sowing", 1),
        "germination": found.get("germination", 4),
        "emergence": found.get("emergence", 9),
        "vegetative": found.get("tillering") or found.get("vegetative") or max(16, int(nominal_cycle * 0.18)),
        "stem": found.get("stem_elongation", max(30, int(nominal_cycle * 0.34))),
        "flowering": found.get("flowering", max(52, int(nominal_cycle * 0.52))),
        "grain_formation": found.get("grain_formation", max(68, int(nominal_cycle * 0.66))),
        "grain_filling": found.get("grain_filling", max(82, int(nominal_cycle * 0.78))),
        "maturity": found.get("maturity", max(96, int(nominal_cycle * 0.90))),
        "harvest": found.get("harvest", max(len(daily_states), int(nominal_cycle))),
    }


def _compute_status(
    activity_id: str,
    start_date: date,
    end_date: date,
    completed_ids: set[str],
    has_warning: bool,
    today: date,
) -> str:
    if activity_id in completed_ids:
        return "Completed"
    if start_date <= today <= end_date:
        return "Attention required" if has_warning else "Due today"
    if today > end_date:
        return "Delayed"
    if has_warning and (start_date - today).days <= 7:
        return "Attention required"
    return "Upcoming"


def generate_cultivation_roadmap(
    inputs: SimulationInputs,
    sim_result: dict[str, Any],
    completed_activity_ids: list[str] | None = None,
    reference_today: date | None = None,
) -> list[dict[str, Any]]:
    """Generate complete sowing-to-harvest farmer activity roadmap grounded in simulation state."""
    crop = inputs.crop_type
    soil = inputs.soil_type
    irrig = inputs.irrigation_method
    summary = sim_result["summary"]
    daily_states = sim_result["daily_states"]
    daily_hydro = summary.get("daily_hydrology") or []
    completed_set = set(completed_activity_ids or [])
    today = reference_today or date.today()
    sowing_dt = inputs.sowing_date
    nominal_cycle = int(summary.get("nominal_cycle_days", len(daily_states) or 120))
    ms = _stage_day_lookup(daily_states, daily_hydro, nominal_cycle)
    crop_ref = _CROP_REFERENCES.get(crop, "FAO-56 & Regional Extension Agronomy Guide")
    spacing_txt = _SPACING_GUIDANCE.get(crop, "Follow regional row and plant spacing standards.")

    water_stress_days = int(summary.get("water_stress_days", 0))
    heat_stress_days = int(summary.get("heat_stress_days", 0))
    cold_stress_days = int(summary.get("cold_stress_days", 0))
    aeration_days = int(summary.get("aeration_stress_days", 0))
    drain_warn = (
        f"Excess soil moisture / aeration risk detected ({aeration_days}d). Inspect outlet drains."
        if aeration_days > 3
        else (
            "Sandy soils drain rapidly; shorten irrigation intervals rather than heavy single doses."
            if soil == "sandy"
            else None
        )
    )
    water_warn = (
        f"Simulated moisture deficit across {water_stress_days} days — prioritize critical-stage wetting."
        if water_stress_days > 5
        else None
    )
    heat_warn = (
        f"Heat threshold exceeded on {heat_stress_days} days; avoid midday stress and keep topsoil cool."
        if heat_stress_days > 3
        else None
    )
    cold_warn = (
        f"Low-temperature delay/injury noted ({cold_stress_days} days); monitor seedling vigor."
        if cold_stress_days > 3
        else None
    )

    def _entry(
        aid: str,
        phase: str,
        name: str,
        rel_start: int,
        rel_end: int,
        stage_label: str,
        what: str,
        why: str,
        method: str,
        conditions: str,
        benefit: str,
        warning: str | None = None,
        source: str | None = None,
    ) -> dict[str, Any]:
        s_dt = sowing_dt + timedelta(days=rel_start)
        e_dt = sowing_dt + timedelta(days=rel_end)
        status = _compute_status(aid, s_dt, e_dt, completed_set, bool(warning), today)
        rel_label = (
            f"{abs(rel_start)}–{abs(rel_end)}d before sowing"
            if rel_end < 0
            else f"DAS {rel_start}–{rel_end}"
        )
        return {
            "id": aid,
            "phase": phase,
            "activity_name": name,
            "recommended_start_date": s_dt.isoformat(),
            "recommended_end_date": e_dt.isoformat(),
            "days_from_sowing": rel_label,
            "day_offset_start": rel_start,
            "day_offset_end": rel_end,
            "growth_stage": stage_label,
            "what_to_do": what,
            "why_important": why,
            "recommended_method": method,
            "required_conditions": conditions,
            "expected_benefit": benefit,
            "warnings": warning,
            "status": status,
            "completed": aid in completed_set,
            "source_reference": source or crop_ref,
        }

    activities: list[dict[str, Any]] = [
        # 1. BEFORE SOWING
        _entry(
            "pre_land_prep",
            "Before Sowing",
            "Primary Land Preparation & Tillage",
            -21,
            -12,
            "Pre-sowing",
            f"Plough and break compacted clods to prepare a fine-to-medium tilth suited for {crop} on {soil} soil.",
            "Improves root zone aeration, infiltration, and uniform seedbed contact.",
            "Puddling & bund repair for flooded rice" if crop == "rice" and irrig in ("flood", "alternate_wetting_drying") else "Subsoil loosening + harrowing along field contour",
            "Soil workable (friable moisture, not waterlogged)",
            "Uniform germination and deeper root architecture",
            drain_warn if soil == "clay" else None,
        ),
        _entry(
            "pre_soil_test",
            "Before Sowing",
            "Laboratory Soil Test & Organic Amendment",
            -20,
            -10,
            "Pre-sowing",
            "Collect representative topsoil samples (0–15 cm) to measure soil pH, EC, organic carbon, and available NPK.",
            "Prevents blind fertilizer application and aligns nutrients with crop removal.",
            "Composite zig-zag soil coring sent to regional soil testing lab",
            "Dry to moist pre-fertilization soil",
            "Targeted basal fertility without nutrient burn or leaching",
        ),
        _entry(
            "pre_levelling",
            "Before Sowing",
            "Field Levelling & Bunding",
            -14,
            -7,
            "Pre-sowing",
            "Level the plot slope to avoid localized ponding depressions or dry high spots.",
            f"Essential for uniform distribution under {irrig.replace('_', ' ')} irrigation.",
            "Laser land leveller or wooden planker pass",
            "Clear dry field prior to pre-irrigation",
            "Uniform water advance and reduced runoff losses",
        ),
        _entry(
            "pre_drainage",
            "Before Sowing",
            "Drainage & Runoff Outlet Preparation",
            -12,
            -5,
            "Pre-sowing",
            "Clear perimeter surface drains and furrow outlets to safely route storm runoff.",
            "Protects emerging roots against anoxic waterlogging during heavy rainfall.",
            "Construct shallow perimeter drainage trenches with silt trap",
            "Dry soil before monsoon or heavy irrigation events",
            "Prevents seedling damping-off and root hypoxia",
            drain_warn,
        ),
        _entry(
            "pre_seed_window",
            "Before Sowing",
            "Seed Selection, Treatment & Sowing Window Check",
            -10,
            -1,
            "Pre-sowing",
            f"Verify certified seed germination rate (>85%) for {inputs.crop_variety or crop.title()} and review 7-day forecast temperature/rain before sowing.",
            "Sub-threshold soil cold or extreme dry topsoil stalls germination.",
            "Use certified seed with region-approved bio/seed-protectant treatment per local extension label",
            f"Mean temperature near crop optimum and moist top 5 cm seedbed",
            "Strong uniform stand establishment",
            cold_warn,
        ),
        _entry(
            "pre_basal_plan",
            "Before Sowing",
            "Basal Nutrient & Moisture Readiness Plan",
            -5,
            0,
            "Pre-sowing",
            "Align organic compost and basal NPK planning to your lab soil test report and local extension schedule.",
            "Supports early root proliferation without excess vegetative lodging.",
            f"Incorporate basal amendment (current plan: {inputs.fertilizer_level.replace('_', ' ')}) ahead of sowing",
            "Moist topsoil before seeding",
            "Healthy initial vigor",
            "Low nutrient input tier modeled — check soil test to verify sufficiency." if float(summary.get("fertility_stress_idx", 0)) >= 0.15 else None,
        ),

        # 2. SOWING & ESTABLISHMENT
        _entry(
            "sow_planting",
            "Sowing & Establishment",
            "Seed Sowing" if crop != "rice" else "Transplanting / Rice Seeding",
            0,
            2,
            "Sowing / Germination",
            f"Establish {crop} stand using documented geometry: {spacing_txt}.",
            "Uniform spacing maximizes light interception and minimizes inter-plant competition.",
            "Seed drill / precision planter / line transplanting",
            "Seedbed moisture adequate (no standing crust or severe freeze)",
            "Target plant population per m²",
            cold_warn or water_warn,
        ),
        _entry(
            "sow_initial_irrig",
            "Sowing & Establishment",
            "Initial Establishment Moisture & Germination Check",
            1,
            max(6, ms["germination"] + 2),
            "Germination",
            "Provide light germination wetting only if topsoil moisture sits below field emergence threshold; avoid heavy flooding immediately after dry-seeding.",
            "Seeds require oxygenated topsoil moisture to imbibe and sprout.",
            f"Light wetting via {irrig.replace('_', ' ')}" if irrig != "rainfed" else "Conserve seedbed moisture with light residue cover",
            "Avoid crusting or prolonged inundation",
            "Rapid, synchronized coleoptile emergence",
            water_warn,
        ),
        _entry(
            "sow_stand_inspect",
            "Sowing & Establishment",
            "Emergence Stand & Gap Inspection",
            ms["emergence"],
            ms["emergence"] + 5,
            "Emergence",
            "Walk representative transects to count emerged seedlings and identify patchy gaps caused by birds, crusting, or moisture deficits.",
            "Early gap filling prevents permanent canopy loss.",
            "Visual stand count across 1 m × 1 m quadrants",
            "Morning field walk after full emergence",
            "Full target canopy density",
            "Simulated crop failure / poor establishment risk — inspect field stand immediately." if summary.get("crop_failed") else None,
        ),

        # 3. VEGETATIVE DEVELOPMENT
        _entry(
            "veg_irrig_sched",
            "Vegetative Development",
            "Vegetative Irrigation & Root-Zone Moisture Tracking",
            ms["vegetative"],
            ms["stem"],
            "Tillering / Vegetative",
            f"Deliver scheduled water supply aligned with root expansion ({irrig.replace('_', ' ')}). Check top 15–30 cm moisture before adding extra water.",
            "Balanced vegetative water builds deep roots and productive tillers/leaves without leaching nitrogen.",
            f"Follow {inputs.irrigation_frequency.replace('_', ' ')} cycle adjusted for forecast rainfall",
            "Moderate evaporative demand; pause ahead of heavy rain forecast",
            "Strong tiller count / leaf area index (LAI)",
            water_warn or drain_warn,
        ),
        _entry(
            "veg_weed_mgmt",
            "Vegetative Development",
            "Critical-Period Weed Management",
            ms["vegetative"] + 3,
            ms["stem"] - 2,
            "Vegetative / Stem Elongation",
            "Keep the canopy weed-free during the critical early competition window before canopy closure.",
            "Weeds compete aggressively for topsoil water, light, and nitrogen during stem establishment.",
            "Inter-row mechanical weeding / rotary hoe / cono-weeder (rice)",
            "Moist but non-muddy soil (except shallow paddy cono-weeding)",
            "Preserves water & nutrients strictly for crop biomass",
        ),
        _entry(
            "veg_nutrient_pest",
            "Vegetative Development",
            "Top-Dress Nutrient Timing & Pest/Disease Scouting",
            ms["stem"] - 4,
            ms["flowering"] - 5,
            "Stem Elongation",
            "Evaluate leaf greenness/vigor against regional crop norms and scout leaf undersides/collars for stem borers, rust pustules, blast lesions, or blight.",
            "Early scouting enables low-impact IPM before reproductive structures emerge.",
            "Inspect 20 random plants across plot corners & center; align split N strictly per local lab recommendation",
            "Dry foliage window for accurate lesion inspection",
            "Healthy photosynthetic flag/upper canopy entering flowering",
            heat_warn,
        ),

        # 4. FLOWERING & REPRODUCTIVE
        _entry(
            "flw_critical_irrig",
            "Flowering & Reproductive",
            "Critical-Stage Flowering Water & Thermal Protection",
            max(ms["flowering"] - 3, ms["stem"] + 2),
            ms["grain_formation"] - 1,
            "Flowering / Silking / Heading",
            "Maintain stress-free root-zone moisture (near 60–80% available water) across pollination/anthesis and monitor heat/cold spikes closely.",
            "Water or heat stress during flowering causes irreversible pollen sterility and sharp grain-number loss.",
            "Timely light-to-moderate irrigation ahead of peak afternoon warmth; avoid prolonged waterlogging in wheat/maize",
            f"Avoid canopy temps > {summary.get('flowering_heat_ref', 32)}°C with dry soil",
            "Protects spikelet fertility / maize silking synchronization",
            water_warn or heat_warn or cold_warn,
        ),
        _entry(
            "flw_health_inspect",
            "Flowering & Reproductive",
            "Reproductive Canopy & Ear/Panicle Inspection",
            ms["flowering"] + 2,
            ms["grain_formation"],
            "Flowering",
            "Inspect emerging panicles, wheat spikes, or maize tassels & silks for uniform extrusion and freedom from head/ear diseases.",
            "Determines potential grain sites per square meter.",
            "Targeted morning field transect walk",
            "Low wind, dry canopy",
            "Early detection of panicle blast, Fusarium head blight, or silk clipping",
        ),

        # 5. GRAIN DEVELOPMENT
        _entry(
            "grn_filling_check",
            "Grain Development",
            "Grain Formation & Filling Moisture Management",
            ms["grain_formation"],
            ms["maturity"] - 3,
            "Grain Formation / Filling",
            "Monitor milky-to-dough grain filling progression and sustain adequate root-zone moisture without waterlogging or lodging risk.",
            "Sustained leaf transpiration drives starch translocation and thousand-grain weight.",
            "Maintain steady root moisture; drain excess storm water promptly",
            "Avoid windy flood saturation which triggers lodging",
            "Maximizes grain weight and reduces shriveled kernels",
            water_warn or drain_warn or heat_warn,
        ),

        # 6. HARVEST & POST-HARVEST
        _entry(
            "hrv_cessation",
            "Harvest & Post-Harvest",
            "Pre-Harvest Irrigation Cessation & Maturity Check",
            max(ms["maturity"] - 2, ms["grain_filling"] + 3),
            ms["harvest"] - 4,
            "Maturity",
            "Gradually stop irrigation 7–14 days before harvest readiness (or drain rice paddy cleanly) once grains reach hard-dough physiological maturity.",
            "Promotes uniform grain drying, reduces fungal mold, and firms soil for harvest machinery.",
            "Check black-layer (maize) or hard-dough golden panicles/spikes",
            "Dry forecast window preferred",
            "Cleaner grain, easier threshing, zero soil compaction",
        ),
        _entry(
            "hrv_harvest_storage",
            "Harvest & Post-Harvest",
            "Harvest Timing, Drying & Safe Storage",
            max(ms["harvest"] - 3, ms["maturity"] + 3),
            ms["harvest"] + 4,
            "Harvest",
            "Harvest promptly at optimal moisture (wheat ~12–14%, rice ~20–22%, maize ~18–20% dried cleanly to 12–13% for safe storage).",
            "Prevents shattering losses in dry heat, sprouting from late rains, and mycotoxin growth in storage.",
            "Dry threshed grain to safe moisture on clean tarpaulins/solar dryer before airtight bagging",
            "Clear dry harvest days",
            "Protects final grain quality and marketable yield",
        ),
    ]

    return activities


def generate_yield_recommendations(
    inputs: SimulationInputs,
    sim_result: dict[str, Any],
    observed_weather: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Analyze yield-limiting stresses and run targeted comparison simulations where scientifically supported."""
    summary = sim_result["summary"]
    crop = inputs.crop_type
    ref_source = _CROP_REFERENCES.get(crop, "FAO-56 & AquaCrop Agronomic Guides")
    recs: list[dict[str, Any]] = []

    rec_irrig = float(summary.get("recommended_irrigation_mm", 0.0))
    cur_irrig = float(summary.get("water_supply_mm", 0.0))
    water_stress_days = int(summary.get("water_stress_days", 0))
    aeration_days = int(summary.get("aeration_stress_days", 0))
    heat_days = int(summary.get("heat_stress_days", 0))
    cold_days = int(summary.get("cold_stress_days", 0))
    fert_stress = float(summary.get("fertility_stress_idx", 0.0))
    cur_yield = float(summary.get("estimated_yield_t_ha", 0.0))

    # 1. Water Deficit -> compute real counterfactual yield delta with optimized irrigation
    if (water_stress_days >= 5 or rec_irrig > cur_irrig * 1.15) and inputs.irrigation_method != "rainfed":
        target_ws = round(min(max(rec_irrig, cur_irrig + 80.0), 1600.0), 1)
        alt_sim = run_crop_simulation(
            SimulationInputs(
                crop_type=inputs.crop_type,
                crop_variety=inputs.crop_variety,
                sowing_date=inputs.sowing_date,
                latitude=inputs.latitude,
                elevation_m=inputs.elevation_m,
                area_hectares=inputs.area_hectares,
                soil_type=inputs.soil_type,
                irrigation_method=inputs.irrigation_method,
                water_supply_mm=target_ws,
                irrigation_frequency=(
                    "every_3_days" if inputs.irrigation_frequency in ("biweekly", "weekly") else inputs.irrigation_frequency
                ),
                initial_soil_moisture_pct=inputs.initial_soil_moisture_pct,
                fertilizer_level=inputs.fertilizer_level,
                scientific_params=inputs.scientific_params,
                include_reference=False,
            ),
            observed_weather=observed_weather,
        )
        alt_yield = float(alt_sim["summary"]["estimated_yield_t_ha"])
        gain = round(max(alt_yield - cur_yield, 0.0), 2)
        recs.append(
            {
                "id": "rec_water_deficit",
                "problem": f"Moisture Deficit ({water_stress_days} stressed days; supply {cur_irrig:.0f} mm vs modeled demand {rec_irrig:.0f} mm)",
                "action": f"Increase seasonal Water Supply toward ~{target_ws:.0f} mm split across regular events, prioritizing germination and flowering.",
                "timing": "Apply from current active growth stage through grain filling (skip on rainy days)",
                "reason": "Root-zone depletion drops below crop stomatal threshold (p_sto), suppressing transpiration and biomass accumulation.",
                "priority": "High" if water_stress_days >= 12 or gain >= 0.5 else "Medium",
                "expected_benefit": "Stabilizes canopy expansion, flowering pollination, and grain fill.",
                "potential_gain_t_ha": gain if gain > 0.05 else None,
                "source_reference": f"Simulation counterfactual comparison + {ref_source}",
            }
        )
    elif inputs.irrigation_method == "rainfed" and water_stress_days >= 6:
        recs.append(
            {
                "id": "rec_rainfed_conservation",
                "problem": f"Rainfed Moisture Deficit ({water_stress_days} water-stressed days)",
                "action": "Adopt surface residue mulching, furrow rainwater harvesting, or supplemental life-saving irrigation if water storage is available.",
                "timing": "Prioritize pre-flowering and early grain-filling moisture retention",
                "reason": "Natural rainfall at these coordinates does not fully cover seasonal crop ETc.",
                "priority": "High",
                "expected_benefit": "Reduces soil evaporation and cushions critical-stage stress.",
                "potential_gain_t_ha": None,
                "source_reference": ref_source,
            }
        )

    # 2. Excessive Water / Waterlogging / Drainage
    if aeration_days >= 4 or (
        cur_irrig > max(rec_irrig * 1.45, 250.0) and inputs.crop_type != "rice"
    ):
        recs.append(
            {
                "id": "rec_excess_water",
                "problem": f"Excess Soil Water / Aeration Stress ({aeration_days} hypoxic days; drainage loss {summary.get('total_drainage_mm', 0)} mm)",
                "action": "Reduce irrigation dose per event and open surface/sub-surface furrow drains to clear standing saturation within 24 hours.",
                "timing": "Immediately prior to forecasted heavy rain events",
                "reason": f"{crop.title()} roots suffer oxygen deprivation above Field Capacity, limiting root growth and nutrient uptake.",
                "priority": "High" if aeration_days >= 8 else "Medium",
                "expected_benefit": "Prevents root dieback, chlorosis, and nutrient leaching.",
                "potential_gain_t_ha": None,
                "source_reference": ref_source,
            }
        )

    # 3. Heat Stress
    if heat_days >= 4:
        recs.append(
            {
                "id": "rec_heat_stress",
                "problem": f"Elevated Canopy Heat Stress ({heat_days} hot days exceeding crop threshold)",
                "action": "Schedule light evening or early-morning irrigation during heat waves and avoid letting soil fall dry ahead of flowering.",
                "timing": "Peak afternoon warmth and pre-anthesis week",
                "reason": "High temperatures coupled with water deficit induce spikelet sterility and accelerate leaf senescence.",
                "priority": "High" if heat_days >= 10 else "Medium",
                "expected_benefit": "Cools crop microclimate via sustained transpirational cooling.",
                "potential_gain_t_ha": None,
                "source_reference": ref_source,
            }
        )

    # 4. Cold Stress / Unsuitable Sowing Window
    if cold_days >= 5:
        recs.append(
            {
                "id": "rec_cold_sowing",
                "problem": f"Low-Temperature Stress / Delayed Development ({cold_days} cold days)",
                "action": "Evaluate shifting next-season sowing date into a warmer window or adopting a cold-tolerant variety; maintain shallow moist root zones during frost risk.",
                "timing": "Pre-sowing calendar planning & cold snaps",
                "reason": "Sub-optimal temperatures slow GDD progression, stall emergence, and risk frost damage.",
                "priority": "High" if cold_days >= 12 or summary.get("crop_failed") else "Medium",
                "expected_benefit": "Avoids germination failure and shortens exposed vegetative phase.",
                "potential_gain_t_ha": None,
                "source_reference": ref_source,
            }
        )

    # 5. Fertility Tier Limitation
    if fert_stress >= 0.15:
        alt_fert = run_crop_simulation(
            SimulationInputs(
                crop_type=inputs.crop_type,
                crop_variety=inputs.crop_variety,
                sowing_date=inputs.sowing_date,
                latitude=inputs.latitude,
                elevation_m=inputs.elevation_m,
                area_hectares=inputs.area_hectares,
                soil_type=inputs.soil_type,
                irrigation_method=inputs.irrigation_method,
                water_supply_mm=inputs.water_supply_mm,
                irrigation_frequency=inputs.irrigation_frequency,
                initial_soil_moisture_pct=inputs.initial_soil_moisture_pct,
                fertilizer_level="balanced_npk",
                scientific_params=inputs.scientific_params,
                include_reference=False,
            ),
            observed_weather=observed_weather,
        )
        gain_f = round(max(float(alt_fert["summary"]["estimated_yield_t_ha"]) - cur_yield, 0.0), 2)
        recs.append(
            {
                "id": "rec_fertility_plan",
                "problem": f"Sub-optimal Nutrient Input Plan ({inputs.fertilizer_level.replace('_', ' ')})",
                "action": "Conduct a laboratory soil test and adopt split balanced NPK application synchronized with vegetative tillering/elongation.",
                "timing": "Basal + active vegetative top-dressing",
                "reason": "Low nutrient availability restricts canopy radiation-use efficiency (WP*) and maximum leaf cover.",
                "priority": "Medium",
                "expected_benefit": "Improves biomass conversion efficiency without excessive leaching.",
                "potential_gain_t_ha": gain_f if gain_f > 0.05 else None,
                "source_reference": f"Simulation balanced-NPK comparison + {ref_source}",
            }
        )

    if not recs:
        recs.append(
            {
                "id": "rec_maintain",
                "problem": "Low Stress Balance Detected Across Modeled Season",
                "action": "Maintain current irrigation schedule, track 7-day Open-Meteo rainfall forecasts, and scout pests ahead of reproductive stages.",
                "timing": "Weekly monitoring through maturity",
                "reason": "Modeled water, thermal, and soil aeration conditions remain near crop optimum.",
                "priority": "Low",
                "expected_benefit": "Preserves projected grain filling and avoids late-season over-irrigation.",
                "potential_gain_t_ha": None,
                "source_reference": ref_source,
            }
        )

    priority_rank = {"High": 0, "Medium": 1, "Low": 2}
    recs.sort(key=lambda r: priority_rank.get(r["priority"], 3))
    return recs
