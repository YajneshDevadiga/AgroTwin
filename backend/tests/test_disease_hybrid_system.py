"""Unit and integration tests for AgroTwin Hybrid AI Plant Disease Detection System."""

import io
import os
import unittest
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from tests.test_support import SHARED_APP, reset_test_database  # noqa: I202
from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError
from app.ml.disease_model.hybrid_engine import run_hybrid_disease_analysis
from app.ml.disease_model.image_validator import validate_and_inspect_image
from app.ml.disease_model.knowledge_base import (
    DISEASE_KNOWLEDGE_ENTRIES,
    AgronomicDiseaseKnowledgeRetriever,
)
from app.ml.disease_model.schemas import AlternativeConditionDTO, VisionAIAnalysisResult


def _make_textured_plant_jpeg(size: tuple[int, int] = (256, 256)) -> bytes:
    """Create a sharp synthetic green leaf-like JPEG texture for deterministic image validation tests."""
    rng = np.random.default_rng(42)
    arr = np.zeros((size[1], size[0], 3), dtype=np.uint8)
    arr[:, :, 0] = rng.integers(35, 95, size=(size[1], size[0]), dtype=np.uint8)
    arr[:, :, 1] = rng.integers(110, 195, size=(size[1], size[0]), dtype=np.uint8)
    arr[:, :, 2] = rng.integers(25, 80, size=(size[1], size[0]), dtype=np.uint8)
    # Add simulated lesion texture & veins for strong Laplacian edges
    arr[70:140, 80:160, 0] = 175
    arr[70:140, 80:160, 1] = 115
    img = Image.fromarray(arr, mode="RGB")
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    return buf.getvalue()


def _make_blank_jpeg(size: tuple[int, int] = (224, 224)) -> bytes:
    img = Image.new("RGB", size, color=(200, 200, 200))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)
    return buf.getvalue()


class DiseaseHybridSystemTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        reset_test_database()
        cls.app = SHARED_APP

    def test_image_validation_and_blank_rejection(self) -> None:
        # 1. Corrupt bytes
        with self.assertRaises(AgroTwinError) as ctx_corrupt:
            validate_and_inspect_image(b"not_an_image", "image/jpeg", "bad.jpg")
        self.assertEqual(ctx_corrupt.exception.status_code, 422)

        # 2. Invalid MIME type
        with self.assertRaises(AgroTwinError) as ctx_mime:
            validate_and_inspect_image(b"%PDF-1.4", "application/pdf", "doc.pdf")
        self.assertEqual(ctx_mime.exception.status_code, 415)

        # 3. Undersized image
        tiny_bytes = _make_textured_plant_jpeg((32, 32))
        with self.assertRaises(AgroTwinError) as ctx_tiny:
            validate_and_inspect_image(tiny_bytes, "image/jpeg", "tiny.jpg")
        self.assertEqual(ctx_tiny.exception.code, "IMAGE_TOO_SMALL")

        # 4. Blank low-detail image detected and rejected cleanly
        blank_bytes = _make_blank_jpeg()
        with self.assertRaises(AgroTwinError) as ctx_blank:
            run_hybrid_disease_analysis(
                [(blank_bytes, "image/jpeg", "blank.jpg", "leaf")],
                manual_crop="rice",
            )
        self.assertEqual(ctx_blank.exception.code, "NON_PLANT_OR_BLANK_IMAGE")

        # 5. Crisp textured image passes quality inspection cleanly
        leaf_bytes = _make_textured_plant_jpeg()
        _, q = validate_and_inspect_image(leaf_bytes, "image/jpeg", "leaf.jpg", plant_part_hint="leaf")
        self.assertFalse(q.is_low_detail_or_blank)
        self.assertFalse(q.is_blurry)
        self.assertGreater(q.sharpness_score, 22.0)

    def test_rag_knowledge_base_retrieval(self) -> None:
        retriever = AgronomicDiseaseKnowledgeRetriever()
        self.assertGreaterEqual(len(DISEASE_KNOWLEDGE_ENTRIES), 20)

        rice_hits = retriever.retrieve("rice", "diamond spindle lesions gray center brown margin")
        self.assertEqual(rice_hits[0]["id"], "rice_blast")
        self.assertTrue(any("irri.org" in r["url"] for r in rice_hits[0]["references"]))

        wheat_hits = retriever.retrieve("wheat", "yellow orange pustules linear stripes along leaf")
        self.assertEqual(wheat_hits[0]["id"], "wheat_stripe_rust")

        maize_hits = retriever.retrieve("maize", "cigar shaped gray green necrotic lesions")
        self.assertIn("northern", maize_hits[0]["name"].lower())

        nutrient_hits = retriever.retrieve("rice", "uniform yellowing pale older lower leaves nitrogen")
        self.assertEqual(nutrient_hits[0]["category"], "nutrient_deficiency")

    def test_truthful_503_when_no_engine_configured(self) -> None:
        leaf_bytes = _make_textured_plant_jpeg()
        with patch.dict(
            os.environ,
            {
                "DISEASE_AI_API_KEY": "",
                "GEMINI_API_KEY": "",
                "GOOGLE_API_KEY": "",
                "OPENAI_API_KEY": "",
                "KINDWISE_API_KEY": "",
            },
            clear=False,
        ):
            get_settings.cache_clear()
            try:
                with self.assertRaises(AgroTwinError) as ctx:
                    run_hybrid_disease_analysis(
                        [(leaf_bytes, "image/jpeg", "leaf.jpg", "leaf")],
                        manual_crop="rice",
                        analysis_mode="hybrid",
                    )
                self.assertEqual(ctx.exception.status_code, 503)
                self.assertEqual(ctx.exception.code, "DISEASE_ENGINE_UNAVAILABLE")
            finally:
                get_settings.cache_clear()

    def test_hybrid_scenarios_with_vision_ai_contract(self) -> None:
        leaf_bytes = _make_textured_plant_jpeg()

        scenarios = [
            (
                "healthy_rice",
                "auto",
                VisionAIAnalysisResult(
                    is_plant_visible=True,
                    recognized_crop="rice",
                    plant_part_detected="leaf",
                    plant_condition="healthy",
                    suspected_disease="Healthy Rice Foliage",
                    disease_category="healthy",
                    visible_symptoms=["Uniform deep chlorophyll green blade without lesions or pustules"],
                    visual_evidence_explanation="Blade surface shows intact green lamina with no necrotic spots.",
                    qualitative_uncertainty="likely_condition",
                ),
                True,
                False,
            ),
            (
                "wheat_mismatch",
                "rice",
                VisionAIAnalysisResult(
                    is_plant_visible=True,
                    recognized_crop="wheat",
                    plant_part_detected="leaf",
                    plant_condition="diseased",
                    suspected_disease="Wheat Stripe Rust",
                    scientific_pathogen="Puccinia striiformis",
                    disease_category="infectious_fungal",
                    visible_symptoms=["Yellow-orange uredinial pustules arranged in parallel stripes"],
                    visual_evidence_explanation="Linear yellow stripes match Puccinia striiformis sporulation.",
                    alternative_possible_conditions=[
                        AlternativeConditionDTO(
                            name="Wheat Leaf Rust",
                            scientific_name="Puccinia triticina",
                            category="infectious_fungal",
                            rationale="Can co-occur on upper canopy leaves.",
                        )
                    ],
                    qualitative_uncertainty="multiple_possible_conditions",
                ),
                False,
                True,
            ),
            (
                "nutrient_deficiency",
                "maize",
                VisionAIAnalysisResult(
                    is_plant_visible=True,
                    recognized_crop="maize",
                    plant_part_detected="full_plant",
                    plant_condition="nutrient_deficiency",
                    suspected_disease="Nitrogen Deficiency",
                    disease_category="nutrient_deficiency",
                    visible_symptoms=["V-shaped yellowing starting from lower leaf tips"],
                    visual_evidence_explanation="Chlorosis begins at leaf tip progressing along midrib.",
                    qualitative_uncertainty="likely_condition",
                ),
                False,
                False,
            ),
        ]

        with patch.dict(
            os.environ,
            {"DISEASE_AI_PROVIDER": "gemini", "DISEASE_AI_API_KEY": "test-configured-key"},
            clear=False,
        ):
            get_settings.cache_clear()
            try:
                for label, manual_crop, mock_vision, expect_healthy, expect_mismatch in scenarios:
                    with self.subTest(scenario=label):
                        with patch(
                            "app.ml.disease_model.hybrid_engine.analyze_with_online_vision",
                            return_value=(mock_vision, "Online Vision AI (Google Gemini)", "gemini-2.5-flash"),
                        ):
                            out = run_hybrid_disease_analysis(
                                [(leaf_bytes, "image/jpeg", f"{label}.jpg", "leaf")],
                                manual_crop=manual_crop,
                                analysis_mode="hybrid",
                                farm_context={
                                    "farm_name": "Plot Alpha",
                                    "crop_type": "rice",
                                    "country": "India",
                                    "humidity_pct": 86,
                                    "temperature_c": 26,
                                    "rain_7d_mm": 40,
                                    "irrigation_method": "flood",
                                    "soil_type": "clay_loam",
                                },
                            )
                        self.assertEqual(out["isHealthy"], expect_healthy)
                        self.assertEqual(out["crop_mismatch_requires_confirmation"], expect_mismatch)
                        # Must NEVER fabricate CNN percentage score during Vision-only analysis
                        self.assertIsNone(out["confidence_score"])
                        self.assertGreater(len(out["scientific_references"]), 0)
                        self.assertGreater(len(out["environmental_risk_factors"]), 0)

                # Unsupported crop strictly rejected
                tomato_mock = VisionAIAnalysisResult(
                    is_plant_visible=True,
                    recognized_crop="unsupported",
                    unsupported_crop_name="Tomato",
                    plant_condition="diseased",
                    suspected_disease="Tomato Early Blight",
                    disease_category="unsupported_or_non_plant",
                    qualitative_uncertainty="unsupported_crop",
                )
                with patch(
                    "app.ml.disease_model.hybrid_engine.analyze_with_online_vision",
                    return_value=(tomato_mock, "Online Vision AI (Google Gemini)", "gemini-2.5-flash"),
                ):
                    with self.assertRaises(AgroTwinError) as ctx_unsup:
                        run_hybrid_disease_analysis(
                            [(leaf_bytes, "image/jpeg", "tomato.jpg", "leaf")],
                            manual_crop="auto",
                        )
                    self.assertEqual(ctx_unsup.exception.code, "UNSUPPORTED_CROP_DETECTED")
                    self.assertEqual(ctx_unsup.exception.status_code, 422)

                # Non-plant image reported by Vision AI strictly rejected
                nonplant_mock = VisionAIAnalysisResult(
                    is_plant_visible=False,
                    recognized_crop="uncertain",
                    plant_condition="non_plant",
                    suspected_disease="No plant visible",
                    disease_category="unsupported_or_non_plant",
                    qualitative_uncertainty="insufficient_visual_evidence",
                )
                with patch(
                    "app.ml.disease_model.hybrid_engine.analyze_with_online_vision",
                    return_value=(nonplant_mock, "Online Vision AI (Google Gemini)", "gemini-2.5-flash"),
                ):
                    with self.assertRaises(AgroTwinError) as ctx_nonplant:
                        run_hybrid_disease_analysis(
                            [(leaf_bytes, "image/jpeg", "wall.jpg", "leaf")],
                            manual_crop="auto",
                        )
                    self.assertEqual(ctx_nonplant.exception.code, "NO_PLANT_VISIBLE")
            finally:
                get_settings.cache_clear()

    def test_end_to_end_disease_routes_history_qa_pdf_delete(self) -> None:
        leaf_bytes = _make_textured_plant_jpeg()
        blast_mock = VisionAIAnalysisResult(
            is_plant_visible=True,
            recognized_crop="rice",
            plant_part_detected="leaf",
            plant_condition="diseased",
            suspected_disease="Rice Blast",
            scientific_pathogen="Magnaporthe oryzae",
            disease_category="infectious_fungal",
            visible_symptoms=["Spindle-shaped whitish-gray lesions with reddish-brown borders"],
            visual_evidence_explanation="Typical blast lesions visible on mid-leaf blade.",
            possible_causes=["Airborne Magnaporthe oryzae conidia favored by high humidity"],
            qualitative_uncertainty="likely_condition",
        )

        with TestClient(self.app) as client:
            reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "Plant Doctor",
                    "country_code": "+91",
                    "mobile_number": "9333333333",
                    "password": "Password#2026",
                    "confirm_password": "Password#2026",
                },
            )
            self.assertEqual(reg.status_code, 201)
            headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

            cap_res = client.get("/api/v1/disease/capabilities")
            self.assertEqual(cap_res.status_code, 200)
            self.assertEqual(cap_res.json()["supported_crops"], ["rice", "wheat", "maize"])

            kb_res = client.get("/api/v1/disease/knowledge?q=blast&crop=rice")
            self.assertEqual(kb_res.status_code, 200)
            self.assertGreater(kb_res.json()["count"], 0)

            with patch.dict(
                os.environ,
                {"DISEASE_AI_PROVIDER": "gemini", "DISEASE_AI_API_KEY": "test-configured-key"},
                clear=False,
            ):
                get_settings.cache_clear()
                try:
                    with patch(
                        "app.ml.disease_model.hybrid_engine.analyze_with_online_vision",
                        return_value=(blast_mock, "Online Vision AI (Google Gemini)", "gemini-2.5-flash"),
                    ):
                        pred_res = client.post(
                            "/api/v1/disease/predict",
                            headers=headers,
                            data={
                                "crop": "auto",
                                "farm_id": "demo-farm-1",
                                "analysis_mode": "hybrid",
                                "plant_parts": ["leaf", "full_plant"],
                            },
                            files=[
                                ("images", ("leaf1.jpg", leaf_bytes, "image/jpeg")),
                                ("images", ("plant2.jpg", leaf_bytes, "image/jpeg")),
                            ],
                        )
                finally:
                    get_settings.cache_clear()

            # Verify validation error handler always returns clean string detail (never raw dict list)
            val_err_res = client.delete("/api/v1/disease/not-a-uuid", headers=headers)
            self.assertEqual(val_err_res.status_code, 422)
            self.assertIsInstance(val_err_res.json()["detail"], str)
            self.assertEqual(val_err_res.json()["code"], "VALIDATION_ERROR")

            # Verify PNG and WebP image formats also validate cleanly
            for fmt, mime, ext in [("PNG", "image/png", "png"), ("WEBP", "image/webp", "webp")]:
                b_io = io.BytesIO()
                Image.open(io.BytesIO(leaf_bytes)).save(b_io, format=fmt)
                _, q_fmt = validate_and_inspect_image(b_io.getvalue(), mime, f"leaf.{ext}", plant_part_hint="leaf")
                self.assertFalse(q_fmt.is_low_detail_or_blank)

            self.assertEqual(pred_res.status_code, 200, pred_res.text)
            payload = pred_res.json()
            scan_id = payload["scan_id"]
            self.assertEqual(payload["crop_name"], "rice")
            self.assertEqual(payload["suspected_disease"], "Rice Blast")
            self.assertEqual(len(payload["image_quality_reports"]), 2)

            # History check
            hist_res = client.get("/api/v1/disease/history", headers=headers)
            self.assertEqual(hist_res.status_code, 200)
            self.assertTrue(any(item["scan_id"] == scan_id for item in hist_res.json()))

            # Follow-up question grounded in scan + RAG KB
            qa_res = client.post(
                f"/api/v1/disease/{scan_id}/ask",
                headers=headers,
                json={"question": "Should I apply extra urea fertilizer today?", "language": "en"},
            )
            self.assertEqual(qa_res.status_code, 200, qa_res.text)
            self.assertIn("rice", qa_res.json()["reply"].lower())
            self.assertGreater(len(qa_res.json()["sources"]), 0)

            # PDF Report export
            pdf_res = client.get(f"/api/v1/disease/{scan_id}/report", headers=headers)
            self.assertEqual(pdf_res.status_code, 200)
            self.assertTrue(pdf_res.content.startswith(b"%PDF-"))

            # Delete scan
            del_res = client.delete(f"/api/v1/disease/{scan_id}", headers=headers)
            self.assertEqual(del_res.status_code, 200)
            self.assertTrue(del_res.json()["ok"])

            # Verify Assistant chat handles non-UUID demo farm_id without 422
            asst_res = client.post(
                "/api/v1/assistant/chat",
                headers=headers,
                json={"message": "What are rice blast symptoms?", "language": "en", "farm_id": "demo-farm-1"},
            )
            self.assertEqual(asst_res.status_code, 200, asst_res.text)

    def test_real_rice_wheat_maize_photographs_validation_and_workflow(self) -> None:
        from pathlib import Path

        photos_dir = Path(__file__).resolve().parents[2] / "frontend" / "public" / "assets" / "photographs"
        crop_files = [
            ("rice", photos_dir / "crop-rice.jpg", "Rice Brown Spot"),
            ("wheat", photos_dir / "crop-wheat.jpg", "Wheat Leaf Rust"),
            ("maize", photos_dir / "crop-maize.jpg", "Gray Leaf Spot"),
        ]
        with TestClient(self.app) as client:
            reg = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "Crop Tester",
                    "country_code": "+91",
                    "mobile_number": "9444444444",
                    "password": "Password#2026",
                    "confirm_password": "Password#2026",
                },
            )
            self.assertEqual(reg.status_code, 201)
            headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

            for crop_name, img_path, disease_label in crop_files:
                self.assertTrue(img_path.exists(), f"Missing real crop image: {img_path}")
                img_bytes = img_path.read_bytes()
                mock_res = VisionAIAnalysisResult(
                    is_plant_visible=True,
                    recognized_crop=crop_name,
                    plant_part_detected="leaf",
                    plant_condition="diseased",
                    suspected_disease=disease_label,
                    disease_category="infectious_fungal",
                    visible_symptoms=[f"Representative foliar lesion assessment on {crop_name}"],
                    visual_evidence_explanation=f"Uploaded real {crop_name} photograph passed quality inspection.",
                    possible_causes=[f"Pathogen pressure on {crop_name}"],
                    qualitative_uncertainty="likely_condition",
                )
                with patch.dict(
                    os.environ,
                    {"DISEASE_AI_PROVIDER": "gemini", "DISEASE_AI_API_KEY": "test-configured-key"},
                    clear=False,
                ):
                    get_settings.cache_clear()
                    try:
                        with patch(
                            "app.ml.disease_model.hybrid_engine.analyze_with_online_vision",
                            return_value=(mock_res, "Online Vision AI (Google Gemini)", "gemini-2.5-flash"),
                        ):
                            res = client.post(
                                "/api/v1/disease/predict",
                                headers=headers,
                                data={"crop": crop_name, "farm_id": "demo-farm-1", "analysis_mode": "hybrid"},
                                files=[("images", (img_path.name, img_bytes, "image/jpeg"))],
                            )
                    finally:
                        get_settings.cache_clear()

                self.assertEqual(res.status_code, 200, res.text)
                body = res.json()
                self.assertEqual(body["crop_name"], crop_name)
                self.assertEqual(body["suspected_disease"], disease_label)
                self.assertTrue(body["limitations"])


if __name__ == "__main__":
    unittest.main()
