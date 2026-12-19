import logging

import httpx

from app.config import get_settings
from app.sandbox.base import RunResult

logger = logging.getLogger(__name__)


class RemoteSandbox:
    """Client for the runner service (app.sandbox.server)."""

    def __init__(self, client: httpx.Client | None = None) -> None:
        s = get_settings()
        self._url = s.sandbox_url.rstrip("/") + "/run"
        self._token = s.sandbox_token.get_secret_value() if s.sandbox_token else ""
        self._timeout = s.sandbox_compile_seconds + s.sandbox_run_seconds + 40
        self._client = client or httpx.Client()

    def run(self, source: str, stdin: str = "") -> RunResult:
        try:
            res = self._client.post(
                self._url,
                json={"source": source, "stdin": stdin},
                headers={"Authorization": f"Bearer {self._token}"},
                timeout=self._timeout,
            )
            res.raise_for_status()
            return RunResult(**res.json())
        except (httpx.HTTPError, ValueError, TypeError) as exc:
            logger.error("Sandbox runner unavailable: %s", type(exc).__name__)
            return RunResult(status="unavailable")
