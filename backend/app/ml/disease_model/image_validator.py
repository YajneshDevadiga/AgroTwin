"""Image validation, blur/sharpness diagnostics, exposure and plant texture inspection."""

import io
from typing import Any

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError
from app.ml.disease_model.schemas import ImageQualityReportDTO


def validate_and_inspect_image(
    raw_bytes: bytes,
    content_type: str | None,
    filename: str = "upload.jpg",
    image_index: int = 0,
    plant_part_hint: str = "leaf",
) -> tuple[Image.Image, ImageQualityReportDTO]:
    """Decode, validate, and assess optical quality of an uploaded agricultural photo."""
    settings = get_settings()
    if not raw_bytes or len(raw_bytes) > settings.MAX_LEAF_UPLOAD_BYTES:
        raise AgroTwinError(
            detail=f"File '{filename}' is empty or exceeds the 10 MB upload limit.",
            status_code=413,
            code="INVALID_IMAGE_SIZE",
        )
    if content_type:
        ctype_low = content_type.lower().split(";")[0].strip()
        if ctype_low and not ctype_low.startswith("image/") and ctype_low != "application/octet-stream":
            raise AgroTwinError(
                detail=f"File '{filename}' is not a supported photograph (use JPEG, JPG, PNG, or WEBP).",
                status_code=415,
                code="UNSUPPORTED_MEDIA_TYPE",
            )

    try:
        probe = Image.open(io.BytesIO(raw_bytes))
        probe.verify()
        img = Image.open(io.BytesIO(raw_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")
    except (UnidentifiedImageError, Exception):
        raise AgroTwinError(
            detail=f"Could not decode '{filename}'. Please upload a valid JPG, PNG, or WEBP photo.",
            status_code=422,
            code="CORRUPT_IMAGE",
        )

    if img.width < 64 or img.height < 64:
        raise AgroTwinError(
            detail=f"Image '{filename}' is too small ({img.width}x{img.height}px; minimum 64x64px).",
            status_code=422,
            code="IMAGE_TOO_SMALL",
        )

    # Analyze sharpness via discrete 2D Laplacian energy and luminance contrast
    gray = np.asarray(img.resize((256, 256), Image.Resampling.BILINEAR).convert("L"), dtype=np.float32)
    lap = (
        -4.0 * gray[1:-1, 1:-1]
        + gray[:-2, 1:-1]
        + gray[2:, 1:-1]
        + gray[1:-1, :-2]
        + gray[1:-1, 2:]
    )
    sharpness_score = round(float(np.var(lap)), 2)
    mean_brightness = round(float(np.mean(gray)), 2)
    pixel_std = float(np.std(gray))

    warnings: list[str] = []
    is_blurry = sharpness_score < 22.0
    is_blank = pixel_std < 8.0

    if is_blank:
        warnings.append("Image appears nearly uniform/blank without visible plant tissue texture.")
    elif is_blurry:
        warnings.append(
            f"Image appears blurry (sharpness {sharpness_score:.1f} < 22). Close-up lesion margins may be unclear."
        )
    if mean_brightness < 35.0:
        warnings.append("Image is very dark; shoot in diffuse natural daylight.")
    elif mean_brightness > 235.0:
        warnings.append("Image is severely overexposed; shade harsh direct glare.")

    report = ImageQualityReportDTO(
        image_index=image_index,
        filename=filename,
        plant_part_hint=plant_part_hint,
        width=img.width,
        height=img.height,
        sharpness_score=sharpness_score,
        mean_brightness=mean_brightness,
        is_blurry=is_blurry,
        is_low_detail_or_blank=is_blank,
        warnings=warnings,
    )
    return img, report
