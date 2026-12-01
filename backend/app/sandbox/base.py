import re
from dataclasses import asdict, dataclass
from typing import Literal, Protocol

RunStatus = Literal["ok", "compile_error", "runtime_error", "timeout", "output_limit", "unavailable"]

MAX_SOURCE_CHARS = 20_000
MAX_STDIN_CHARS = 10_000

_COMMENTS = re.compile(r"//[^\n]*|/\*.*?\*/", re.S)
_STRINGS = re.compile(r'"""(?:.|\n)*?"""|"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'')
_PUBLIC_TYPE = re.compile(
    r"\bpublic\s+(?:(?:final|abstract|sealed|non-sealed|strictfp|static)\s+)*"
    r"(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)"
)
_TYPE = re.compile(r"\b(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)")
_MAIN = re.compile(r"\bstatic\s+(?:public\s+)?void\s+main\s*\(|\bpublic\s+static\s+void\s+main\s*\(")


@dataclass
class RunResult:
    status: RunStatus
    compile_output: str = ""
    stdout: str = ""
    stderr: str = ""
    exit_code: int | None = None
    truncated: bool = False
    duration_ms: int = 0
    has_main: bool = True

    def to_dict(self) -> dict:
        return asdict(self)


class JavaSandbox(Protocol):
    def run(self, source: str, stdin: str = "") -> RunResult: ...


def _strip(source: str) -> str:
    return _STRINGS.sub('""', _COMMENTS.sub(" ", source))


def file_and_main_class(source: str) -> tuple[str, str | None]:
    """The file name javac needs (the public top-level type, else Main) and the class with `main`, if any.

    Types are found with a light scan of the source (comments and strings removed), which is enough to pick names:
    the compiler still checks everything."""
    code = _strip(source)
    public = _PUBLIC_TYPE.search(code)
    file_name = f"{public.group(1) if public else 'Main'}.java"
    main_class = None
    match = _MAIN.search(code)
    if match:
        before = list(_TYPE.finditer(code, 0, match.start()))
        if before:
            main_class = before[-1].group(1)
    return file_name, main_class
