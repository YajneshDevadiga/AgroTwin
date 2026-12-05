"""User notification feed and acknowledgement endpoints."""

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.exceptions import AgroTwinError
from app.database.session import get_db
from app.models.user import Notification, User
from app.schemas.auth import NotificationDTO

router = APIRouter(prefix="/notifications", tags=["Notifications"])


@router.get("", response_model=list[NotificationDTO])
async def list_notifications(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[NotificationDTO]:
    rows = (
        await db.scalars(
            select(Notification)
            .where(Notification.user_id == current_user.id)
            .order_by(desc(Notification.created_at))
            .limit(50)
        )
    ).all()
    return [
        NotificationDTO(
            id=row.id,
            farm_id=row.farm_id,
            category=row.category,
            severity=row.severity,
            title=row.title,
            body=row.body,
            is_read=row.is_read,
            created_at=row.created_at,
        )
        for row in rows
    ]


@router.patch("/{notification_id}/read", response_model=NotificationDTO)
async def mark_notification_read(
    notification_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotificationDTO:
    row = await db.scalar(
        select(Notification).where(
            Notification.id == notification_id, Notification.user_id == current_user.id
        )
    )
    if not row:
        raise AgroTwinError(detail="Notification not found.", status_code=404, code="NOT_FOUND")
    row.is_read = True
    await db.commit()
    await db.refresh(row)
    return NotificationDTO(
        id=row.id,
        farm_id=row.farm_id,
        category=row.category,
        severity=row.severity,
        title=row.title,
        body=row.body,
        is_read=row.is_read,
        created_at=row.created_at,
    )
