import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session

from app.config import get_settings
from app.core.deps import get_current_user
from app.core.rate_limit import limiter
from app.db import get_db
from app.models import User
from app.schemas.results import ResultOut
from app.services import results as svc
from app.services.exams import ExamError
from app.services.marking import retry_marking, schedule_marking

router = APIRouter(prefix="/exams/{exam_id}/result", tags=["results"], dependencies=[Depends(get_current_user)])


def _load(db: Session, user: User, exam_id: uuid.UUID):
    try:
        return svc.load_submitted(db, user, exam_id)
    except ExamError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get("", response_model=ResultOut)
def result(
    exam_id: uuid.UUID,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ResultOut:
    """Marks, feedback and answer keys once marking is done; otherwise the marking status (poll until `marked`)."""
    sitting = _load(db, user, exam_id)
    schedule_marking(background, sitting)
    return svc.result_out(sitting)


@router.post("/retry", response_model=ResultOut, status_code=202)
def retry(
    exam_id: uuid.UUID,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ResultOut:
    """Mark again after marking failed."""
    limiter.enforce(db, "exam:retry-marking", str(user.id), get_settings().exam_create_rate_limit)
    sitting = _load(db, user, exam_id)
    if not retry_marking(db, sitting):
        raise HTTPException(status_code=409, detail="Only a failed marking can be retried")
    sitting = _load(db, user, exam_id)
    schedule_marking(background, sitting)
    return svc.result_out(sitting)
