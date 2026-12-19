"""Administrator user management and system statistics."""

import logging
import uuid
from datetime import timedelta

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.core.time import utcnow
from app.models import Exam, ExamGenerationAttempt, ExamSitting, RefreshToken, User, UserRole
from app.schemas import admin as s
from app.services.exams import ExamError
from app.services.results import _pct

logger = logging.getLogger(__name__)


def list_users(
    db: Session, q: str | None, role: UserRole | None, is_active: bool | None, limit: int, offset: int
) -> s.AdminUserList:
    where = []
    if q:
        pattern = "%" + q.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        where.append(
            or_(
                func.lower(User.email).like(pattern, escape="\\"),
                func.lower(User.full_name).like(pattern, escape="\\"),
                func.lower(User.student_id).like(pattern, escape="\\"),
            )
        )
    if role is not None:
        where.append(User.role == role)
    if is_active is not None:
        where.append(User.is_active == is_active)
    total = db.scalar(select(func.count()).select_from(User).where(*where))
    users = db.scalars(select(User).where(*where).order_by(User.created_at.desc(), User.id).limit(limit).offset(offset))
    return s.AdminUserList(total=total, items=[s.AdminUserOut.model_validate(u) for u in users])


def _get(db: Session, user_id: uuid.UUID) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise ExamError("User not found", 404)
    return user


def user_detail(db: Session, user_id: uuid.UUID) -> s.AdminUserDetail:
    user = _get(db, user_id)
    created = db.scalar(select(func.count()).select_from(Exam).where(Exam.user_id == user.id))
    submitted = db.scalar(
        select(func.count())
        .select_from(ExamSitting)
        .where(ExamSitting.user_id == user.id, ExamSitting.status == "submitted")
    )
    marked = db.execute(
        select(ExamSitting.score, Exam.total_marks)
        .join(Exam, Exam.id == ExamSitting.exam_id)
        .where(ExamSitting.user_id == user.id, ExamSitting.marking_status == "marked")
    ).all()
    percentages = [_pct(score or 0.0, total) for score, total in marked]
    return s.AdminUserDetail(
        **s.AdminUserOut.model_validate(user).model_dump(),
        exams_created=created,
        exams_submitted=submitted,
        exams_marked=len(marked),
        average_percentage=round(sum(percentages) / len(percentages), 1) if percentages else None,
    )


def update_user(db: Session, admin: User, user_id: uuid.UUID, body: s.AdminUserUpdate) -> s.AdminUserDetail:
    if user_id == admin.id and (body.role not in (None, admin.role) or body.is_active is False):
        raise ExamError("You cannot remove your own administrator access", 409)
    # Lock both rows in a fixed order, so two administrators demoting each other at once cannot both succeed and
    # leave no active administrator.
    for uid in sorted({admin.id, user_id}):
        db.execute(select(User.id).where(User.id == uid).with_for_update())
    db.refresh(admin)
    user = _get(db, user_id)
    db.refresh(user)
    if admin.role != UserRole.admin or not admin.is_active:
        raise ExamError("Administrator access required", 403)
    changes = body.model_dump(exclude_none=True)
    if body.role is not None:
        user.role = body.role
    if body.is_active is not None:
        user.is_active = body.is_active
        if not body.is_active:
            # Access tokens from before the block stay invalid after unblocking.
            user.token_version = User.token_version + 1
            # Deleted rather than revoked: a revoked token presented later counts as a replay, which after
            # unblocking would sign the user out of the sessions they started since.
            db.execute(delete(RefreshToken).where(RefreshToken.user_id == user.id))
    db.commit()
    logger.info("Admin %s updated user %s: %s", admin.id, user.id, {k: str(v) for k, v in changes.items()})
    return user_detail(db, user_id)


def _counts(db: Session, column, *where) -> dict[str, int]:
    rows = db.execute(select(column, func.count()).where(*where).group_by(column)).all()
    return {str(getattr(k, "value", k)): n for k, n in rows}


def system_stats(db: Session) -> s.SystemStats:
    settings = get_settings()
    users = _counts(db, User.role)
    users["total"] = sum(users.values())
    users["inactive"] = db.scalar(select(func.count()).select_from(User).where(User.is_active.is_(False)))
    return s.SystemStats(
        users=users,
        exams=_counts(db, Exam.status),
        sittings=_counts(db, ExamSitting.status),
        marking=_counts(db, ExamSitting.marking_status, ExamSitting.status == "submitted"),
        ai_calls_last_24h=_counts(
            db, ExamGenerationAttempt.outcome, ExamGenerationAttempt.created_at >= utcnow() - timedelta(days=1)
        ),
        sandbox_mode=settings.sandbox_mode,
        generation_execution=settings.generation_execution,
    )
