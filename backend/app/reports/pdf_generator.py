"""AgroTwin PDF Digital Twin & Agronomy Dossier Generator (ReportLab + pure-PDF vector table renderer)."""

from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _escape_pdf_text(text: str) -> str:
    cleaned = "".join(ch if 32 <= ord(ch) < 127 else " " for ch in str(text))
    return cleaned.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _clip(text: Any, max_len: int = 58) -> str:
    s = str(text or "—").strip()
    return s if len(s) <= max_len else f"{s[: max_len - 3]}..."


def _build_report_tables(
    farm_data: dict[str, Any],
    simulation_summary: dict[str, Any] | None,
    yield_summary: dict[str, Any] | None,
    disease_summary: dict[str, Any] | None,
) -> list[tuple[str, list[tuple[str, str]]]]:
    """Collect clean tabular key-value sections for the PDF report."""
    tables: list[tuple[str, list[tuple[str, str]]]] = []

    loc_parts = [p for p in [farm_data.get("locality"), farm_data.get("district"), farm_data.get("country")] if p]
    loc_str = ", ".join(loc_parts) or str(farm_data.get("country") or "International")
    farm_rows: list[tuple[str, str]] = [
        ("Farm Name", str(farm_data.get("name", "—"))),
        ("Crop & Variety", f"{str(farm_data.get('crop_type', '')).title()} ({farm_data.get('crop_variety') or 'Standard'})"),
        ("Location", f"{loc_str} ({farm_data.get('latitude', 0.0):.4f}, {farm_data.get('longitude', 0.0):.4f})"),
        ("Land Area & Shape", f"{farm_data.get('area_hectares')} ha ({farm_data.get('land_area_value')} {farm_data.get('land_area_unit')}) | {str(farm_data.get('land_shape', '')).title()}"),
        ("Soil & Irrigation", f"{str(farm_data.get('soil_type', '')).title()} | {str(farm_data.get('irrigation_method', '')).replace('_', ' ')} ({farm_data.get('water_supply_mm', 0)} mm)"),
        ("Sowing Date & Nutrients", f"{farm_data.get('sowing_date')} | {str(farm_data.get('fertilizer_level', '')).replace('_', ' ')}"),
    ]
    tables.append(("1. Farm Profile & Field Configuration", farm_rows))

    if simulation_summary:
        ref_y = simulation_summary.get("reference_potential_yield_t_ha")
        loss_y = simulation_summary.get("yield_reduction_t_ha")
        loss_pct = simulation_summary.get("yield_loss_pct")
        gap_str = f"-{loss_y} t/ha ({loss_pct}%)" if loss_y is not None and loss_pct is not None else "—"
        outcome = (
            f"Crop Failure: {simulation_summary.get('failure_reason') or 'Stress Limit'}"
            if simulation_summary.get("crop_failed")
            else str(simulation_summary.get("crop_condition") or "Active Stand")
        )
        sim_rows: list[tuple[str, str]] = [
            ("Cycle & Harvest Date", f"{simulation_summary.get('cycle_days')} days | Harvest: {simulation_summary.get('estimated_harvest_date') or '—'}"),
            ("Estimated Yield", f"{simulation_summary.get('estimated_yield_t_ha')} t/ha ({simulation_summary.get('estimated_total_tonnes')} t total)"),
            ("Reference Yield & Gap", f"Ref: {ref_y if ref_y is not None else '—'} t/ha | Gap: {gap_str}"),
            ("Final Biomass & HI", f"{simulation_summary.get('final_biomass_t_ha')} t/ha | HI: {simulation_summary.get('harvest_index')}"),
            ("Rain / Irrig / Total ETc", f"{simulation_summary.get('total_rain_mm')} mm / {simulation_summary.get('total_effective_irrigation_mm')} mm / {simulation_summary.get('total_etc_mm')} mm"),
            ("Water Productivity", f"{simulation_summary.get('water_productivity_kg_m3')} kg/m3 | Recommended Irrig: {simulation_summary.get('recommended_irrigation_mm')} mm"),
            ("Stress Days (Water / Heat)", f"{simulation_summary.get('water_stress_days')}d water / {simulation_summary.get('heat_stress_days')}d heat / {simulation_summary.get('cold_stress_days', 0)}d cold"),
            ("Crop Outcome", outcome),
        ]
        tables.append(("2. Simulation Output & Harvest Summary", sim_rows))

    diag_rows: list[tuple[str, str]] = []
    if yield_summary:
        diag_rows.append(
            (
                f"ML Yield ({yield_summary.get('model_type', 'Model')})",
                f"{yield_summary.get('predicted_yield_t_ha')} t/ha [90% CI: {yield_summary.get('confidence_low_t_ha')} - {yield_summary.get('confidence_high_t_ha')}]",
            )
        )
    if disease_summary:
        diag_rows.append(
            (
                "Latest Leaf Disease Scan",
                f"{disease_summary.get('predicted_class')} (Confidence: {disease_summary.get('confidence_score')})",
            )
        )
    if diag_rows:
        tables.append(("3. ML Yield & Plant Health Diagnostics", diag_rows))

    return tables


def _write_pdf_stream(content_cmds: list[str], out_path: Path) -> None:
    """Write a single-page PDF 1.4 document with Helvetica and Helvetica-Bold fonts."""
    content_bytes = "\n".join(content_cmds).encode("latin-1", errors="replace")

    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(content_bytes)} >> stream\n".encode("ascii")
        + content_bytes
        + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        b"6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n",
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


def _generate_minimal_pdf(lines: list[str], out_path: Path) -> None:
    """Standards-compliant PDF 1.4 line renderer used as fallback when ReportLab is absent."""
    stream_cmds = ["BT", "/F2 13 Tf", "48 756 Td", "18 TL"]
    for idx, line in enumerate(lines[:36]):
        if idx == 1:
            stream_cmds.append("/F1 9.5 Tf")
        stream_cmds.append(f"({_escape_pdf_text(line)}) Tj T*")
    stream_cmds.append("ET")
    _write_pdf_stream(stream_cmds, out_path)


def _generate_tabular_pdf(
    tables: list[tuple[str, list[tuple[str, str]]]],
    generated_at: str,
    language: str,
    out_path: Path,
) -> None:
    """Pure-PDF 1.4 vector table renderer with green theme when ReportLab is absent."""
    # Page coordinates: Letter 612 x 792 pt, origin bottom-left
    margin_x = 42.0
    table_w = 612.0 - 2 * margin_x  # 528 pt
    col1_w = 185.0
    col2_w = table_w - col1_w
    row_h = 19.0
    hdr_h = 21.0

    cmds: list[str] = []

    # Top title banner
    cmds.append("0.106 0.263 0.196 rg")  # #1B4332 dark forest green
    cmds.append(f"{margin_x:.1f} 714.0 {table_w:.1f} 44.0 re f")
    cmds.append("BT /F2 15 Tf 0.996 0.980 0.878 rg 54 740 Td (AgroTwin - Farm Yield & Simulation Report) Tj ET")
    cmds.append(
        f"BT /F1 8.5 Tf 0.847 0.953 0.863 rg 54 724 Td (Generated: {_escape_pdf_text(generated_at)}  |  Language: {_escape_pdf_text(language.upper())}) Tj ET"
    )

    y = 696.0
    for section_title, rows in tables:
        if y < 120.0:
            break
        # Section heading bar
        cmds.append(f"BT /F2 10.5 Tf 0.106 0.263 0.196 rg {margin_x:.1f} {y:.1f} Td ({_escape_pdf_text(section_title)}) Tj ET")
        y -= 10.0

        # Table Header Row
        header_bottom = y - hdr_h
        cmds.append("0.176 0.416 0.310 rg")  # #2D6A4F
        cmds.append(f"{margin_x:.1f} {header_bottom:.1f} {table_w:.1f} {hdr_h:.1f} re f")
        cmds.append(f"BT /F2 9 Tf 1 1 1 rg {margin_x + 8:.1f} {header_bottom + 7:.1f} Td (Field / Parameter) Tj ET")
        cmds.append(f"BT /F2 9 Tf 1 1 1 rg {margin_x + col1_w + 8:.1f} {header_bottom + 7:.1f} Td (Modeled / Configured Value) Tj ET")
        y = header_bottom

        # Table Data Rows (alternating light green tints)
        for idx, (param, val) in enumerate(rows):
            if y - row_h < 56.0:
                break
            row_bottom = y - row_h
            if idx % 2 == 0:
                cmds.append("0.914 0.961 0.933 rg")  # #E9F5EE light green
            else:
                cmds.append("0.969 0.988 0.976 rg")  # #F7FCF9 soft mint white
            cmds.append(f"{margin_x:.1f} {row_bottom:.1f} {table_w:.1f} {row_h:.1f} re f")

            # Cell borders
            cmds.append("0.55 0.75 0.64 RG 0.5 w")
            cmds.append(f"{margin_x:.1f} {row_bottom:.1f} {table_w:.1f} {row_h:.1f} re S")
            cmds.append(f"{margin_x + col1_w:.1f} {row_bottom:.1f} m {margin_x + col1_w:.1f} {y:.1f} l S")

            # Cell text
            cmds.append(
                f"BT /F2 8.5 Tf 0.08 0.16 0.12 rg {margin_x + 8:.1f} {row_bottom + 6:.1f} Td ({_escape_pdf_text(_clip(param, 32))}) Tj ET"
            )
            cmds.append(
                f"BT /F1 8.5 Tf 0.10 0.22 0.16 rg {margin_x + col1_w + 8:.1f} {row_bottom + 6:.1f} Td ({_escape_pdf_text(_clip(val, 58))}) Tj ET"
            )
            y = row_bottom

        y -= 16.0

    # Footer disclaimer
    cmds.append("BT /F1 7.8 Tf 0.35 0.45 0.40 rg 42 36 Td (Note: Simulated values reflect field inputs + Open-Meteo meteorological data for decision support.) Tj ET")
    _write_pdf_stream(cmds, out_path)


def build_farm_report_pdf(
    out_path: Path,
    farm_data: dict[str, Any],
    simulation_summary: dict[str, Any] | None = None,
    yield_summary: dict[str, Any] | None = None,
    disease_summary: dict[str, Any] | None = None,
    language: str = "en",
) -> None:
    """Render an AgroTwin Farm Dossier PDF in clean green-styled tables via ReportLab or pure PDF."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    tables = _build_report_tables(farm_data, simulation_summary, yield_summary, disease_summary)

    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

        doc = SimpleDocTemplate(str(out_path), pagesize=A4, title=f"AgroTwin Report - {farm_data['name']}")
        styles = getSampleStyleSheet()
        story: list[Any] = [
            Paragraph(
                "<font color='#1B4332'><b>AgroTwin — Farm Yield &amp; Simulation Report</b></font>",
                styles["Title"],
            ),
            Paragraph(
                f"Generated: {generated_at} &nbsp;|&nbsp; Language: {language.upper()}",
                styles["Normal"],
            ),
            Spacer(1, 14),
        ]

        for section_title, rows in tables:
            story.append(
                Paragraph(f"<font color='#1B4332'><b>{section_title}</b></font>", styles["Heading3"])
            )
            story.append(Spacer(1, 4))
            tbl_rows = [["Field / Parameter", "Modeled / Configured Value"], *[[k, v] for k, v in rows]]
            tbl = Table(tbl_rows, colWidths=[175, 315])
            tbl.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1B4332")),
                        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                        ("FONTNAME", (0, 1), (0, -1), "Helvetica-Bold"),
                        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#E9F5EE"), colors.HexColor("#F7FCF9")]),
                        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#74C69D")),
                        ("PADDING", (0, 0), (-1, -1), 6),
                        ("FONTSIZE", (0, 0), (-1, -1), 9),
                    ]
                )
            )
            story.append(tbl)
            story.append(Spacer(1, 12))

        story.append(
            Paragraph(
                "<i>Note: Simulated values reflect field inputs and meteorological data for decision support.</i>",
                styles["Italic"],
            )
        )
        doc.build(story)
    except ImportError:
        _generate_tabular_pdf(tables, generated_at, language, out_path)
