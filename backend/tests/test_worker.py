# ruff: noqa: F811  (fixtures are imported from test_exams)
"""Dedicated generation workers (GENERATION_EXECUTION=worker): the database is the queue (SQLite and PostgreSQL)."""

import os
import signal
import subprocess
import sys
import threading
import time
import uuid
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, select

from app.config import Settings, get_settings
from app.db import SessionLocal
from app.models import ExamQuestion
from app.services.generation_worker import GenerationWorker
from tests.test_exams import ScriptedGenerator, seeded, student  # noqa: F401
from tests.test_reliability import _ledger, _new_exam, _simulate_crash

BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture
def worker_mode(monkeypatch):
    monkeypatch.setattr(get_settings(), "generation_execution", "worker")


def _status(client, student, exam_id: str) -> str:
    return client.get(f"/api/exams/{exam_id}", headers=student).json()["status"]


def _drain(worker: GenerationWorker) -> None:
    worker.poll()
    assert worker.wait_idle(20)


def test_api_only_queues_the_exam_in_worker_mode(client, seeded, student, worker_mode):
    exam_id = _new_exam(client, student)
    time.sleep(0.2)
    assert _status(client, student, exam_id) == "pending" and _ledger(exam_id) == ["pending"]
    gen = ScriptedGenerator()
    _drain(GenerationWorker(lambda: gen))
    assert _status(client, student, exam_id) == "ready" and _ledger(exam_id) == ["succeeded"]
    assert len(gen.requests) == 1


def test_retry_is_queued_for_the_worker(client, seeded, student, worker_mode):
    from app.ai.base import GenerationError

    exam_id = _new_exam(client, student)
    _drain(GenerationWorker(lambda: ScriptedGenerator(GenerationError("down", retryable=False))))
    assert _status(client, student, exam_id) == "failed"
    assert client.post(f"/api/exams/{exam_id}/retry", headers=student).status_code == 202
    assert _status(client, student, exam_id) == "pending"
    _drain(GenerationWorker(ScriptedGenerator))
    assert _status(client, student, exam_id) == "ready"
    assert sorted(_ledger(exam_id)) == ["failed", "succeeded"]


def test_worker_respects_its_capacity(client, seeded, student, worker_mode, monkeypatch):
    monkeypatch.setattr(get_settings(), "generation_workers", 1)
    release = threading.Event()

    class Slow(ScriptedGenerator):
        def generate(self, request):
            release.wait(10)
            return super().generate(request)

    exams = [_new_exam(client, student) for _ in range(3)]
    worker = GenerationWorker(Slow)
    assert len(worker.poll()) == 1 and worker.poll() == []
    release.set()
    for _ in range(3):
        _drain(worker)
    assert all(_status(client, student, e) == "ready" for e in exams)


def test_concurrent_workers_generate_each_exam_once(client, seeded, student, worker_mode):
    exams = [_new_exam(client, student) for _ in range(4)]
    gen = ScriptedGenerator()
    workers = [GenerationWorker(lambda: gen) for _ in range(3)]
    barrier = threading.Barrier(len(workers))

    def run(worker: GenerationWorker) -> None:
        barrier.wait()
        _drain(worker)

    threads = [threading.Thread(target=run, args=(w,)) for w in workers]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(gen.requests) == 4  # one mcq batch per exam, never twice
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(ExamQuestion)) == 8
    assert all(_ledger(e) == ["succeeded"] for e in exams)


def test_worker_resumes_exams_of_a_crashed_worker(client, seeded, student, worker_mode, monkeypatch):
    monkeypatch.setattr(get_settings(), "generation_recovery_enabled", True)
    exam_id = _new_exam(client, student)
    _simulate_crash(exam_id, "generating", timedelta(hours=1))
    worker = GenerationWorker(ScriptedGenerator)
    worker.poll()  # recovery resets the abandoned run to pending, then the same pass starts it
    assert worker.wait_idle(20)
    assert _status(client, student, exam_id) == "ready" and _ledger(exam_id) == ["succeeded"]


def test_a_healthy_generating_exam_is_not_taken_over(client, seeded, student, worker_mode):
    exam_id = _new_exam(client, student)
    _simulate_crash(exam_id, "generating", timedelta(seconds=5))
    gen = ScriptedGenerator()
    assert GenerationWorker(lambda: gen).poll() == []
    assert gen.requests == [] and _status(client, student, exam_id) == "generating"


def test_stop_finishes_running_generations_within_the_grace_period(client, seeded, student, worker_mode):
    exam_id = _new_exam(client, student)
    started = threading.Event()

    class Slow(ScriptedGenerator):
        def generate(self, request):
            started.set()
            time.sleep(0.5)
            return super().generate(request)

    worker = GenerationWorker(Slow)
    loop = threading.Thread(target=worker.run)
    loop.start()
    assert started.wait(10)
    worker.request_stop()
    loop.join(15)
    assert not loop.is_alive() and _status(client, student, exam_id) == "ready"


def test_production_requires_dedicated_workers():
    base = {"environment": "production", "ai_provider": "gemini", "jwt_secret_key": "x" * 40}
    with pytest.raises(ValueError, match="GENERATION_EXECUTION"):
        Settings(**base, generation_execution="api")
    assert Settings(**base, generation_execution="worker").generation_execution == "worker"


def test_worker_process_generates_and_stops_on_sigterm(client, seeded, student, worker_mode):
    """A real `python -m app.worker` process takes the exam from the shared database and exits cleanly on SIGTERM."""
    exam_id = _new_exam(client, student)
    env = {
        **os.environ,
        "GENERATION_EXECUTION": "worker",
        "WORKER_POLL_INTERVAL_SECONDS": "0.2",
        "DATABASE_URL": get_settings().database_url,
        "AI_PROVIDER": "fake",
        "GEMINI_API_KEY": "",
    }
    proc = subprocess.Popen([sys.executable, "-m", "app.worker"], cwd=BACKEND, env=env)
    try:
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline and _status(client, student, exam_id) != "ready":
            time.sleep(0.2)
        assert _status(client, student, exam_id) == "ready" and _ledger(exam_id) == ["succeeded"]
    finally:
        proc.send_signal(signal.SIGTERM)
        assert proc.wait(timeout=30) == 0
    assert uuid.UUID(exam_id)


def test_api_queues_without_an_ai_key_in_worker_mode(client, seeded, student, worker_mode, monkeypatch):
    from app.ai import get_exam_generator
    from app.ai.base import GenerationError
    from app.main import app

    monkeypatch.setattr(get_settings(), "ai_provider", "gemini")
    monkeypatch.setattr(get_settings(), "gemini_api_key", None)
    monkeypatch.delitem(app.dependency_overrides, get_exam_generator, raising=False)
    exam_id = _new_exam(client, student)
    assert _status(client, student, exam_id) == "pending"
    _drain(GenerationWorker(lambda: ScriptedGenerator(GenerationError("down", retryable=False))))
    assert client.post(f"/api/exams/{exam_id}/retry", headers=student).status_code == 202
