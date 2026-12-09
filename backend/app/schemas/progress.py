import uuid
from datetime import datetime

from pydantic import BaseModel

from app.schemas.exams import ExamDifficulty, QuestionOut
from app.schemas.results import Breakdown, CriterionResult, MarkingStatus
from app.schemas.topics import TopicPath


class ResultSummary(BaseModel):
    exam_id: uuid.UUID
    title: str
    topic_count: int
    topics_preview: list[TopicPath]
    exam_type: str
    difficulty: ExamDifficulty
    submitted_at: datetime
    submit_reason: str | None
    marking_status: MarkingStatus
    marked_at: datetime | None
    score: float | None
    total_marks: int
    percentage: float | None


class ResultList(BaseModel):
    total: int
    items: list[ResultSummary]


class Mistake(BaseModel):
    """A question of a marked exam that did not get full marks, with the answer key and feedback for review."""

    exam_id: uuid.UUID
    exam_title: str
    submitted_at: datetime
    question: QuestionOut
    student_answer: dict | None
    awarded: float
    max_marks: int
    feedback: str | None
    criteria: list[CriterionResult] | None
    correct_answer: dict
    explanation: str | None
    execution: dict | None


class MistakeList(BaseModel):
    total: int
    items: list[Mistake]


class TrendPoint(BaseModel):
    exam_id: uuid.UUID
    title: str
    marked_at: datetime
    percentage: float


class Analytics(BaseModel):
    """Performance across every marked exam of the student. Breakdowns are sorted weakest first."""

    exams_submitted: int
    exams_marked: int
    average_percentage: float | None
    best_percentage: float | None
    awarded: float
    max_marks: int
    trend: list[TrendPoint]
    by_category: list[Breakdown]
    by_chapter: list[Breakdown]
    by_topic: list[Breakdown]
    by_question_type: list[Breakdown]
    by_difficulty: list[Breakdown]
    weakest_topics: list[Breakdown]
