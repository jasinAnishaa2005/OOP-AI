import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session

from app.config import get_settings
from app.core.deps import get_current_user
from app.core.rate_limit import limiter
from app.db import get_db
from app.models import User
from app.sandbox import get_sandbox
from app.schemas import sittings as ss
from app.services import sittings as svc
from app.services.exams import ExamError
from app.services.marking import schedule_marking

router = APIRouter(prefix="/exams/{exam_id}/sitting", tags=["exam taking"], dependencies=[Depends(get_current_user)])


def _call(fn, *args):
    try:
        return fn(*args)
    except ExamError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


def _limit(db: Session, user: User) -> None:
    limiter.enforce(db, "exam:sitting", str(user.id), get_settings().exam_save_rate_limit)


@router.post("", response_model=ss.SittingOut)
def start(
    exam_id: uuid.UUID,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ss.SittingOut:
    """Start the exam timer (or return the sitting already started)."""
    _limit(db, user)
    sitting = _call(svc.start_sitting, db, user, exam_id)
    schedule_marking(background, sitting)
    return svc.sitting_out(sitting)


@router.get("", response_model=ss.SittingOut)
def current(
    exam_id: uuid.UUID,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ss.SittingOut:
    """Current questions, saved answers and server time; use it to resume after a reconnect."""
    sitting = _call(svc.get_sitting, db, user, exam_id)
    schedule_marking(background, sitting)
    return svc.sitting_out(sitting)


@router.put("/responses", response_model=ss.SaveResult)
def save(
    exam_id: uuid.UUID, body: ss.ResponsesSave, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> ss.SaveResult:
    """Autosave answers and review flags."""
    _limit(db, user)
    return _call(svc.save_responses, db, user, exam_id, body.responses)


@router.post("/submit", response_model=ss.SittingOut)
def submit(
    exam_id: uuid.UUID,
    background: BackgroundTasks,
    body: ss.SubmitRequest | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ss.SittingOut:
    """Submit the exam and start marking; poll GET /exams/{exam_id}/result. Repeating it returns the same submission."""
    _limit(db, user)
    sitting = _call(svc.submit, db, user, exam_id, body.responses if body else [])
    schedule_marking(background, sitting)
    return svc.sitting_out(sitting)


@router.post("/run", response_model=ss.RunOut)
def run_code(
    exam_id: uuid.UUID, body: ss.RunRequest, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> ss.RunOut:
    """Compile and run a code-writing answer in the isolated Java sandbox (stdin optional; nothing is saved)."""
    limiter.enforce(db, "exam:run", str(user.id), get_settings().sandbox_run_rate_limit)
    sandbox = get_sandbox()
    if sandbox is None:
        raise HTTPException(status_code=503, detail="Running code is not available")
    _call(svc.check_runnable, db, user, exam_id, body.question_id)
    db.close()  # don't hold a database connection while the code runs
    return ss.RunOut(**sandbox.run(body.code, body.stdin).to_dict())
