import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.exams import MAX_QUESTIONS, QuestionOut
from app.schemas.topics import TopicPath

SittingStatus = Literal["in_progress", "submitted"]
SubmitReason = Literal["student", "time_expired"]


class _Answer(BaseModel):
    model_config = ConfigDict(extra="forbid")


class McqAnswer(_Answer):
    choice: int = Field(ge=0, le=3, description="0-based index of the chosen option")


class TextAnswer(_Answer):
    text: str = Field(max_length=10_000)


class CodeAnswer(_Answer):
    code: str = Field(max_length=20_000)


# The answer shape each question type accepts.
ANSWER_MODELS: dict[str, type[_Answer]] = {
    "mcq": McqAnswer,
    "theory": TextAnswer,
    "code_analysis": TextAnswer,
    "code_writing": CodeAnswer,
}


class ResponseSave(BaseModel):
    """One autosave. Omit `answer` or `flagged` to leave it unchanged; `answer: null` clears the answer.

    `seq` must grow with every save the app makes for a question. The answer and the flag are versioned separately: a
    field in a save whose `seq` is lower than or equal to that field's last saved one (for example a delayed retry of
    an older request) is ignored, while the other field can still be applied."""

    question_id: uuid.UUID
    answer: dict | None = None
    flagged: bool | None = None
    seq: int = Field(ge=1, le=2**53)


class ResponsesSave(BaseModel):
    responses: list[ResponseSave] = Field(min_length=1, max_length=MAX_QUESTIONS * 2)


class SubmitRequest(BaseModel):
    """Final answers not yet autosaved can be sent with the submission."""

    responses: list[ResponseSave] = Field(default_factory=list, max_length=MAX_QUESTIONS * 2)


class ResponseOut(BaseModel):
    question_id: uuid.UUID
    answer: dict | None
    flagged: bool
    seq: int
    saved_at: datetime


class SittingClock(BaseModel):
    status: SittingStatus
    server_time: datetime
    deadline_at: datetime
    remaining_seconds: int


class SaveResult(SittingClock):
    responses: list[ResponseOut]


class SittingOut(SittingClock):
    id: uuid.UUID
    exam_id: uuid.UUID
    started_at: datetime
    submitted_at: datetime | None
    submit_reason: SubmitReason | None
    duration_minutes: int
    total_marks: int
    question_count: int
    answered_count: int
    flagged_count: int
    topics: list[TopicPath]
    questions: list[QuestionOut]
    responses: list[ResponseOut]


class RunRequest(BaseModel):
    """Compile and run code for a code-writing question during the exam (does not save it)."""

    question_id: uuid.UUID
    code: str = Field(min_length=1, max_length=20_000)
    stdin: str = Field(default="", max_length=10_000)


class RunOut(BaseModel):
    status: Literal["ok", "compile_error", "runtime_error", "timeout", "output_limit", "unavailable"]
    compile_output: str
    stdout: str
    stderr: str
    exit_code: int | None
    truncated: bool
    duration_ms: int
    has_main: bool
