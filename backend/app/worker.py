"""Exam generation worker: `python -m app.worker`.

Run one or more of these next to the API with GENERATION_EXECUTION=worker. SIGTERM/SIGINT stop it gracefully."""

import logging
import signal

from app.config import get_settings
from app.core.observability import configure_logging
from app.services.generation_worker import GenerationWorker


def main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level, settings.log_format)
    if settings.generation_execution != "worker":
        logging.getLogger(__name__).warning("GENERATION_EXECUTION is not 'worker'; the API also generates exams")
    worker = GenerationWorker()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: worker.request_stop())
    worker.run()


if __name__ == "__main__":
    main()
