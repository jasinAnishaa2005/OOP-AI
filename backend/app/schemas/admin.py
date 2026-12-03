import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.models import UserRole


class AdminUserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    student_id: str | None
    full_name: str
    role: UserRole
    is_active: bool
    created_at: datetime
    updated_at: datetime


class AdminUserList(BaseModel):
    total: int
    items: list[AdminUserOut]


class AdminUserDetail(AdminUserOut):
    exams_created: int
    exams_submitted: int
    exams_marked: int
    average_percentage: float | None


class AdminUserUpdate(BaseModel):
    """Change a user's role or block/unblock them. Blocking signs them out everywhere."""

    model_config = ConfigDict(extra="forbid")

    role: UserRole | None = None
    is_active: bool | None = None


class SystemStats(BaseModel):
    users: dict[str, int]
    exams: dict[str, int]
    sittings: dict[str, int]
    marking: dict[str, int]
    ai_calls_last_24h: dict[str, int]
    sandbox_mode: str
    generation_execution: str
