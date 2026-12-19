import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.deps import require_admin
from app.db import get_db
from app.models import User, UserRole
from app.schemas import admin as s
from app.services import admin as svc
from app.services.exams import ExamError

router = APIRouter(prefix="/admin", tags=["admin: users"], dependencies=[Depends(require_admin)])


def _call(fn, *args):
    try:
        return fn(*args)
    except ExamError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get("/users", response_model=s.AdminUserList)
def users(
    q: str | None = Query(None, max_length=100, description="Search email, name or student ID"),
    role: UserRole | None = None,
    is_active: bool | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
) -> s.AdminUserList:
    return svc.list_users(db, q, role, is_active, limit, offset)


@router.get("/users/{user_id}", response_model=s.AdminUserDetail)
def user(user_id: uuid.UUID, db: Session = Depends(get_db)) -> s.AdminUserDetail:
    return _call(svc.user_detail, db, user_id)


@router.patch("/users/{user_id}", response_model=s.AdminUserDetail)
def update_user(
    user_id: uuid.UUID, body: s.AdminUserUpdate, db: Session = Depends(get_db), admin: User = Depends(require_admin)
) -> s.AdminUserDetail:
    return _call(svc.update_user, db, admin, user_id, body)


@router.get("/stats", response_model=s.SystemStats)
def stats(db: Session = Depends(get_db)) -> s.SystemStats:
    """Counts of users, exams, sittings, marking states and AI calls in the last 24 hours."""
    return svc.system_stats(db)
