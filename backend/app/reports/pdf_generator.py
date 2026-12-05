"""AgroTwin PDF Digital Twin & Agronomy Dossier Generator (ReportLab + pure-PDF fallback)."""

from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _escape_pdf_text(text: str) -> str:
    cleaned = "".join(ch if 32 <= ord(ch) < 127 else " " for ch in text)
    return cleaned.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _generate_minimal_pdf(lines: list[str], out_path: Path) -> None:
    """Standards-compliant PDF 1.4 fallback when ReportLab is absent in local Python."""
    stream_cmds = ["BT", "/F1 14 Tf", "50 760 Td", "18 TL"]
    for idx, line in enumerate(lines[:36]):
        if idx == 1:
            stream_cmds.append("/F1 10 Tf")
        stream_cmds.append(f"({_escape_pdf_text(line)}) Tj T*")
    stream_cmds.append("ET")
    content_bytes = "\n".join(stream_cmds).encode("latin-1", errors="replace")

    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(content_bytes)} >> stream\n".encode("ascii")
        + content_bytes
        + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(
        f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    out_path.write_bytes(bytes(out))


def build_farm_report_pdf(
    out_path: Path,
    farm_data: dict[str, Any],
    simulation_summary: dict[str, Any] | None = None,
    yield_summary: dict[str, Any] | None = None,
    disease_summary: dict[str, Any] | None = None,
    language: str = "en",
) -> None:
    """Render an AgroTwin Farm Dossier PDF cleanly via ReportLab or pure PDF fallback."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    summary_lines = [
        "AgroTwin - Farm Digital Twin & Agricultural Intelligence Report",
        f"Generated: {generated_at} | Report Language: {language.upper()}",
        f"Farm: {farm_data['name']} | Crop: {farm_data['crop_type'].upper()} ({farm_data.get('crop_variety') or 'Standard'})",
        f"Location: {farm_data.get('locality') or ''}, {farm_data.get('district') or ''}, {farm_data['country']} ({farm_data['latitude']:.4f}, {farm_data['longitude']:.4f})",
        f"Area: {farm_data['area_hectares']} ha ({farm_data['land_area_value']} {farm_data['land_area_unit']}) | Shape: {farm_data['land_shape']}",
        f"Soil: {farm_data['soil_type']} | Irrigation: {farm_data['irrigation_method']} ({farm_data['water_supply_mm']} mm)",
        f"Sowing Date: {farm_data['sowing_date']} | Fertilizer: {farm_data['fertilizer_level']}",
    ]

    if simulation_summary:
        summary_lines.extend(
            [
                "--- Platform Extension: Crop Water-Balance Simulation ---",
                f"Engine: {simulation_summary.get('engine')} | Cycle: {simulation_summary.get('cycle_days')} days",
                f"Simulated Yield: {simulation_summary.get('estimated_yield_t_ha')} t/ha ({simulation_summary.get('estimated_total_tonnes')} t total)",
                f"Total ETc: {simulation_summary.get('total_etc_mm')} mm | Water Productivity: {simulation_summary.get('water_productivity_kg_m3')} kg/m3",
                f"Stress Days (Water / Heat): {simulation_summary.get('water_stress_days')} / {simulation_summary.get('heat_stress_days')}",
            ]
        )

    if yield_summary:
        summary_lines.extend(
            [
                "--- Academic Core Module #1: ML Yield Prediction ---",
                f"Model: {yield_summary.get('model_type')} ({yield_summary.get('model_version')})",
                f"Predicted Yield: {yield_summary.get('predicted_yield_t_ha')} t/ha [90% CI: {yield_summary.get('confidence_low_t_ha')} - {yield_summary.get('confidence_high_t_ha')}]",
            ]
        )

    if disease_summary:
        summary_lines.extend(
            [
                "--- Academic Core Module #2: Leaf Disease CNN ---",
                f"Detected Class: {disease_summary.get('predicted_class')} | Confidence: {disease_summary.get('confidence_score')}",
            ]
        )

    summary_lines.append("Disclaimer: AgroTwin reports present modeled outputs from validated inputs and real meteorological records.")

    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

        doc = SimpleDocTemplate(str(out_path), pagesize=A4, title=f"AgroTwin Report - {farm_data['name']}")
        styles = getSampleStyleSheet()
        story = [
            Paragraph(
                "<font color='#14251B'><b>AgroTwin — Agricultural Intelligence Report</b></font>",
                styles["Title"],
            ),
            Paragraph(f"Your Land. Your Digital Twin. Your Future. ({generated_at})", styles["Normal"]),
            Spacer(1, 14),
        ]

        rows = [["Field Parameter", "Configured Value"]]
        rows.extend(
            [
                ["Farm Name", str(farm_data["name"])],
                ["Crop & Variety", f"{farm_data['crop_type'].title()} ({farm_data.get('crop_variety') or 'Default'})"],
                ["Location", f"{farm_data['country']} ({farm_data['latitude']:.4f}, {farm_data['longitude']:.4f})"],
                ["Parcel Area", f"{farm_data['area_hectares']} ha ({farm_data['land_area_value']} {farm_data['land_area_unit']})"],
                ["Soil & Irrigation", f"{farm_data['soil_type'].title()} / {farm_data['irrigation_method']}"],
                ["Sowing Date", str(farm_data["sowing_date"])],
            ]
        )
        if simulation_summary:
            rows.append(
                [
                    "Simulation Yield / ETc",
                    f"{simulation_summary.get('estimated_yield_t_ha')} t/ha | {simulation_summary.get('total_etc_mm')} mm",
                ]
            )
        if yield_summary:
            rows.append(
                [
                    "ML Yield Prediction",
                    f"{yield_summary.get('predicted_yield_t_ha')} t/ha ({yield_summary.get('model_type')})",
                ]
            )
        if disease_summary:
            rows.append(
                [
                    "Latest Leaf Scan",
                    f"{disease_summary.get('predicted_class')} ({disease_summary.get('confidence_score')})",
                ]
            )

        tbl = Table(rows, colWidths=[170, 310])
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#14251B")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#FEFAE0")),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#A3B18A")),
                    ("BACKGROUND", (0, 1), (-1, -1), colors.HexColor("#FAF9F6")),
                    ("PADDING", (0, 0), (-1, -1), 7),
                ]
            )
        )
        story.append(tbl)
        story.append(Spacer(1, 16))
        story.append(
            Paragraph(
                "<i>Academic Core Deliverable (Yield ML & Leaf Disease CNN) and Digital Twin Simulation Extension.</i>",
                styles["Italic"],
            )
        )
        doc.build(story)
    except ImportError:
        _generate_minimal_pdf(summary_lines, out_path)
