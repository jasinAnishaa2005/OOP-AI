import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db import get_db
from app.models import User
from app.schemas import progress as ps
from app.schemas.exams import QuestionType
from app.services import progress as svc

router = APIRouter(prefix="/me", tags=["progress"], dependencies=[Depends(get_current_user)])


@router.get("/results", response_model=ps.ResultList)
def results(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ps.ResultList:
    """Submitted exams, newest first, with their marking status and score."""
    return svc.list_results(db, user, limit, offset)


@router.get("/mistakes", response_model=ps.MistakeList)
def mistakes(
    topic_id: uuid.UUID | None = None,
    category_id: uuid.UUID | None = None,
    question_type: QuestionType | None = None,
    difficulty: str | None = Query(None, pattern="^(easy|medium|hard)$"),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ps.MistakeList:
    """Questions of marked exams that lost marks, newest first, with the answer key, explanation and feedback."""
    return svc.list_mistakes(db, user, limit, offset, topic_id, category_id, question_type, difficulty)


@router.get("/analytics", response_model=ps.Analytics)
def analytics(db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> ps.Analytics:
    """Averages, trend and breakdowns by category, chapter, topic, question type and difficulty."""
    return svc.analytics(db, user)
