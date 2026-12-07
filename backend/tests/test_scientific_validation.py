"""Scientific validation tests for Rice, Wheat, and Maize across all environmental stress regimes."""

import unittest
from datetime import date, timedelta

from fastapi.testclient import TestClient

from tests.test_support import SHARED_APP, reset_test_database  # noqa: I202
from app.simulation.engine import SimulationInputs, run_crop_simulation
from app.simulation.roadmap import (
    generate_cultivation_roadmap,
    generate_yield_recommendations,
)


def _synthetic_weather(
    start: date,
    days: int,
    t_max: float,
    t_min: float,
    rain: float,
    et0: float = 4.2,
    heat_window: tuple[int, int, float] | None = None,
) -> list[dict]:
    rows = []
    for i in range(days):
        cur = start + timedelta(days=i)
        tmax_i = t_max
        if heat_window and heat_window[0] <= i <= heat_window[1]:
            tmax_i = heat_window[2]
        rows.append(
            {
                "date": cur.isoformat(),
                "t_max_c": tmax_i,
                "t_min_c": t_min,
                "rain_mm": rain,
                "et0_mm": et0,
                "solar_mj": 19.0,
                "source": "validation_weather",
            }
        )
    return rows


class ScientificValidationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        reset_test_database()
        cls.app = SHARED_APP

    def test_rice_wheat_maize_distinct_physiological_profiles(self) -> None:
        sowing = date(2026, 6, 1)
        weather = _synthetic_weather(sowing, 200, t_max=29.0, t_min=19.0, rain=3.0, et0=4.0)

        rice = run_crop_simulation(
            SimulationInputs(
                crop_type="rice",
                crop_variety=None,
                sowing_date=sowing,
                latitude=12.5,
                elevation_m=650.0,
                area_hectares=2.0,
                soil_type="clay",
                irrigation_method="flood",
                water_supply_mm=1050.0,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=70.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=weather,
        )
        wheat = run_crop_simulation(
            SimulationInputs(
                crop_type="wheat",
                crop_variety=None,
                sowing_date=sowing,
                latitude=30.5,
                elevation_m=220.0,
                area_hectares=2.0,
                soil_type="loamy",
                irrigation_method="sprinkler",
                water_supply_mm=520.0,
                irrigation_frequency="weekly",
                initial_soil_moisture_pct=62.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=_synthetic_weather(sowing, 200, t_max=22.0, t_min=11.0, rain=1.5, et0=3.4),
        )
        maize = run_crop_simulation(
            SimulationInputs(
                crop_type="maize",
                crop_variety=None,
                sowing_date=sowing,
                latitude=42.0,
                elevation_m=280.0,
                area_hectares=2.0,
                soil_type="loamy",
                irrigation_method="drip",
                water_supply_mm=580.0,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=65.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=weather,
        )

        # Distinct crop durations, root depths, and normal paddy non-penalization
        self.assertNotEqual(rice["summary"]["cycle_days"], wheat["summary"]["cycle_days"])
        self.assertGreater(maize["scene_state"]["root_depth_m"], rice["scene_state"]["root_depth_m"])
        self.assertGreater(maize["scene_state"]["plant_height_m"], wheat["scene_state"]["plant_height_m"])
        self.assertEqual(rice["summary"]["aeration_stress_days"], 0)
        self.assertGreater(rice["summary"]["estimated_yield_t_ha"], 2.5)
        self.assertGreater(wheat["summary"]["estimated_yield_t_ha"], 2.5)
        self.assertGreater(maize["summary"]["estimated_yield_t_ha"], 3.5)

    def test_drought_rainfed_and_crop_failure_regimes(self) -> None:
        sowing = date(2026, 6, 1)
        dry_weather = _synthetic_weather(sowing, 180, t_max=34.0, t_min=22.0, rain=0.0, et0=6.2)
        rainy_weather = _synthetic_weather(sowing, 180, t_max=28.0, t_min=19.0, rain=7.0, et0=4.0)

        # 1. Low initial soil moisture + zero rain + zero irrigation -> failed establishment
        failed_germ = run_crop_simulation(
            SimulationInputs(
                crop_type="maize",
                crop_variety=None,
                sowing_date=sowing,
                latitude=20.0,
                elevation_m=300.0,
                area_hectares=1.5,
                soil_type="sandy",
                irrigation_method="rainfed",
                water_supply_mm=0.0,
                irrigation_frequency="rainfed_only",
                initial_soil_moisture_pct=8.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=dry_weather,
        )
        self.assertTrue(failed_germ["summary"]["crop_failed"])
        self.assertEqual(failed_germ["summary"]["estimated_yield_t_ha"], 0.0)

        # 2. Dry weather but sufficient irrigation -> healthy normal yield
        irrigated_in_dry = run_crop_simulation(
            SimulationInputs(
                crop_type="maize",
                crop_variety=None,
                sowing_date=sowing,
                latitude=20.0,
                elevation_m=300.0,
                area_hectares=1.5,
                soil_type="loamy",
                irrigation_method="drip",
                water_supply_mm=720.0,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=62.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=dry_weather,
        )
        self.assertFalse(irrigated_in_dry["summary"]["crop_failed"])
        self.assertGreater(irrigated_in_dry["summary"]["estimated_yield_t_ha"], 4.0)

        # 3. Rainfed with sufficient rainfall -> viable yield
        rainfed_sufficient = run_crop_simulation(
            SimulationInputs(
                crop_type="maize",
                crop_variety=None,
                sowing_date=sowing,
                latitude=20.0,
                elevation_m=300.0,
                area_hectares=1.5,
                soil_type="loamy",
                irrigation_method="rainfed",
                water_supply_mm=0.0,
                irrigation_frequency="rainfed_only",
                initial_soil_moisture_pct=60.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=rainy_weather,
        )
        self.assertGreater(rainfed_sufficient["summary"]["estimated_yield_t_ha"], 3.5)

        # 4. Prolonged mid-season drought (moist start -> zero rain/irrig) -> severe loss / failure
        prolonged_drought = run_crop_simulation(
            SimulationInputs(
                crop_type="wheat",
                crop_variety=None,
                sowing_date=sowing,
                latitude=25.0,
                elevation_m=200.0,
                area_hectares=1.5,
                soil_type="sandy",
                irrigation_method="rainfed",
                water_supply_mm=0.0,
                irrigation_frequency="rainfed_only",
                initial_soil_moisture_pct=75.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=dry_weather,
        )
        self.assertLess(prolonged_drought["summary"]["estimated_yield_t_ha"], 1.5)
        self.assertGreater(prolonged_drought["summary"]["water_stress_days"], 25)

    def test_waterlogging_heat_cold_flowering_stress_and_recovery(self) -> None:
        sowing = date(2026, 6, 1)

        # Wheat under excessive saturation vs well-drained moderate water
        heavy_flood_weather = _synthetic_weather(sowing, 180, t_max=22.0, t_min=12.0, rain=18.0, et0=2.8)
        wheat_waterlogged = run_crop_simulation(
            SimulationInputs(
                crop_type="wheat",
                crop_variety=None,
                sowing_date=sowing,
                latitude=35.0,
                elevation_m=120.0,
                area_hectares=2.0,
                soil_type="clay",
                irrigation_method="flood",
                water_supply_mm=1400.0,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=92.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=heavy_flood_weather,
        )
        wheat_optimal = run_crop_simulation(
            SimulationInputs(
                crop_type="wheat",
                crop_variety=None,
                sowing_date=sowing,
                latitude=35.0,
                elevation_m=120.0,
                area_hectares=2.0,
                soil_type="loamy",
                irrigation_method="sprinkler",
                water_supply_mm=450.0,
                irrigation_frequency="weekly",
                initial_soil_moisture_pct=62.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=_synthetic_weather(sowing, 180, t_max=22.0, t_min=11.0, rain=1.5, et0=3.2),
        )
        self.assertGreater(wheat_waterlogged["summary"]["aeration_stress_days"], 15)
        self.assertLess(
            wheat_waterlogged["summary"]["estimated_yield_t_ha"],
            wheat_optimal["summary"]["estimated_yield_t_ha"],
        )

        # Flowering heat stress on Maize (days 52-66 at 42C) reduces grain yield vs mild season
        mild_maize_weather = _synthetic_weather(sowing, 160, t_max=28.0, t_min=18.0, rain=2.0, et0=4.2)
        flower_heat_weather = _synthetic_weather(
            sowing, 160, t_max=28.0, t_min=18.0, rain=2.0, et0=4.2, heat_window=(50, 68, 42.5)
        )
        maize_base = run_crop_simulation(
            SimulationInputs(
                crop_type="maize",
                crop_variety=None,
                sowing_date=sowing,
                latitude=38.0,
                elevation_m=200.0,
                area_hectares=2.0,
                soil_type="loamy",
                irrigation_method="drip",
                water_supply_mm=600.0,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=65.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=mild_maize_weather,
        )
        maize_heat = run_crop_simulation(
            SimulationInputs(
                crop_type="maize",
                crop_variety=None,
                sowing_date=sowing,
                latitude=38.0,
                elevation_m=200.0,
                area_hectares=2.0,
                soil_type="loamy",
                irrigation_method="drip",
                water_supply_mm=600.0,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=65.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=flower_heat_weather,
        )
        self.assertLess(
            maize_heat["summary"]["estimated_yield_t_ha"],
            maize_base["summary"]["estimated_yield_t_ha"],
        )

        # Cold delay slows Rice development compared to warm optimum
        cold_rice = run_crop_simulation(
            SimulationInputs(
                crop_type="rice",
                crop_variety=None,
                sowing_date=sowing,
                latitude=40.0,
                elevation_m=400.0,
                area_hectares=2.0,
                soil_type="clay",
                irrigation_method="flood",
                water_supply_mm=800.0,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=70.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=_synthetic_weather(sowing, 200, t_max=19.0, t_min=10.5, rain=2.0, et0=2.5),
        )
        self.assertGreater(cold_rice["summary"]["cold_stress_days"], 10)
        self.assertGreater(cold_rice["summary"]["cycle_days"], 120)

        # Water Supply effective-day recovery preserves early stress yet improves late yield vs sustained low supply
        low_dry = _synthetic_weather(sowing, 160, t_max=30.0, t_min=20.0, rain=0.5, et0=5.0)
        low_full_season = run_crop_simulation(
            SimulationInputs(
                crop_type="maize",
                crop_variety=None,
                sowing_date=sowing,
                latitude=22.0,
                elevation_m=200.0,
                area_hectares=2.0,
                soil_type="loamy",
                irrigation_method="sprinkler",
                water_supply_mm=120.0,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=55.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=low_dry,
        )
        partial_recovery = run_crop_simulation(
            SimulationInputs(
                crop_type="maize",
                crop_variety=None,
                sowing_date=sowing,
                latitude=22.0,
                elevation_m=200.0,
                area_hectares=2.0,
                soil_type="loamy",
                irrigation_method="sprinkler",
                water_supply_mm=700.0,
                baseline_water_supply_mm=120.0,
                effective_day_index=35,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=55.0,
                fertilizer_level="balanced_npk",
                include_reference=False,
            ),
            observed_weather=low_dry,
        )
        # Days 1..34 identical biomass preserved; final yield improves partially
        self.assertEqual(
            partial_recovery["daily_states"][29]["biomass_t_ha"],
            low_full_season["daily_states"][29]["biomass_t_ha"],
        )
        self.assertGreater(
            partial_recovery["summary"]["estimated_yield_t_ha"],
            low_full_season["summary"]["estimated_yield_t_ha"],
        )

        # Roadmap & Recommendations verification
        inp = SimulationInputs(
            crop_type="maize",
            crop_variety=None,
            sowing_date=sowing,
            latitude=22.0,
            elevation_m=200.0,
            area_hectares=2.0,
            soil_type="loamy",
            irrigation_method="sprinkler",
            water_supply_mm=120.0,
            irrigation_frequency="every_3_days",
            initial_soil_moisture_pct=55.0,
            fertilizer_level="none",
            include_reference=True,
        )
        sim_out = run_crop_simulation(inp, observed_weather=low_dry)
        roadmap = generate_cultivation_roadmap(inp, sim_out, completed_activity_ids=["pre_land_prep"])
        recs = generate_yield_recommendations(inp, sim_out, observed_weather=low_dry)

        self.assertGreaterEqual(len(roadmap), 15)
        self.assertEqual(roadmap[0]["status"], "Completed")
        phases = {a["phase"] for a in roadmap}
        self.assertIn("Before Sowing", phases)
        self.assertIn("Flowering & Reproductive", phases)
        self.assertIn("Harvest & Post-Harvest", phases)
        self.assertTrue(any(r["id"] == "rec_water_deficit" for r in recs))

    def test_activity_completion_api_and_roadmap_persistence(self) -> None:
        with TestClient(self.app) as client:
            reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "RoadmapFarmer",
                    "country_code": "+91",
                    "mobile_number": "9845612390",
                    "password": "StrongPassword#123",
                    "confirm_password": "StrongPassword#123",
                    "preferred_language": "en",
                },
            )
            self.assertEqual(reg.status_code, 201, reg.text)
            farm_res = client.post(
                "/api/v1/farms",
                json={
                    "name": "Mandya Rice Twin",
                    "location": {
                        "label": "Mandya, India",
                        "latitude": 12.5218,
                        "longitude": 76.8951,
                        "source": "search",
                    },
                    "landArea": {"value": 2.0, "unit": "hectares"},
                    "landShape": "rectangular",
                    "dimensions": {"lengthMeters": 200, "widthMeters": 100},
                    "cropType": "rice",
                    "sowingDate": "2026-07-01",
                    "soilType": "clay",
                    "irrigationMethod": "flood",
                    "waterSupplyMm": 850.0,
                    "irrigationFrequency": "every_3_days",
                    "initialSoilMoisture": "moist",
                    "fertilizerApplication": "balanced_npk",
                },
            )
            self.assertEqual(farm_res.status_code, 201, farm_res.text)
            farm_id = farm_res.json()["id"]

            toggle = client.post(f"/api/v1/farms/{farm_id}/activities/pre_land_prep?completed=true")
            self.assertEqual(toggle.status_code, 200, toggle.text)
            self.assertIn("pre_land_prep", toggle.json()["completed_activities"])

            sim_run = client.post(
                "/api/v1/simulation/run",
                json={"farm_id": farm_id, "water_supply_mm": 620.0, "effective_day_index": 20},
            )
            self.assertEqual(sim_run.status_code, 200, sim_run.text)
            body = sim_run.json()
            self.assertIn("roadmap", body)
            self.assertIn("recommendations", body)
            self.assertIn("referencePotentialYieldTHa", body)
            self.assertTrue(any(r["id"] == "pre_land_prep" and r["completed"] for r in body["roadmap"]))


if __name__ == "__main__":
    unittest.main()
