"""Farm Digital Twin PDF report generation and download endpoints."""

import uuid
from pathlib import Path
from typing import Any

import anyio
from fastapi import APIRouter, Depends, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.config.settings import get_settings
from app.core.exceptions import AgroTwinError
from app.database.session import get_db
from app.models.ml import DiseaseScan, Report, YieldPrediction
from app.models.simulation import CropSimulation
from app.models.user import User
from app.reports.pdf_generator import build_farm_report_pdf
from app.services.farm_service import get_owned_farm

router = APIRouter(prefix="/reports", tags=["Reports"])


class GenerateReportRequest(BaseModel):
    farm_id: uuid.UUID
    language: str = "en"


@router.post("/generate", status_code=status.HTTP_201_CREATED)
async def generate_report(
    payload: GenerateReportRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    farm = await get_owned_farm(db, payload.farm_id, current_user.id)
    sim = await db.scalar(
        select(CropSimulation)
        .where(CropSimulation.farm_id == farm.id, CropSimulation.status == "completed")
        .order_by(desc(CropSimulation.completed_at))
    )
    yld = await db.scalar(
        select(YieldPrediction)
        .where(YieldPrediction.farm_id == farm.id)
        .order_by(desc(YieldPrediction.created_at))
    )
    dis = await db.scalar(
        select(DiseaseScan)
        .where(DiseaseScan.farm_id == farm.id)
        .order_by(desc(DiseaseScan.created_at))
    )

    report_id = uuid.uuid4()
    pdf_path = get_settings().STORAGE_LOCAL_DIR / "reports" / f"agrotwin_report_{report_id}.pdf"
    farm_dict = {
        "name": farm.name,
        "crop_type": farm.crop_type,
        "crop_variety": farm.crop_variety,
        "country": farm.country,
        "district": farm.district,
        "locality": farm.locality,
        "latitude": farm.latitude,
        "longitude": farm.longitude,
        "area_hectares": farm.area_hectares,
        "land_area_value": farm.land_area_value,
        "land_area_unit": farm.land_area_unit,
        "land_shape": farm.land_shape,
        "soil_type": farm.soil_type,
        "irrigation_method": farm.irrigation_method,
        "water_supply_mm": farm.water_supply_mm,
        "sowing_date": farm.sowing_date.isoformat(),
        "fertilizer_level": farm.fertilizer_level,
    }
    yield_dict = (
        {
            "model_type": yld.model_type,
            "model_version": yld.model_version,
            "predicted_yield_t_ha": yld.predicted_yield_t_ha,
            "confidence_low_t_ha": yld.confidence_low_t_ha,
            "confidence_high_t_ha": yld.confidence_high_t_ha,
        }
        if yld
        else None
    )
    disease_dict = (
        {
            "predicted_class": dis.predicted_class,
            "confidence_score": dis.confidence_score,
        }
        if dis
        else None
    )

    await anyio.to_thread.run_sync(
        build_farm_report_pdf,
        pdf_path,
        farm_dict,
        sim.summary_json if sim else None,
        yield_dict,
        disease_dict,
        payload.language,
    )

    row = Report(
        id=report_id,
        farm_id=farm.id,
        user_id=current_user.id,
        simulation_id=sim.id if sim else None,
        yield_prediction_id=yld.id if yld else None,
        disease_scan_id=dis.id if dis else None,
        language=payload.language,
        title=f"{farm.name} ({farm.crop_type.title()}) Report",
        file_path=str(pdf_path),
        status="completed",
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)

    return {
        "id": str(row.id),
        "farm_id": str(row.farm_id),
        "title": row.title,
        "language": row.language,
        "download_url": f"/api/v1/reports/{row.id}/download",
        "created_at": row.created_at,
    }


@router.get("")
async def list_reports(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        await db.scalars(
            select(Report)
            .where(Report.user_id == current_user.id)
            .order_by(desc(Report.created_at))
            .limit(30)
        )
    ).all()
    return [
        {
            "id": str(r.id),
            "farm_id": str(r.farm_id),
            "title": r.title,
            "language": r.language,
            "status": r.status,
            "download_url": f"/api/v1/reports/{r.id}/download",
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.get("/{report_id}/download")
@router.get("/{report_id}/pdf")
async def download_report(
    report_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    row = await db.scalar(
        select(Report).where(Report.id == report_id, Report.user_id == current_user.id)
    )
    if not row or not Path(row.file_path).exists():
        raise AgroTwinError(detail="Report PDF not found.", status_code=404, code="NOT_FOUND")
    return FileResponse(
        row.file_path,
        media_type="application/pdf",
        filename=f"AgroTwin_{row.id}.pdf",
    )
