"""AgroTwin Branded Plant Disease Assessment PDF Report Generator."""

from pathlib import Path
from typing import Any

from app.reports.pdf_generator import _generate_minimal_pdf


def build_disease_report_pdf(
    out_path: Path,
    scan_data: dict[str, Any],
    image_path: str | None = None,
    gradcam_path: str | None = None,
) -> None:
    """Create a branded PDF dossier for a plant disease scan with visual evidence and disclaimer."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    refs_str = ", ".join(
        r.get("name", "") for r in scan_data.get("scientific_references", [])
    ) or "IRRI / CIMMYT / FAO"

    lines = [
        "AgroTwin — AI Plant Disease & Crop Health Assessment Report",
        f"Analyzed At: {scan_data.get('analyzed_at', '')} | Engine: {scan_data.get('analysis_engine', '')}",
        f"Crop: {str(scan_data.get('crop_name', '')).upper()} | Plant Part: {scan_data.get('plant_part', 'leaf')}",
        f"Suspected Condition: {scan_data.get('suspected_disease', '')} ({scan_data.get('scientific_pathogen') or 'N/A'})",
        f"Category: {scan_data.get('disease_category', '')} | Uncertainty: {scan_data.get('qualitative_uncertainty', '')}",
        "--- Visible Symptoms ---",
        *[f" * {s}" for s in (scan_data.get("visible_symptoms") or [])[:5]],
        "--- Environmental Risk Factors ---",
        *[f" * {f}" for f in (scan_data.get("environmental_risk_factors") or [])[:4]],
        "--- Management & Prevention ---",
        *[f" * {m}" for m in (scan_data.get("immediate_management_guidance") or [])[:4]],
        *[f" * {p}" for p in (scan_data.get("long_term_prevention") or [])[:3]],
        f"References: {refs_str}",
        "DISCLAIMER: AI-assisted agricultural assessment — NOT a laboratory-confirmed diagnosis.",
    ]

    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.platypus import Image as RLImage, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

        doc = SimpleDocTemplate(str(out_path), pagesize=A4, title="AgroTwin Disease Assessment")
        styles = getSampleStyleSheet()
        story = [
            Paragraph(
                "<font color='#14251B'><b>AgroTwin — Plant Disease & Health Assessment</b></font>",
                styles["Title"],
            ),
            Paragraph(
                f"Engine: <b>{scan_data.get('analysis_engine')}</b> ({scan_data.get('model_version')}) | "
                f"Analyzed: {scan_data.get('analyzed_at')}",
                styles["Normal"],
            ),
            Spacer(1, 10),
        ]

        # Embed uploaded photo + optional Grad-CAM overlay cleanly
        img_cells = []
        if image_path and Path(image_path).exists():
            img_cells.append(RLImage(image_path, width=68 * mm, height=52 * mm, kind="proportional"))
        if gradcam_path and Path(gradcam_path).exists():
            img_cells.append(RLImage(gradcam_path, width=68 * mm, height=52 * mm, kind="proportional"))
        if img_cells:
            img_tbl = Table([img_cells])
            story.append(img_tbl)
            story.append(Spacer(1, 10))

        rows = [
            ["Assessment Field", "Observed / Modeled Value"],
            ["Crop & Plant Part", f"{str(scan_data.get('crop_name', '')).title()} ({scan_data.get('plant_part', 'leaf')})"],
            ["Suspected Condition", f"{scan_data.get('suspected_disease')} ({scan_data.get('scientific_pathogen') or 'N/A'})"],
            ["Category / Condition", f"{scan_data.get('disease_category')} / {scan_data.get('plant_condition')}"],
            ["Uncertainty Status", str(scan_data.get("qualitative_uncertainty"))],
            ["Severity Estimate", str(scan_data.get("severity_estimate", "Severity not available"))],
            ["Visible Symptoms", "; ".join(scan_data.get("visible_symptoms") or [])],
            ["Environmental Risk Factors", "; ".join(scan_data.get("environmental_risk_factors") or [])],
            ["Immediate Guidance", "; ".join(scan_data.get("immediate_management_guidance") or [])],
            ["Long-Term Prevention", "; ".join(scan_data.get("long_term_prevention") or [])],
            ["Scientific References", refs_str],
        ]
        tbl = Table(rows, colWidths=[145, 335])
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#14251B")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#FEFAE0")),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#9EB8AA")),
                    ("BACKGROUND", (0, 1), (-1, -1), colors.HexColor("#FBF9F3")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("PADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        story.append(tbl)
        story.append(Spacer(1, 12))
        story.append(
            Paragraph(
                "<i>Disclaimer: This report presents an AI-assisted visual assessment rather than a laboratory-confirmed diagnosis. "
                "Verify regulatory labels and consult local agricultural extension services before chemical treatment.</i>",
                styles["Italic"],
            )
        )
        doc.build(story)
    except ImportError:
        _generate_minimal_pdf(lines, out_path)
