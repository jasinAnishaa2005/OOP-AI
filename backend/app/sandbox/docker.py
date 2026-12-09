"""Runs untrusted Java in a throwaway Docker container with no network, a read-only root filesystem, a small
size-limited /tmp, no capabilities, no privilege escalation, an unprivileged user, and CPU, memory, process, file
size and wall-clock limits. The container is removed afterwards (and killed if it outlives its time limit)."""

import base64
import logging
import subprocess
import threading
import time
import uuid

from app.config import get_settings
from app.sandbox.base import RunResult, file_and_main_class, single_file_source

logger = logging.getLogger(__name__)

_COMPILE_FAILED, _COMPILE_TIMEOUT, _NO_MAIN = 101, 102, 103
_KILLED = 137
# How long a run waits for a free slot; the remote client gives up 20 s after the run's own wall-clock limit.
QUEUE_SECONDS = 15
# Written to stderr first inside the container, so output without it means Docker itself failed (the program cannot
# fake a Docker failure, because its own output only follows the marker).
_MARKER = b"@@oopai-sandbox@@\n"

# Inside the container: decode the source, compile it, then run it with stdin; outputs go to size-limited files and
# only the first SANDBOX_MAX_OUTPUT_BYTES + 1 bytes are copied out (one extra byte reveals truncation).
_SCRIPT = r"""
printf '@@oopai-sandbox@@\n' >&2
cd /tmp && mkdir out && printf %s "$SRC" | base64 -d > "$FILE"
timeout -s KILL "$COMPILE_SECONDS" javac -J-Xmx192m -J-XX:-UsePerfData -J-XX:+UseSerialGC -encoding UTF-8 \
  -nowarn -Xmaxerrs 20 -d out "$FILE" > c 2>&1 < /dev/null
code=$?
if [ $code -eq 137 ]; then exit 102; fi
if [ $code -ne 0 ]; then head -c "$LIMIT" c; exit 101; fi
if [ -z "$MAIN" ]; then exit 103; fi
timeout -s KILL "$RUN_SECONDS" java -Xmx128m -Xss4m -XX:-UsePerfData -XX:+UseSerialGC -XX:TieredStopAtLevel=1 \
  -Djava.security.manager=disallow -cp out "$MAIN" > o 2> e
code=$?
head -c "$LIMIT" o; head -c "$LIMIT" e >&2
exit $code
"""


class DockerSandbox:
    def __init__(self) -> None:
        settings = get_settings()
        self.settings = settings
        self._slots = threading.BoundedSemaphore(settings.sandbox_max_concurrent)

    def _command(self, name: str, source: str, file_name: str, main_class: str | None) -> list[str]:
        s = self.settings
        return [
            "docker", "run", "--rm", "-i", "--name", name,
            "--network", "none",
            "--read-only",
            "--tmpfs", "/tmp:rw,exec,nosuid,nodev,size=64m,mode=1777",
            "--memory", f"{s.sandbox_memory_mb}m", "--memory-swap", f"{s.sandbox_memory_mb}m",
            "--cpus", str(s.sandbox_cpus),
            "--pids-limit", str(s.sandbox_pids),
            "--ulimit", "nofile=256:256", "--ulimit", "fsize=16777216:16777216",
            "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges",
            "--user", "65534:65534",
            "--env", f"SRC={base64.b64encode(source.encode()).decode()}",
            "--env", f"FILE={file_name}",
            "--env", f"MAIN={main_class or ''}",
            "--env", f"COMPILE_SECONDS={s.sandbox_compile_seconds}",
            "--env", f"RUN_SECONDS={s.sandbox_run_seconds}",
            "--env", f"LIMIT={s.sandbox_max_output_bytes + 1}",
            s.sandbox_image, "sh", "-c", _SCRIPT,
        ]  # fmt: skip

    def run(self, source: str, stdin: str = "") -> RunResult:
        s = self.settings
        source = single_file_source(source)
        file_name, main_class = file_and_main_class(source)
        name = f"oopai-sandbox-{uuid.uuid4().hex}"
        # Container start-up and the JVMs need a few seconds on top of the compile and run limits.
        wall = s.sandbox_compile_seconds + s.sandbox_run_seconds + 20
        if not self._slots.acquire(timeout=QUEUE_SECONDS):
            logger.warning("Sandbox: all %s slots busy for %ss", s.sandbox_max_concurrent, QUEUE_SECONDS)
            return RunResult(status="unavailable")
        started = time.monotonic()
        try:
            try:
                proc = subprocess.run(
                    self._command(name, source, file_name, main_class),
                    input=stdin.encode(),
                    capture_output=True,
                    timeout=wall,
                    check=False,
                )
            except subprocess.TimeoutExpired:
                subprocess.run(["docker", "kill", name], capture_output=True, check=False, timeout=30)
                return RunResult(status="timeout", duration_ms=int((time.monotonic() - started) * 1000))
            except OSError:
                logger.exception("Sandbox: could not start docker")
                return RunResult(status="unavailable")
        finally:
            self._slots.release()
        duration = int((time.monotonic() - started) * 1000)
        return self._result(proc, duration, main_class is not None)

    def _result(self, proc: subprocess.CompletedProcess, duration: int, has_main: bool) -> RunResult:
        limit = self.settings.sandbox_max_output_bytes
        stdout, stderr = proc.stdout, proc.stderr
        if not stderr.startswith(_MARKER):
            logger.error("Sandbox: docker failed (exit %s): %s", proc.returncode, stderr[:500])
            return RunResult(status="unavailable", duration_ms=duration)
        stderr = stderr[len(_MARKER) :]
        truncated = len(stdout) > limit or len(stderr) > limit
        text = lambda b: b[:limit].decode("utf-8", errors="replace")  # noqa: E731
        code = proc.returncode
        if code == _COMPILE_FAILED:
            return RunResult(status="compile_error", compile_output=text(stdout), duration_ms=duration)
        if code == _COMPILE_TIMEOUT:
            return RunResult(status="timeout", compile_output="Compilation timed out.", duration_ms=duration)
        if code == _NO_MAIN:
            return RunResult(status="ok", exit_code=0, duration_ms=duration, has_main=False)
        if code == _KILLED:
            # Killed: by the run time limit, or by the memory or process limits.
            timed_out = duration >= self.settings.sandbox_run_seconds * 1000
            status = "timeout" if timed_out else "runtime_error"
            return RunResult(
                status=status,
                stdout=text(stdout),
                stderr=text(stderr),
                exit_code=code,
                truncated=truncated,
                duration_ms=duration,
            )
        status = "output_limit" if truncated else ("ok" if code == 0 else "runtime_error")
        return RunResult(
            status=status,
            stdout=text(stdout),
            stderr=text(stderr),
            exit_code=code,
            truncated=truncated,
            duration_ms=duration,
        )
