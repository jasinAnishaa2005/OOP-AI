"""Exam generation worker: `python -m app.worker`.

Run one or more of these next to the API with GENERATION_EXECUTION=worker. SIGTERM/SIGINT stop it gracefully."""

import logging
import signal
import threading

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
        # The handler runs on the main thread, which may be inside the stop event's lock while polling; setting the
        # event from another thread avoids deadlocking on that lock.
        signal.signal(sig, lambda *_: threading.Thread(target=worker.request_stop, daemon=True).start())
    worker.run()


if __name__ == "__main__":
    main()
