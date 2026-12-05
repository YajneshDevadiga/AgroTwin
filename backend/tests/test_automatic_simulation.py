"""Tests for automatic location-based Open-Meteo integration, soil moisture estimation, and crop simulation."""

import unittest
from datetime import date

from fastapi.testclient import TestClient

from tests.test_support import SHARED_APP, reset_test_database  # noqa: I202
from app.simulation.engine import SimulationInputs, run_crop_simulation
from app.weather.weather_service import (
    _normalize_weather_payload,
    estimate_initial_soil_moisture,
)


class AutomaticLocationSimulationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        reset_test_database()
        cls.app = SHARED_APP

    def test_open_meteo_payload_normalization_and_soil_estimation(self) -> None:
        raw_payload = {
            "timezone": "Asia/Kolkata",
            "timezone_abbreviation": "IST",
            "utc_offset_seconds": 19800,
            "current": {
                "time": "2026-12-05T10:00",
                "temperature_2m": 28.4,
                "relative_humidity_2m": 66,
                "apparent_temperature": 30.1,
                "precipitation": 1.2,
                "rain": 1.2,
                "weather_code": 61,
                "cloud_cover": 58,
                "wind_speed_10m": 12.4,
                "wind_direction_10m": 225,
                "surface_pressure": 1011.5,
                "shortwave_radiation": 410.0,
            },
            "hourly": {
                "time": ["2026-12-05T10:00"],
                "soil_temperature_0cm": [26.8],
                "soil_temperature_6cm": [25.2],
                "soil_moisture_0_to_1cm": [0.33],
                "soil_moisture_3_to_9cm": [0.31],
                "shortwave_radiation": [410.0],
                "precipitation_probability": [72],
            },
            "daily": {
                "time": ["2026-12-04", "2026-12-05", "2026-12-06"],
                "weather_code": [2, 61, 3],
                "temperature_2m_max": [30.0, 29.5, 28.0],
                "temperature_2m_min": [20.0, 19.5, 19.0],
                "precipitation_sum": [0.0, 4.5, 1.0],
                "precipitation_probability_max": [15, 75, 30],
                "et0_fao_evapotranspiration": [4.1, 3.8, 3.6],
                "shortwave_radiation_sum": [18.2, 16.5, 17.0],
                "wind_speed_10m_max": [11.0, 14.0, 12.0],
                "uv_index_max": [7.0, 6.0, 6.5],
                "sunrise": ["2026-12-04T06:28", "2026-12-05T06:29", "2026-12-06T06:29"],
                "sunset": ["2026-12-04T17:52", "2026-12-05T17:52", "2026-12-06T17:53"],
            },
        }
        norm = _normalize_weather_payload(raw_payload, latitude=12.52, elevation_m=678.0)
        cur = norm["current"]
        self.assertEqual(cur["timezone"], "Asia/Kolkata")
        self.assertEqual(cur["sunrise"], "2026-12-05T06:29")
        self.assertEqual(cur["sunset"], "2026-12-05T17:52")
        self.assertEqual(cur["solarRadiationWm2"], 410.0)
        self.assertEqual(cur["soilTemperatureC"], 25.2)
        self.assertEqual(cur["precipProbabilityPct"], 72.0)
        self.assertFalse(norm["isStaleCache"])
        self.assertEqual(norm["availabilityStatus"], "live")

        wet_est = estimate_initial_soil_moisture("loamy", 0.34, rain_14d_mm=95.0, et0_14d_mm=38.0)
        dry_est = estimate_initial_soil_moisture("sandy", 0.08, rain_14d_mm=2.0, et0_14d_mm=65.0)
        fallback_est = estimate_initial_soil_moisture("clay", None, rain_14d_mm=60.0, et0_14d_mm=40.0)
        self.assertFalse(wet_est["isPhysicalSensor"])
        self.assertFalse(fallback_est["isPhysicalSensor"])
        self.assertGreater(wet_est["estimatedSoilMoisturePct"], dry_est["estimatedSoilMoisturePct"])
        self.assertEqual(fallback_est["estimationMethod"], "hydrological_rain_balance_fallback")

    def test_crop_simulation_water_supply_and_worldwide_locations(self) -> None:
        mandya_rice = run_crop_simulation(
            SimulationInputs(
                crop_type="rice",
                crop_variety=None,
                sowing_date=date(2026, 7, 1),
                latitude=12.5218,
                elevation_m=678.0,
                area_hectares=2.0,
                soil_type="clay",
                irrigation_method="flood",
                water_supply_mm=950.0,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=65.0,
                fertilizer_level="balanced_npk",
            )
        )
        iowa_maize_low_water = run_crop_simulation(
            SimulationInputs(
                crop_type="maize",
                crop_variety=None,
                sowing_date=date(2026, 5, 10),
                latitude=42.0308,
                elevation_m=287.0,
                area_hectares=4.0,
                soil_type="sandy",
                irrigation_method="sprinkler",
                water_supply_mm=40.0,
                irrigation_frequency="biweekly",
                initial_soil_moisture_pct=25.0,
                fertilizer_level="balanced_npk",
            )
        )
        iowa_maize_full_water = run_crop_simulation(
            SimulationInputs(
                crop_type="maize",
                crop_variety=None,
                sowing_date=date(2026, 5, 10),
                latitude=42.0308,
                elevation_m=287.0,
                area_hectares=4.0,
                soil_type="sandy",
                irrigation_method="sprinkler",
                water_supply_mm=560.0,
                irrigation_frequency="every_3_days",
                initial_soil_moisture_pct=25.0,
                fertilizer_level="balanced_npk",
            )
        )
        paris_wheat = run_crop_simulation(
            SimulationInputs(
                crop_type="wheat",
                crop_variety=None,
                sowing_date=date(2026, 3, 15),
                latitude=48.8566,
                elevation_m=35.0,
                area_hectares=3.0,
                soil_type="loamy",
                irrigation_method="rainfed",
                water_supply_mm=0.0,
                irrigation_frequency="rainfed_only",
                initial_soil_moisture_pct=55.0,
                fertilizer_level="balanced_npk",
            )
        )

        # Rice supports ponding; wheat & maize do not
        rice_max_pond = max(d["ponded_depth_mm"] for d in mandya_rice["daily_states"])
        wheat_max_pond = max(d["ponded_depth_mm"] for d in paris_wheat["daily_states"])
        self.assertGreater(rice_max_pond, 0.0)
        self.assertEqual(wheat_max_pond, 0.0)

        # Dynamic recalculation when Water Supply changes
        self.assertGreater(
            iowa_maize_full_water["summary"]["estimated_yield_t_ha"],
            iowa_maize_low_water["summary"]["estimated_yield_t_ha"],
        )
        self.assertIn("recommended_irrigation_mm", iowa_maize_low_water["summary"])
        self.assertIn("daily_hydrology", iowa_maize_full_water["summary"])
        self.assertGreater(len(paris_wheat["summary"]["daily_hydrology"]), 90)

    def test_api_simulation_run_updates_water_supply_and_returns_hydrology(self) -> None:
        with TestClient(self.app) as client:
            reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "AutoSimFarmer",
                    "country_code": "+91",
                    "mobile_number": "9812345670",
                    "password": "StrongPassword#123",
                    "confirm_password": "StrongPassword#123",
                    "preferred_language": "en",
                },
            )
            self.assertEqual(reg.status_code, 201, reg.text)

            farm_res = client.post(
                "/api/v1/farms",
                json={
                    "name": "Paris Wheat Parcel",
                    "location": {
                        "label": "Paris, France",
                        "latitude": 48.8566,
                        "longitude": 2.3522,
                        "source": "search",
                    },
                    "landArea": {"value": 3.0, "unit": "hectares"},
                    "landShape": "rectangular",
                    "dimensions": {"lengthMeters": 200, "widthMeters": 150},
                    "cropType": "wheat",
                    "sowingDate": "2026-04-01",
                    "soilType": "loamy",
                    "irrigationMethod": "sprinkler",
                    "waterSupplyMm": 120.0,
                    "irrigationFrequency": "weekly",
                    "initialSoilMoisture": "moist",
                    "fertilizerApplication": "balanced_npk",
                },
            )
            self.assertEqual(farm_res.status_code, 201, farm_res.text)
            farm_id = farm_res.json()["id"]

            run_low = client.post(
                "/api/v1/simulation/run",
                json={"farm_id": farm_id, "water_supply_mm": 60.0, "persist_water_supply": True},
            )
            self.assertEqual(run_low.status_code, 200, run_low.text)
            low_body = run_low.json()

            run_high = client.post(
                "/api/v1/simulation/run",
                json={"farm_id": farm_id, "water_supply_mm": 480.0, "persist_water_supply": True},
            )
            self.assertEqual(run_high.status_code, 200, run_high.text)
            high_body = run_high.json()

            self.assertEqual(low_body["waterSupplyMm"], 60.0)
            self.assertEqual(high_body["waterSupplyMm"], 480.0)
            self.assertGreater(len(high_body["timeline"]), 50)
            first_day = high_body["timeline"][0]
            self.assertIn("drainageMm", first_day)
            self.assertIn("runoffMm", first_day)
            self.assertIn("infiltrationMm", first_day)
            self.assertIn("soilTempC", first_day)
            self.assertIn("recommendedIrrigationMm", high_body)

            # Confirm farm waterSupplyMm persisted across simulation run
            farm_check = client.get(f"/api/v1/farms/{farm_id}")
            self.assertEqual(farm_check.status_code, 200)
            self.assertEqual(farm_check.json()["waterSupplyMm"], 480.0)


if __name__ == "__main__":
    unittest.main()
