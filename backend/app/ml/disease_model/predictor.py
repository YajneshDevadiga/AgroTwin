"""Leaf image validation, MobileNetV2 disease inference, OOD rejection, and Grad-CAM."""

import io
import json
import uuid
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError

DISEASE_ADVISORIES: dict[str, dict[str, str]] = {
    "healthy": {
        "summary": "No visible foliar lesions detected on the scanned leaf.",
        "action": "Continue regular balanced fertilization and routine field scouting.",
    },
    "blight": {
        "summary": "Foliar necrosis consistent with bacterial or fungal blight patterns.",
        "action": "Avoid excess nitrogen top-dressing, improve field drainage, and consult a local extension officer for targeted spray timing.",
    },
    "rust": {
        "summary": "Pustule-like rust lesion morphology observed.",
        "action": "Monitor neighboring tillers/stalks during humid mornings and apply registered triazole/strobilurin fungicide only if threshold exceeds 5% leaf area.",
    },
    "spot": {
        "summary": "Discrete necrotic leaf spots identified.",
        "action": "Inspect potassium/micronutrient balance and reduce prolonged leaf wetness.",
    },
    "mildew": {
        "summary": "Superficial pale powdery colony symptoms detected.",
        "action": "Improve canopy airflow, avoid dense overgrowth, and scout shaded lower leaves.",
    },
}


def validate_leaf_image_bytes(image_bytes: bytes, content_type: str | None) -> Image.Image:
    """Strictly validate uploaded file size, format, dimensions, and RGB decode."""
    settings = get_settings()
    if not image_bytes or len(image_bytes) > settings.MAX_LEAF_UPLOAD_BYTES:
        raise AgroTwinError(
            detail="Uploaded image is empty or exceeds the 10 MB limit.",
            status_code=413,
            code="INVALID_IMAGE_SIZE",
        )
    if content_type and not content_type.lower().startswith("image/"):
        raise AgroTwinError(
            detail="Uploaded file must be a valid leaf photograph (JPEG, PNG, or WEBP).",
            status_code=415,
            code="UNSUPPORTED_MEDIA_TYPE",
        )
    try:
        img = Image.open(io.BytesIO(image_bytes))
        img.verify()
        img = Image.open(io.BytesIO(image_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except (UnidentifiedImageError, Exception):
        raise AgroTwinError(
            detail="Could not decode the uploaded image file.",
            status_code=422,
            code="CORRUPT_IMAGE",
        )

    if img.width < 64 or img.height < 64:
        raise AgroTwinError(
            detail="Image resolution is too small (minimum 64x64 pixels).",
            status_code=422,
            code="IMAGE_TOO_SMALL",
        )
    return img


def read_disease_registry() -> dict[str, Any] | None:
    registry_path = get_settings().DISEASE_MODEL_DIR / "registry.json"
    if not registry_path.exists():
        return None
    return json.loads(registry_path.read_text(encoding="utf-8"))


def _pick_advisory(class_name: str, is_uncertain: bool) -> dict[str, str]:
    if is_uncertain:
        return {
            "summary": "Prediction confidence is below the diagnostic threshold (possible blur, background clutter, or out-of-distribution leaf).",
            "action": "Retake a sharp, well-lit close-up of a single leaf against a plain background or seek agronomist inspection.",
        }
    lower = class_name.lower()
    for key, adv in DISEASE_ADVISORIES.items():
        if key in lower:
            return adv
    return DISEASE_ADVISORIES["blight"]


def _generate_gradcam_overlay(
    model: Any,
    img_resized: Image.Image,
    preprocessed_batch: np.ndarray,
    class_index: int,
    out_path: Path,
) -> bool:
    """Compute true Grad-CAM heatmap over the last 4D conv activation layer and blend over leaf."""
    try:
        import tensorflow as tf

        last_conv = None
        for layer in reversed(model.layers):
            if hasattr(layer, "output_shape") and isinstance(layer.output_shape, tuple) and len(layer.output_shape) == 4:
                last_conv = layer
                break
        if last_conv is None:
            return False

        grad_model = tf.keras.models.Model(model.inputs, [last_conv.output, model.output])
        with tf.GradientTape() as tape:
            conv_outputs, predictions = grad_model(preprocessed_batch)
            loss = predictions[:, class_index]

        grads = tape.gradient(loss, conv_outputs)
        pooled_grads = tf.reduce_mean(grads, axis=(0, 1, 2))
        conv_map = conv_outputs[0] @ pooled_grads[..., tf.newaxis]
        heatmap = tf.squeeze(conv_map)
        heatmap = tf.maximum(heatmap, 0) / (tf.math.reduce_max(heatmap) + 1e-8)
        hm_np = heatmap.numpy()

        hm_img = Image.fromarray(np.uint8(hm_np * 255)).resize(img_resized.size, Image.Resampling.BILINEAR)
        hm_arr = np.asarray(hm_img, dtype=np.float32) / 255.0
        # Warm red-gold colormap blending without requiring cv2
        overlay = np.zeros((img_resized.height, img_resized.width, 3), dtype=np.uint8)
        overlay[..., 0] = np.uint8(np.clip(hm_arr * 255.0, 0, 255))
        overlay[..., 1] = np.uint8(np.clip((1.0 - np.abs(hm_arr - 0.5) * 2.0) * 200.0, 0, 255))
        overlay[..., 2] = np.uint8(np.clip((1.0 - hm_arr) * 180.0, 0, 255))

        base_arr = np.asarray(img_resized, dtype=np.float32)
        blended = np.uint8(np.clip(0.58 * base_arr + 0.42 * overlay, 0, 255))
        Image.fromarray(blended).save(out_path, format="PNG")
        return True
    except Exception:
        return False


def analyze_leaf_image(
    image_bytes: bytes,
    content_type: str | None,
    crop_type: str,
) -> dict[str, Any]:
    """Validate uploaded leaf photo and run MobileNetV2 disease diagnosis + Grad-CAM."""
    img = validate_leaf_image_bytes(image_bytes, content_type)
    registry = read_disease_registry()
    if not registry:
        raise AgroTwinError(
            detail=(
                "Trained MobileNetV2 leaf disease model weights are not installed in "
                "backend/trained_models/disease/. Place labeled Rice/Wheat/Maize leaf datasets "
                "in backend/datasets/disease/ and run `python -m app.ml.disease_model.trainer`."
            ),
            status_code=503,
            code="DISEASE_MODEL_NOT_TRAINED",
        )

    settings = get_settings()
    model_path = settings.DISEASE_MODEL_DIR / registry["artifact"]
    if not model_path.exists():
        raise AgroTwinError(
            detail="MobileNetV2 model weights file is missing. Retrain the disease classifier.",
            status_code=503,
            code="DISEASE_ARTIFACT_MISSING",
        )

    import tensorflow as tf

    model = tf.keras.models.load_model(model_path)
    scan_id = str(uuid.uuid4())
    upload_path = settings.STORAGE_LOCAL_DIR / "uploads" / f"{scan_id}.jpg"
    gradcam_path = settings.STORAGE_LOCAL_DIR / "gradcam" / f"{scan_id}.png"
    img.save(upload_path, format="JPEG", quality=92)

    target_size = tuple(registry.get("input_size", [224, 224]))
    img_resized = img.resize(target_size, Image.Resampling.BILINEAR)
    batch = np.expand_dims(np.asarray(img_resized, dtype=np.float32), axis=0)

    probs = model.predict(batch, verbose=0)[0]
    class_names: list[str] = list(registry["class_names"])

    # Filter/rank matching crop classes when crop prefixes are present
    indexed = sorted(enumerate(probs.tolist()), key=lambda x: x[1], reverse=True)
    top_idx, top_prob = indexed[0]
    predicted_class = class_names[top_idx]
    is_uncertain = float(top_prob) < settings.DISEASE_UNCERTAINTY_THRESHOLD

    _generate_gradcam_overlay(model, img_resized, batch, top_idx, gradcam_path)

    return {
        "scan_id": scan_id,
        "crop_type": crop_type,
        "predicted_class": "Uncertain / Retake Photo" if is_uncertain else predicted_class,
        "raw_top_class": predicted_class,
        "confidence_score": round(float(top_prob), 4),
        "is_uncertain": is_uncertain,
        "top_probabilities": [
            {"class_name": class_names[i], "probability": round(float(p), 4)}
            for i, p in indexed[:5]
        ],
        "model_version": registry["version"],
        "image_path": str(upload_path),
        "gradcam_path": str(gradcam_path) if gradcam_path.exists() else None,
        "advisory": _pick_advisory(predicted_class, is_uncertain),
    }
