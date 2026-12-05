"""Homepage contact inquiry submission endpoint."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.session import get_db
from app.models.ml import ContactInquiry
from app.schemas.auth import ContactInquiryRequest, OkResponse

router = APIRouter(prefix="/contact", tags=["Contact"])


@router.post("", response_model=OkResponse, status_code=status.HTTP_201_CREATED)
async def submit_contact_inquiry(
    payload: ContactInquiryRequest,
    db: AsyncSession = Depends(get_db),
) -> OkResponse:
    inquiry = ContactInquiry(
        name=payload.name.strip(),
        email=payload.email.strip().lower(),
        subject=payload.subject.strip(),
        message=payload.message.strip(),
        language=payload.language,
    )
    db.add(inquiry)
    await db.commit()
    return OkResponse(ok=True, message="Your message has been recorded by AgroTwin support.")
