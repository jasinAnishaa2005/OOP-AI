"""Runner service: `uvicorn app.sandbox.server:app --port 8100` on a Docker host, with SANDBOX_MODE=docker and
SANDBOX_TOKEN set. API and worker hosts use it with SANDBOX_MODE=remote, SANDBOX_URL and the same SANDBOX_TOKEN.
Keep it on a private network: it only accepts requests carrying the shared token."""

import hmac

from fastapi import Depends, FastAPI, Header, HTTPException, status
from pydantic import BaseModel, Field

from app.config import get_settings
from app.core.observability import RequestContextMiddleware, configure_logging
from app.sandbox.base import MAX_SOURCE_CHARS, MAX_STDIN_CHARS


class RunRequest(BaseModel):
    source: str = Field(min_length=1, max_length=MAX_SOURCE_CHARS)
    stdin: str = Field(default="", max_length=MAX_STDIN_CHARS)


def _authorised(authorization: str = Header(default="")) -> None:
    token = get_settings().sandbox_token
    expected = f"Bearer {token.get_secret_value()}" if token and token.get_secret_value() else None
    if expected is None or not hmac.compare_digest(authorization.encode(), expected.encode()):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Unauthorised")


def _sandbox():
    from app.sandbox import local_sandbox

    return local_sandbox()


configure_logging(get_settings().log_level, get_settings().log_format)
app = FastAPI(title="OOP-AI Java runner", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(RequestContextMiddleware)


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/run", dependencies=[Depends(_authorised)])
def run(body: RunRequest, sandbox=Depends(_sandbox)) -> dict:
    return sandbox.run(body.source, body.stdin).to_dict()
