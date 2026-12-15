"""End-to-end backend tests across GIS, Domain Catalogs, Farms, Weather ET0, Simulation, Scenarios, ML, Reports, Assistant & Translations."""

import csv
import io
import os
import unittest
from datetime import date
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

from tests.test_support import SHARED_APP, TEST_TMP_DIR, reset_test_database  # noqa: I202
from app.config.settings import get_settings
from app.ml.yield_model.trainer import train_yield_models
from app.weather.et0 import compute_fao56_et0
from app.weather.weather_service import generate_weather_alerts_from_forecast


class FullPlatformWorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        reset_test_database()
        cls.app = SHARED_APP

    def test_et0_and_weather_alert_rules(self) -> None:
        et0 = compute_fao56_et0(
            t_max_c=33.0,
            t_min_c=21.0,
            rh_mean_pct=55.0,
            wind_speed_2m_ms=2.1,
            solar_radiation_mj_m2=21.5,
            latitude_deg=12.52,
            elevation_m=678.0,
            target_date=date(2026, 7, 15),
        )
        self.assertGreater(et0, 3.0)
        self.assertLess(et0, 9.0)

        alerts = generate_weather_alerts_from_forecast(
            {
                "forecast_7d": [
                    {"t_max_c": 41.2, "t_min_c": 24.0, "precipitation_mm": 0.0, "et0_mm": 6.5},
                    {"t_max_c": 39.5, "t_min_c": 23.5, "precipitation_mm": 62.0, "et0_mm": 5.8},
                ]
            }
        )
        types = {a["alert_type"] for a in alerts}
        self.assertIn("heat_stress", types)
        self.assertIn("heavy_rainfall", types)

    def test_full_farmer_simulation_scenario_yield_disease_report_assistant_workflow(self) -> None:
        with TestClient(self.app) as client:
            reg_a = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "Farmer One",
                    "country_code": "+91",
                    "mobile_number": "9111111111",
                    "password": "Password#2026",
                    "confirm_password": "Password#2026",
                },
            )
            self.assertEqual(reg_a.status_code, 201)
            headers_a = {"Authorization": f"Bearer {reg_a.json()['access_token']}"}

            reg_b = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "Farmer Two",
                    "country_code": "+91",
                    "mobile_number": "9222222222",
                    "password": "Password#2026",
                    "confirm_password": "Password#2026",
                },
            )
            self.assertEqual(reg_b.status_code, 201)
            headers_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}

            # Domain catalogs strictly enforce Rice, Wheat, Maize
            crops_res = client.get("/api/v1/crops")
            self.assertEqual(crops_res.status_code, 200)
            self.assertEqual(crops_res.json()["supported_crops"], ["rice", "wheat", "maize"])
            self.assertEqual(client.get("/api/v1/crops/cotton").status_code, 404)
            self.assertEqual(client.get("/api/v1/soils").status_code, 200)
            self.assertEqual(client.get("/api/v1/irrigation/methods").status_code, 200)

            # Hierarchical GIS browse
            browse_res = client.get(
                "/api/v1/locations/browse",
                params={"country": "India", "state": "Karnataka", "district": "Mandya"},
            )
            self.assertEqual(browse_res.status_code, 200)
            self.assertGreaterEqual(len(browse_res.json()["items"]), 1)

            # Polygon validation: reject self-intersecting bowtie polygon
            bad_poly = client.post(
                "/api/v1/locations/validate-polygon",
                json={
                    "coordinates": [
                        [76.89, 12.52],
                        [76.90, 12.53],
                        [76.89, 12.53],
                        [76.90, 12.52],
                    ]
                },
            )
            self.assertEqual(bad_poly.status_code, 422)
            self.assertEqual(bad_poly.json()["code"], "SELF_INTERSECTING_POLYGON")

            # Valid polygon
            good_poly = client.post(
                "/api/v1/locations/validate-polygon",
                json={
                    "coordinates": [
                        [76.890, 12.520],
                        [76.894, 12.520],
                        [76.894, 12.523],
                        [76.890, 12.523],
                    ],
                    "declared_area_value": 5.0,
                    "declared_area_unit": "acres",
                },
            )
            self.assertEqual(good_poly.status_code, 200)
            self.assertTrue(good_poly.json()["valid"])

            # Create Farm using exact frontend FarmProfile defaults (string moisture, balanced_npk, null water)
            farm_res = client.post(
                "/api/v1/farms",
                headers=headers_a,
                json={
                    "name": "Cauvery Delta Paddy Block",
                    "location": {
                        "label": "Mandya, Karnataka, India",
                        "latitude": 12.5218,
                        "longitude": 76.8951,
                        "elevationMeters": 678.0,
                        "country": "India",
                        "state": "Karnataka",
                        "district": "Mandya",
                        "locality": "Mandya",
                        "source": "search",
                    },
                    "landArea": {"value": 4.5, "unit": "acres", "hectares": 1.821},
                    "landShape": "rectangular",
                    "dimensions": {"lengthMeters": 165.0, "widthMeters": 110.0},
                    "cropType": "rice",
                    "sowingDate": "2026-06-15",
                    "soilType": "clay",
                    "irrigationMethod": "flood",
                    "waterSupplyMm": None,
                    "irrigationFrequency": "stage_based",
                    "initialSoilMoisture": "moist",
                    "initialSoilMoisturePct": 68.0,
                    "fertilizerApplication": "balanced_npk",
                    "cropVariety": "ir64",
                },
            )
            self.assertEqual(farm_res.status_code, 201)
            self.assertEqual(farm_res.json()["initialSoilMoisture"], "moist")
            farm_id = farm_res.json()["id"]

            # Farmer Two cannot access Farmer One's farm
            self.assertEqual(
                client.get(f"/api/v1/farms/{farm_id}", headers=headers_b).status_code, 404
            )

            # 3D Scene state endpoint
            scene_res = client.get(f"/api/v1/farms/{farm_id}/3d-state", headers=headers_a)
            self.assertEqual(scene_res.status_code, 200)
            self.assertEqual(scene_res.json()["crop_type"], "rice")

            # Live weather bundle check (Open-Meteo cached on backend)
            wx_res = client.get("/api/v1/weather", params={"lat": 12.5218, "lon": 76.8951})
            self.assertEqual(wx_res.status_code, 200)
            self.assertIn("current", wx_res.json())

            # Run scientific crop simulation
            sim_res = client.post(
                "/api/v1/simulation/run", headers=headers_a, json={"farm_id": farm_id}
            )
            self.assertEqual(sim_res.status_code, 200)
            sim_body = sim_res.json()
            self.assertEqual(sim_body["status"], "completed")
            self.assertGreater(sim_body["summary"]["estimated_yield_t_ha"], 1.0)
            self.assertGreater(len(sim_body["timeline"]), 90)
            sim_id = sim_body["id"]

            timeline_res = client.get(
                f"/api/v1/simulations/{sim_id}/timeline", headers=headers_a
            )
            self.assertEqual(timeline_res.status_code, 200)
            self.assertGreater(timeline_res.json()["count"], 90)

            # Run Scenario Lab comparison: Flood -> Alternate Wetting & Drying
            scen_res = client.post(
                "/api/v1/scenarios",
                headers=headers_a,
                json={
                    "farm_id": farm_id,
                    "name": "Switch Flood to Safe AWD",
                    "overrides": {
                        "irrigation_method": "alternate_wetting_drying",
                        "water_supply_mm": 610.0,
                    },
                },
            )
            self.assertEqual(scen_res.status_code, 201)
            self.assertIn("water_saved_mm", scen_res.json()["deltas"])

            # Untrained ML checks must honestly report 503 / trained=false
            metrics_untrained = client.get("/api/v1/yield/models/metrics")
            self.assertEqual(metrics_untrained.status_code, 200)
            self.assertFalse(metrics_untrained.json()["trained"])

            untrained_pred = client.post(
                "/api/v1/yield/predict",
                headers=headers_a,
                json={"farm_id": farm_id, "model": "random_forest"},
            )
            self.assertEqual(untrained_pred.status_code, 503)
            self.assertEqual(untrained_pred.json()["code"], "YIELD_MODEL_NOT_TRAINED")

            # Train yield pipeline using controlled test-only CSV inside temp dir & verify real inference
            csv_path = TEST_TMP_DIR / "yield_fixture.csv"
            with csv_path.open("w", newline="", encoding="utf-8") as fh:
                writer = csv.writer(fh)
                writer.writerow(
                    [
                        "crop_type",
                        "soil_type",
                        "irrigation_method",
                        "latitude",
                        "area_hectares",
                        "season_rain_mm",
                        "season_mean_temp_c",
                        "water_supply_mm",
                        "fertilizer_level",
                        "observed_yield_t_ha",
                    ]
                )
                crops = ["rice", "wheat", "maize"]
                soils = ["clay", "loamy", "sandy"]
                irrs = ["flood", "drip", "sprinkler"]
                ferts = ["low", "standard", "high"]
                for i in range(60):
                    c = crops[i % 3]
                    s = soils[(i + 1) % 3]
                    ir = irrs[(i + 2) % 3]
                    f = ferts[i % 3]
                    y_base = {"rice": 5.2, "wheat": 4.5, "maize": 6.4}[c]
                    y_val = y_base + (0.6 if f == "high" else (-0.5 if f == "low" else 0.0)) + (i % 5) * 0.1
                    writer.writerow([c, s, ir, 12.5 + (i % 20), 2.0, 500 + i * 3, 25.0, 600.0, f, round(y_val, 2)])

            train_yield_models(csv_path, output_dir=get_settings().YIELD_MODEL_DIR)

            metrics_trained = client.get("/api/v1/yield/models/metrics")
            self.assertTrue(metrics_trained.json()["trained"])
            self.assertIn("random_forest", metrics_trained.json()["models"])

            pred_res = client.post(
                "/api/v1/yield/predict",
                headers=headers_a,
                json={"farm_id": farm_id, "model": "random_forest"},
            )
            self.assertEqual(pred_res.status_code, 200)
            pred_data = pred_res.json()
            self.assertGreater(pred_data["predicted_yield_t_ha"], 1.0)
            self.assertGreater(pred_data["estimatedYieldKgPerHa"], 1000.0)
            self.assertEqual(pred_data["source"], "ml_backend")
            self.assertGreater(len(pred_data["shapFactors"]), 0)

            preview_pred = client.post(
                "/api/v1/yield/predict-preview",
                json={
                    "crop_type": "wheat",
                    "soil_type": "loamy",
                    "irrigation_method": "sprinkler",
                    "fertilizer_level": "balanced_npk",
                    "latitude": 30.9,
                    "longitude": 75.85,
                    "land_area_value": 3.0,
                    "land_area_unit": "acres",
                    "water_supply_mm": 420.0,
                    "model": "random_forest",
                },
            )
            self.assertEqual(preview_pred.status_code, 200)
            self.assertGreater(preview_pred.json()["estimatedYieldKgPerHa"], 1000.0)

            # Leaf disease validation & honest 503 when CNN weights are absent
            bad_upload = client.post(
                "/api/v1/disease/predict",
                headers=headers_a,
                data={"crop": "rice"},
                files={"image": ("not_image.txt", b"hello world", "text/plain")},
            )
            self.assertEqual(bad_upload.status_code, 415)

            import numpy as np

            rng = np.random.default_rng(7)
            leaf_arr = np.zeros((160, 160, 3), dtype=np.uint8)
            leaf_arr[:, :, 0] = rng.integers(35, 95, size=(160, 160), dtype=np.uint8)
            leaf_arr[:, :, 1] = rng.integers(110, 195, size=(160, 160), dtype=np.uint8)
            leaf_arr[:, :, 2] = rng.integers(25, 80, size=(160, 160), dtype=np.uint8)
            img_buf = io.BytesIO()
            Image.fromarray(leaf_arr, mode="RGB").save(img_buf, format="JPEG", quality=92)
            img_buf.seek(0)
            with patch.dict(
                os.environ,
                {
                    "DISEASE_AI_API_KEY": "",
                    "GEMINI_API_KEY": "",
                    "OPENAI_API_KEY": "",
                    "KINDWISE_API_KEY": "",
                },
                clear=False,
            ):
                get_settings.cache_clear()
                try:
                    valid_img_untrained = client.post(
                        "/api/v1/disease/predict",
                        headers=headers_a,
                        data={"crop": "rice", "farm_id": farm_id},
                        files={"image": ("leaf.jpg", img_buf.getvalue(), "image/jpeg")},
                    )
                    self.assertEqual(valid_img_untrained.status_code, 503)
                    self.assertIn(
                        valid_img_untrained.json()["code"],
                        {"DISEASE_ENGINE_UNAVAILABLE", "CNN_WEIGHTS_MISSING", "VISION_AI_NOT_CONFIGURED"},
                    )
                finally:
                    get_settings.cache_clear()

            # Generate & download PDF Report
            rep_res = client.post(
                "/api/v1/reports/generate",
                headers=headers_a,
                json={"farm_id": farm_id, "language": "en"},
            )
            self.assertEqual(rep_res.status_code, 201)
            rep_id = rep_res.json()["id"]
            dl_res = client.get(f"/api/v1/reports/{rep_id}/download", headers=headers_a)
            self.assertEqual(dl_res.status_code, 200)
            self.assertTrue(dl_res.content.startswith(b"%PDF-"))

            # Grounded AI Assistant
            chat_res = client.post(
                "/api/v1/assistant/chat",
                headers=headers_a,
                json={
                    "message": "How is irrigation efficiency looking for my rice field?",
                    "language": "en",
                    "farm_id": farm_id,
                },
            )
            self.assertEqual(chat_res.status_code, 200)
            self.assertIn("Cauvery Delta Paddy Block", chat_res.json()["reply"])
            self.assertGreaterEqual(len(chat_res.json()["sources"]), 2)

            hist_res = client.get(
                f"/api/v1/assistant/history?farm_id={farm_id}", headers=headers_a
            )
            self.assertEqual(hist_res.status_code, 200)
            self.assertEqual(len(hist_res.json()["messages"]), 2)

            # Translations parity check
            tr_list = client.get("/api/v1/translations")
            self.assertEqual(tr_list.status_code, 200)
            self.assertEqual(tr_list.json()["total_supported"], 33)
            tr_hi = client.get("/api/v1/translations/hi")
            self.assertEqual(tr_hi.status_code, 200)
            self.assertIn("entries", tr_hi.json())


if __name__ == "__main__":
    unittest.main(verbosity=2)
