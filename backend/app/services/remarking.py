"""Administrator re-marking: change the marks of one question of a marked sitting, within its rubric, keeping an
audit trail and the sitting's score consistent."""

import logging
import uuid

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.models import Exam, ExamResponse, ExamSitting, MarkAdjustment, QuestionMark, User
from app.schemas import results as rs
from app.services import results
from app.services.exams import ExamError

logger = logging.getLogger(__name__)


def _missing(db: Session, exam_id: uuid.UUID) -> ExamError:
    if db.get(Exam, exam_id) is None:
        return ExamError("Exam not found", 404)
    return ExamError("This exam has not been started", 404)


def admin_result(db: Session, exam_id: uuid.UUID) -> rs.AdminResultOut:
    sitting = results.load_sitting(db, ExamSitting.exam_id == exam_id)
    if sitting is None:
        raise _missing(db, exam_id)
    if sitting.status != "submitted":
        raise ExamError("This exam has not been submitted yet", 409)
    student = db.get(User, sitting.user_id)
    admin_ids = {a.admin_id for a in sitting.adjustments if a.admin_id}
    names = dict(db.execute(select(User.id, User.full_name).where(User.id.in_(admin_ids))).all()) if admin_ids else {}
    return rs.AdminResultOut(
        **results.result_out(sitting).model_dump(),
        user_id=student.id,
        student_name=student.full_name,
        student_email=student.email,
        student_id=student.student_id,
        adjustments=[
            rs.MarkAdjustmentOut(
                question_id=a.question_id,
                admin_id=a.admin_id,
                admin_name=names.get(a.admin_id),
                previous_awarded=a.previous_awarded,
                new_awarded=a.new_awarded,
                previous_criteria=a.previous_criteria,
                new_criteria=a.new_criteria,
                reason=a.reason,
                created_at=a.created_at,
            )
            for a in reversed(sitting.adjustments)
        ],
    )


def _check(value: float, maximum: int, what: str) -> None:
    if not 0 <= value <= maximum or value * 2 != int(value * 2):
        raise ExamError(f"Marks for {what} must be between 0 and {maximum} in steps of 0.5", 422)


def adjust_mark(
    db: Session, admin: User, exam_id: uuid.UUID, question_id: uuid.UUID, body: rs.MarkAdjustmentIn
) -> rs.AdminResultOut:
    # Writing to the sitting first takes its lock (a row lock on PostgreSQL, the database write lock on SQLite), so
    # re-marks of the same exam run one at a time: each audit entry's "previous" marks and the recalculated score
    # include every earlier change.
    locked = db.execute(
        update(ExamSitting)
        .where(ExamSitting.exam_id == exam_id)
        .values(updated_at=utcnow())
        .execution_options(synchronize_session=False)
    ).rowcount
    if not locked:
        raise _missing(db, exam_id)
    sitting = db.scalars(
        select(ExamSitting).where(ExamSitting.exam_id == exam_id).execution_options(populate_existing=True)
    ).one()
    if sitting.status != "submitted" or sitting.marking_status != "marked":
        raise ExamError("Only a marked exam can be re-marked", 409)
    mark = db.scalars(
        select(QuestionMark).where(QuestionMark.sitting_id == sitting.id, QuestionMark.question_id == question_id)
    ).first()
    if mark is None:
        raise ExamError("Question not found in this exam", 404)
    answer = db.scalar(
        select(ExamResponse.answer).where(
            ExamResponse.sitting_id == sitting.id, ExamResponse.question_id == question_id
        )
    )
    if mark.method == "none" or (mark.method == "auto" and (answer or {}).get("choice") is None):
        raise ExamError("An unanswered question cannot be re-marked", 409)

    previous_awarded = mark.awarded
    previous_criteria = [c["awarded"] for c in mark.criteria] if mark.criteria else None
    if (body.expected_awarded is not None and body.expected_awarded != previous_awarded) or (
        body.expected_criteria is not None and body.expected_criteria != previous_criteria
    ):
        raise ExamError("These marks were changed by someone else. Reload to see the new marks.", 409)
    if mark.criteria:
        if body.criteria is None or body.awarded is not None:
            raise ExamError("Give a mark for each rubric criterion", 422)
        if len(body.criteria) != len(mark.criteria):
            raise ExamError(f"Give exactly {len(mark.criteria)} criterion marks", 422)
        for criterion, value in zip(mark.criteria, body.criteria, strict=True):
            _check(value, criterion["marks"], f"\"{criterion['criterion']}\"")
        new_criteria = list(body.criteria)
        new_awarded = sum(new_criteria)
    else:
        if body.awarded is None or body.criteria is not None:
            raise ExamError("Give the question's new mark", 422)
        _check(body.awarded, mark.max_marks, "this question")
        new_criteria, new_awarded = None, body.awarded
    if new_awarded == previous_awarded and new_criteria == previous_criteria:
        raise ExamError("The marks are unchanged", 422)

    if new_criteria is not None:
        mark.criteria = [{**c, "awarded": v} for c, v in zip(mark.criteria, new_criteria, strict=True)]
    mark.awarded = new_awarded
    db.add(
        MarkAdjustment(
            sitting_id=sitting.id,
            question_id=question_id,
            admin_id=admin.id,
            previous_awarded=previous_awarded,
            new_awarded=new_awarded,
            previous_criteria=previous_criteria,
            new_criteria=new_criteria,
            reason=body.reason,
        )
    )
    db.flush()
    sitting.score = db.scalar(select(func.sum(QuestionMark.awarded)).where(QuestionMark.sitting_id == sitting.id))
    db.commit()
    logger.info(
        "Admin %s re-marked question %s of sitting %s: %s -> %s",
        admin.id,
        question_id,
        sitting.id,
        previous_awarded,
        new_awarded,
    )
    return admin_result(db, exam_id)
