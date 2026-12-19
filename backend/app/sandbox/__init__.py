from functools import lru_cache

from app.config import get_settings
from app.sandbox.base import JavaSandbox, RunResult

__all__ = ["JavaSandbox", "RunResult", "get_sandbox", "local_sandbox"]


@lru_cache
def local_sandbox() -> JavaSandbox:
    """The Docker sandbox of this host, shared by the process so its concurrency limit applies to all callers."""
    from app.sandbox.docker import DockerSandbox

    return DockerSandbox()


def get_sandbox() -> JavaSandbox | None:
    """The configured sandbox, or None when code execution is disabled."""
    mode = get_settings().sandbox_mode
    if mode == "docker":
        return local_sandbox()
    if mode == "remote":
        from app.sandbox.remote import RemoteSandbox

        return RemoteSandbox()
    return None
