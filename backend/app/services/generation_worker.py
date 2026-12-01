"""Per-process safety net that resumes exam generations lost to a crash, restart or deploy.

With GENERATION_EXECUTION=api, new exams start immediately through FastAPI background tasks and this loop only
picks up exams the database shows as abandoned, so it adds no extra AI calls in normal operation. With
GENERATION_EXECUTION=worker, `GenerationWorker` below runs in separate processes and does all generation."""

import logging
import threading
import time
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

from app.ai import ExamGenerator, get_exam_generator
from app.config import get_settings
from app.core.rate_limit import limiter
from app.db import SessionLocal
from app.services.exam_generation import claim_next_pending, recover_stuck_exams, run_generation
from app.services.marking import claim_next_marking, recover_stuck_markings, run_marking
from app.services.sittings import expire_overdue_sittings

logger = logging.getLogger(__name__)


class GenerationRecovery:
    def __init__(self) -> None:
        settings = get_settings()
        self.interval = settings.generation_recovery_interval_seconds
        self._pool = ThreadPoolExecutor(max_workers=settings.generation_workers, thread_name_prefix="exam-recovery")
        self._stop = threading.Event()
        self._in_flight: set[uuid.UUID] = set()
        self._lock = threading.Lock()
        self._thread = threading.Thread(target=self._loop, name="exam-recovery-sweeper", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=5)
        self._pool.shutdown(wait=False, cancel_futures=True)

    def sweep(self) -> list[uuid.UUID]:
        submitted = []
        for exam_id in recover_stuck_exams():
            with self._lock:
                if exam_id in self._in_flight:
                    continue
                self._in_flight.add(exam_id)
            self._pool.submit(self._run, exam_id)
            submitted.append(exam_id)
        expire_overdue_sittings()
        for sitting_id in recover_stuck_markings():
            with self._lock:
                if sitting_id in self._in_flight:
                    continue
                self._in_flight.add(sitting_id)
            self._pool.submit(self._run, sitting_id, run_marking)
            submitted.append(sitting_id)
        limiter.purge_expired()
        return submitted

    def _run(self, exam_id: uuid.UUID, job: Callable = run_generation) -> None:
        try:
            job(exam_id, get_exam_generator())
        except Exception:
            logger.exception("Exam %s: recovery run could not start", exam_id)
        finally:
            with self._lock:
                self._in_flight.discard(exam_id)

    def _loop(self) -> None:
        while True:
            try:
                self.sweep()
            except Exception:
                logger.exception("Exam recovery sweep failed")
            if self._stop.wait(self.interval):
                return


class GenerationWorker:
    """Dedicated generation process (`python -m app.worker`), for GENERATION_EXECUTION=worker.

    The exams table is the queue: each poll claims the oldest pending exams, up to GENERATION_WORKERS running at
    once. Any number of workers can run on any number of hosts; a claim is atomic, so each exam is generated once.
    Exams of a worker that dies are picked up again by the recovery sweep once their heartbeat lease expires."""

    def __init__(self, generator_factory: Callable[[], ExamGenerator] = get_exam_generator) -> None:
        settings = get_settings()
        self.capacity = settings.generation_workers
        self.poll_interval = settings.worker_poll_interval_seconds
        self.recovery_interval = settings.generation_recovery_interval_seconds
        self.recovery_enabled = settings.generation_recovery_enabled
        self.shutdown_grace = settings.worker_shutdown_grace_seconds
        self._generator_factory = generator_factory
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._in_flight: dict[uuid.UUID, threading.Thread] = {}
        self._next_recovery = 0.0

    def request_stop(self) -> None:
        self._stop.set()

    @property
    def in_flight(self) -> set[uuid.UUID]:
        with self._lock:
            return set(self._in_flight)

    def poll(self) -> list[uuid.UUID]:
        """One scheduling pass: recover abandoned exams when due, then start pending ones up to capacity."""
        if time.monotonic() >= self._next_recovery:
            self._next_recovery = time.monotonic() + self.recovery_interval
            if self.recovery_enabled:
                recover_stuck_exams()
                recover_stuck_markings()
            # Auto-submitting overdue exams is not generation recovery: it always runs.
            expire_overdue_sittings()
            limiter.purge_expired()
        free = self.capacity - len(self.in_flight)
        if free <= 0 or self._stop.is_set():
            return []
        started = []
        for _ in range(free):
            generator = self._generator_factory()
            # Marking first: a student is waiting on a submitted exam's result.
            job = run_marking
            with SessionLocal() as db:
                claimed = claim_next_marking(db, generator)
                if claimed is None:
                    job, claimed = run_generation, claim_next_pending(db, generator)
            if claimed is None:
                break
            exam_id, run_id = claimed
            thread = threading.Thread(
                target=self._run, args=(exam_id, generator, run_id, job), name=f"job-{exam_id}", daemon=True
            )
            with self._lock:
                self._in_flight[exam_id] = thread
            thread.start()
            started.append(exam_id)
        return started

    def _run(
        self, exam_id: uuid.UUID, generator: ExamGenerator, run_id: uuid.UUID, job: Callable = run_generation
    ) -> None:
        try:
            job(exam_id, generator, run_id=run_id)
        except Exception:
            logger.exception("Exam %s: worker run could not start", exam_id)
        finally:
            with self._lock:
                self._in_flight.pop(exam_id, None)

    def wait_idle(self, timeout: float) -> bool:
        deadline = time.monotonic() + timeout
        while self.in_flight:
            if time.monotonic() >= deadline:
                return False
            time.sleep(0.05)
        return True

    def run(self) -> None:
        """Poll until asked to stop, then give running generations a grace period to finish.

        Generations still running after the grace period are abandoned; their exams stay `generating` and another
        worker resumes them after the lease expires, without charging the student twice."""
        logger.info("Generation worker started (capacity %d)", self.capacity)
        while not self._stop.is_set():
            try:
                self.poll()
            except Exception:
                logger.exception("Generation worker poll failed")
            self._stop.wait(self.poll_interval)
        if not self.wait_idle(self.shutdown_grace):
            logger.warning("Generation worker stopping with %d exams still running", len(self.in_flight))
        logger.info("Generation worker stopped")
