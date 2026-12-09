# ruff: noqa: F811  (fixtures are imported from test_exams)
"""Java sandbox: isolation and limits (real Docker), runner service, remote client, run endpoint and marking."""

import json
import shutil
import subprocess
import time

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api.routes import sittings as sitting_routes
from app.config import Settings, get_settings
from app.sandbox import RunResult
from app.sandbox import server as runner
from app.sandbox.base import file_and_main_class, single_file_source
from app.sandbox.docker import DockerSandbox
from app.sandbox.remote import RemoteSandbox
from app.services import marking
from tests.test_exams import other, seeded, student  # noqa: F401
from tests.test_marking import LONG, _result, _taken, marker  # noqa: F401
from tests.test_sittings import _exam, _start

TOKEN = "t" * 40


def _docker_ready() -> bool:
    if not shutil.which("docker"):
        return False
    probe = ["docker", "image", "inspect", get_settings().sandbox_image]
    return subprocess.run(probe, capture_output=True, check=False).returncode == 0


needs_docker = pytest.mark.skipif(not _docker_ready(), reason="Docker or the sandbox image is not available")


class FakeSandbox:
    def __init__(self, **result):
        self.result = RunResult(**{"status": "ok", **result})
        self.calls: list[tuple[str, str]] = []

    def run(self, source: str, stdin: str = "") -> RunResult:
        self.calls.append((source, stdin))
        return self.result


# ---------- Names ----------


@pytest.mark.parametrize(
    "source, expected",
    [
        ("public class Shop { public static void main(String[] a) {} }", ("Shop.java", "Shop")),
        ("class Helper {}\nclass App { public static void main(String... a) {} }", ("Main.java", "App")),
        ("public final class Box {}", ("Box.java", None)),
        (
            '// class Fake\nclass Real { String s = "class Nope"; static public void main(String[] a) {} }',
            ("Main.java", "Real"),
        ),
        ("public record Point(int x) { public static void main(String[] a) {} }", ("Point.java", "Point")),
        (
            "public class App { static class Helper {}\n public static void main(String[] a) {} }",
            ("App.java", "App"),
        ),
        ('class App { String u = "http://x"; public static void main(String[] a) {} }', ("Main.java", "App")),
        (
            "package shop.core;\npublic class Cart { public static void main(String[] a) {} }",
            ("Cart.java", "shop.core.Cart"),
        ),
        (
            "public record R(@Tags({1, 2}) int x) { public static void main(String[] a) {} }",
            ("R.java", "R"),
        ),
        (
            "class Helper { public static class In {} }\npublic class App { public static void main(String[] a) {} }",
            ("App.java", "App"),
        ),
        ("public @Deprecated final class Old {}", ("Old.java", None)),
        ("public @interface Marker {}", ("Marker.java", None)),
    ],
)
def test_file_and_main_class(source, expected):
    assert file_and_main_class(source) == expected


@pytest.mark.parametrize(
    "source, expected",
    [
        ("public class A {}", "public class A {}"),
        (
            "public class A {}\npublic class B { public static void main(String[] a) {} }",
            "class A {}\npublic class B { public static void main(String[] a) {} }",
        ),
        ("public abstract class A {}\npublic class B extends A {}", "public abstract class A {}\nclass B extends A {}"),
        (
            "public class A { public static class In {} }\npublic interface I {}",
            "public class A { public static class In {} }\ninterface I {}",
        ),
        (
            '// public class X\npublic class A { String s = "public class Y"; }\npublic record R(int x) {}',
            '// public class X\npublic class A { String s = "public class Y"; }\nrecord R(int x) {}',
        ),
        (
            "public class H { public static class In {} }\npublic class App { public static void main(String[] a) {} }",
            "class H { public static class In {} }\npublic class App { public static void main(String[] a) {} }",
        ),
        (
            "public @interface Tag {}\npublic @Deprecated class A { public static void main(String[] a) {} }",
            "@interface Tag {}\npublic @Deprecated class A { public static void main(String[] a) {} }",
        ),
    ],
)
def test_single_file_source_keeps_one_public_top_level_type(source, expected):
    assert single_file_source(source) == expected


def test_unterminated_text_block_scans_in_linear_time():
    started = time.monotonic()
    assert file_and_main_class('class A { String s = """' + "\n" * 5000 + "}") == ("Main.java", None)
    assert time.monotonic() - started < 1


# ---------- Real Docker isolation ----------


@pytest.fixture
def docker_box(monkeypatch):
    monkeypatch.setattr(get_settings(), "sandbox_run_seconds", 2)
    monkeypatch.setattr(get_settings(), "sandbox_max_output_bytes", 4096)
    return DockerSandbox()


def _main(body: str, imports: str = "") -> str:
    return f"{imports}\npublic class Main {{ public static void main(String[] args) throws Exception {{ {body} }} }}"


@needs_docker
def test_runs_java_with_stdin(docker_box):
    result = docker_box.run(_main('System.out.println("hi " + new java.util.Scanner(System.in).nextLine());'), "Ann\n")
    assert (result.status, result.stdout, result.exit_code) == ("ok", "hi Ann\n", 0)


@needs_docker
def test_compile_and_runtime_errors(docker_box):
    broken = docker_box.run("class A { void f( }")
    assert broken.status == "compile_error" and "error" in broken.compile_output
    crash = docker_box.run(_main("int[] a = new int[1]; a[2] = 1;"))
    assert crash.status == "runtime_error" and "ArrayIndexOutOfBoundsException" in crash.stderr


@needs_docker
def test_programs_cannot_pose_as_a_docker_failure(docker_box):
    result = docker_box.run(_main('System.err.println("docker: Cannot connect to the Docker daemon"); System.exit(1);'))
    assert (result.status, result.exit_code) == ("runtime_error", 1)
    assert result.stderr == "docker: Cannot connect to the Docker daemon\n"


def test_docker_failures_are_reported_as_unavailable(monkeypatch):
    failed = subprocess.CompletedProcess([], 125, b"", b"docker: Error response from daemon: no such image\n")
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: failed)
    assert DockerSandbox().run(_main("")).status == "unavailable"

    def missing(*a, **k):
        raise FileNotFoundError("docker")

    monkeypatch.setattr(subprocess, "run", missing)
    assert DockerSandbox().run(_main("")).status == "unavailable"


@needs_docker
def test_infinite_loop_is_killed(docker_box):
    result = docker_box.run(_main("while (true) {}"))
    assert result.status == "timeout" and result.duration_ms < 15_000


@pytest.mark.parametrize(
    "body, imports, error",
    [
        ('new java.net.Socket("1.1.1.1", 80);', "", "Network is unreachable|Network unreachable|UnknownHost"),
        ('Files.writeString(Path.of("/etc/pwned"), "x");', "import java.nio.file.*;", "Read-only file system"),
        ('Files.readString(Path.of("/etc/shadow"));', "import java.nio.file.*;", "AccessDenied|Permission denied"),
        ("var l = new java.util.ArrayList<long[]>(); while (true) l.add(new long[1 << 20]);", "", "OutOfMemoryError"),
    ],
)
@needs_docker
def test_no_network_host_files_or_unbounded_memory(docker_box, body, imports, error):
    import re

    result = docker_box.run(_main(body, imports))
    assert result.status == "runtime_error" and re.search(error, result.stderr), result


@needs_docker
def test_runs_as_an_unprivileged_user_with_limited_processes(docker_box):
    who = docker_box.run(_main('System.out.print(System.getProperty("user.name"));'))
    assert who.stdout == "nobody"
    threads = docker_box.run(
        _main(
            "for (int i = 0; i < 500; i++) new Thread(() -> { try { Thread.sleep(60000); } "
            "catch (Exception e) {} }).start();"
        )
    )
    assert threads.status in ("runtime_error", "timeout") and "unable to create native thread" in threads.stderr


@needs_docker
def test_output_is_capped(docker_box):
    result = docker_box.run(_main('for (int i = 0; i < 100000; i++) System.out.println("xxxxxxxxxxxxxxxx");'))
    assert result.truncated and len(result.stdout) == 4096 and result.status in ("output_limit", "timeout")


@needs_docker
def test_runs_main_of_packaged_class_with_nested_helper(docker_box):
    source = (
        "package shop;\npublic class Cart { static class Item {}\n"
        '  public static void main(String[] a) { System.out.println("http://ok"); } }'
    )
    result = docker_box.run(source)
    assert result.status == "ok" and result.stdout == "http://ok\n"


@needs_docker
def test_runs_answers_with_several_public_classes(docker_box):
    source = (
        "public abstract class Shape { abstract double area(); }\n"
        "public class Square extends Shape { double area() { return 4; } }\n"
        "public class App { public static void main(String[] a) { System.out.println(new Square().area()); } }"
    )
    result = docker_box.run(source)
    assert (result.status, result.stdout) == ("ok", "4.0\n")


def test_code_without_main_only_compiles(docker_box):
    result = docker_box.run("public class Shape { double area() { return 0; } }")
    assert (result.status, result.has_main) == ("ok", False)


# ---------- Runner service and remote client ----------


@pytest.fixture
def runner_client(monkeypatch):
    fake = FakeSandbox(stdout="out")
    runner.app.dependency_overrides[runner._sandbox] = lambda: fake
    monkeypatch.setattr(get_settings(), "sandbox_token", __import__("pydantic").SecretStr(TOKEN))
    with TestClient(runner.app) as c:
        yield c, fake
    runner.app.dependency_overrides.clear()


def test_runner_requires_the_shared_token(runner_client, monkeypatch):
    c, fake = runner_client
    body = {"source": "class A {}"}
    assert c.post("/run", json=body).status_code == 401
    assert c.post("/run", json=body, headers={"Authorization": "Bearer wrong"}).status_code == 401
    res = c.post("/run", json=body, headers={"Authorization": f"Bearer {TOKEN}"})
    assert res.status_code == 200 and res.json()["stdout"] == "out" and fake.calls == [("class A {}", "")]
    assert (
        c.post("/run", json={"source": "x" * 20_001}, headers={"Authorization": f"Bearer {TOKEN}"}).status_code == 422
    )
    assert c.get("/health").json() == {"status": "ok"} and c.get("/docs").status_code == 404
    monkeypatch.setattr(get_settings(), "sandbox_token", None)
    assert c.post("/run", json=body, headers={"Authorization": "Bearer "}).status_code == 401


def test_remote_client(monkeypatch):
    monkeypatch.setattr(get_settings(), "sandbox_url", "http://runner:8100/")
    monkeypatch.setattr(get_settings(), "sandbox_token", __import__("pydantic").SecretStr(TOKEN))
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json=RunResult(status="ok", stdout="hi").to_dict())

    result = RemoteSandbox(httpx.Client(transport=httpx.MockTransport(handler))).run("class A {}", "in")
    assert result.stdout == "hi" and str(seen[0].url) == "http://runner:8100/run"
    assert seen[0].headers["Authorization"] == f"Bearer {TOKEN}" and json.loads(seen[0].content)["stdin"] == "in"
    for failing in (lambda r: httpx.Response(500), lambda r: (_ for _ in ()).throw(httpx.ConnectError("down"))):
        client = httpx.Client(transport=httpx.MockTransport(failing))
        assert RemoteSandbox(client).run("class A {}").status == "unavailable"


def test_sandbox_settings_are_validated():
    base = {"jwt_secret_key": "k" * 40}
    with pytest.raises(ValidationError, match="SANDBOX_URL"):
        Settings(**base, sandbox_mode="remote")
    prod = {**base, "environment": "production", "ai_provider": "gemini", "generation_execution": "worker"}
    with pytest.raises(ValidationError, match="SANDBOX_TOKEN"):
        Settings(**prod, sandbox_mode="remote", sandbox_url="http://runner", sandbox_token="short")
    Settings(**prod, sandbox_mode="remote", sandbox_url="http://runner", sandbox_token=TOKEN)


# ---------- Running code during an exam ----------


def _run(client, headers, exam_id, question_id, code="class A {}"):
    return client.post(
        f"/api/exams/{exam_id}/sitting/run", json={"question_id": question_id, "code": code}, headers=headers
    )


def test_students_run_code_writing_answers(client, seeded, student, other, monkeypatch):
    exam_id = _exam(client, student)
    qs = _start(client, student, exam_id)["questions"]
    code_q = qs[4]["id"]
    assert _run(client, student, exam_id, code_q).status_code == 503  # SANDBOX_MODE=disabled

    fake = FakeSandbox(stdout="42\n")
    monkeypatch.setattr(sitting_routes, "get_sandbox", lambda: fake)
    res = _run(client, student, exam_id, code_q, "class Main {}")
    assert res.status_code == 200 and res.json()["stdout"] == "42\n" and fake.calls == [("class Main {}", "")]
    assert _run(client, student, exam_id, qs[2]["id"]).status_code == 422  # theory question
    assert _run(client, other, exam_id, code_q).status_code == 404
    client.post(f"/api/exams/{exam_id}/sitting/submit", headers=student)
    assert _run(client, student, exam_id, code_q).status_code == 409
    assert len(fake.calls) == 1


def test_code_runs_are_rate_limited(client, seeded, student, monkeypatch):
    monkeypatch.setattr(sitting_routes, "get_sandbox", lambda: FakeSandbox())
    exam_id = _exam(client, student)
    code_q = _start(client, student, exam_id)["questions"][4]["id"]
    codes = [_run(client, student, exam_id, code_q).status_code for _ in range(11)]
    assert codes == [200] * 10 + [429]


# ---------- Execution evidence for marking ----------


def test_marking_uses_execution_results(client, seeded, student, marker, monkeypatch):
    sandbox = FakeSandbox(status="compile_error", compile_output="Main.java:1: error: ';' expected")
    monkeypatch.setattr(marking, "get_sandbox", lambda: sandbox)
    exam_id, qs = _taken(client, student, {3: {"text": "It prints 3."}, 4: {"code": "class Main { int x }"}})
    analysis, code_item = marker.requests[0].items
    assert code_item["execution"]["status"] == "compile_error"
    assert "';' expected" in code_item["execution"]["compile_output"]
    # The analysis program did not run successfully in this fake, so no actual output is claimed.
    assert "execution" not in analysis and "actual_output" not in analysis["reference"]
    assert ("class Main { int x }", "") in sandbox.calls
    code = next(q for q in _result(client, student, exam_id)["questions"] if q["id"] == qs[4]["id"])
    assert code["execution"]["status"] == "compile_error"


def test_marking_adds_the_real_program_output(client, seeded, student, marker, monkeypatch):
    monkeypatch.setattr(marking, "get_sandbox", lambda: FakeSandbox(stdout="3\n"))
    _taken(client, student, {3: {"text": "It prints 3."}})
    assert marker.requests[0].items[0]["reference"]["actual_output"] == "3\n"


def test_marking_stores_output_containing_nul(client, seeded, student, marker, monkeypatch):
    monkeypatch.setattr(marking, "get_sandbox", lambda: FakeSandbox(stdout="a\x00b"))
    exam_id, qs = _taken(client, student, {4: {"code": "class Main {}"}})
    result = _result(client, student, exam_id)
    assert result["marking_status"] == "marked"
    code = next(q for q in result["questions"] if q["id"] == qs[4]["id"])
    assert code["execution"]["stdout"] == "a\ufffdb"


def test_runs_wait_a_bounded_time_for_a_free_slot(monkeypatch):
    import threading

    from app.sandbox import docker as docker_mod

    monkeypatch.setattr(docker_mod, "QUEUE_SECONDS", 0.1)
    box = DockerSandbox()
    box._slots = threading.BoundedSemaphore(1)
    box._slots.acquire()
    assert box.run("class Main {}").status == "unavailable"


def test_marking_works_when_the_sandbox_is_down(client, seeded, student, marker, monkeypatch):
    monkeypatch.setattr(marking, "get_sandbox", lambda: FakeSandbox(status="unavailable"))
    exam_id, _ = _taken(client, student, {4: {"code": "class Main {}"}})
    assert "execution" not in marker.requests[0].items[0]
    assert _result(client, student, exam_id)["marking_status"] == "marked"
