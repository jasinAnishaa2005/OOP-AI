import re
from dataclasses import asdict, dataclass
from typing import Literal, Protocol

RunStatus = Literal["ok", "compile_error", "runtime_error", "timeout", "output_limit", "unavailable"]

MAX_SOURCE_CHARS = 20_000
MAX_STDIN_CHARS = 10_000

# Strings and comments in one pass, so `//` inside a string (a URL) is not taken for a comment, and vice versa.
_STRINGS_AND_COMMENTS = re.compile(r'""".*?"""|"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'|//[^\n]*|/\*.*?\*/', re.S)
_PACKAGE = re.compile(r"^\s*package\s+([\w$.]+)\s*;")
_PUBLIC_TYPE = re.compile(
    r"\bpublic\s+(?:(?:final|abstract|sealed|non-sealed|strictfp|static)\s+|@[\w.]+(?:\s*\([^)]*\))?\s*)*"
    r"(?:class|interface|enum|record|@\s*interface)\s+([A-Za-z_$][\w$]*)"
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
    return _STRINGS_AND_COMMENTS.sub(lambda m: " " if m.group().startswith("/") else '""', source)


def _body_end(code: str, start: int) -> int:
    """Index of the brace closing the block that opens at the first `{` from `start` outside parentheses.

    Braces in parentheses (annotation arrays in record components or type annotations) belong to the header.
    End of code if unbalanced."""
    depth, opening = 0, -1
    for i in range(start, len(code)):
        if code[i] in "()":
            depth += 1 if code[i] == "(" else -1
        elif code[i] == "{" and depth <= 0:
            opening = i
            break
    if opening < 0:
        return len(code)
    depth = 0
    for i in range(opening, len(code)):
        if code[i] == "{":
            depth += 1
        elif code[i] == "}":
            depth -= 1
            if depth == 0:
                return i
    return len(code)


def _blank(source: str) -> str:
    """Comments and strings replaced by spaces of the same length, so positions still match the source."""
    return _STRINGS_AND_COMMENTS.sub(lambda m: "".join("\n" if ch == "\n" else " " for ch in m.group()), source)


def _top_level_public_types(code: str) -> list[re.Match[str]]:
    """Public type declarations outside any braces, so nested public types are skipped."""
    depth, last, top = 0, 0, []
    for m in _PUBLIC_TYPE.finditer(code):
        depth += code.count("{", last, m.start()) - code.count("}", last, m.start())
        last = m.start()
        if depth == 0:
            top.append(m)
    return top


def single_file_source(source: str) -> str:
    """The source with at most one public top-level type, which javac requires of a single file.

    Answers often declare several public classes, as they would in separate files. The one with `main` (else the
    first) stays public and the others become package-private, which changes nothing for a one-file program."""
    code = _blank(source)
    top = _top_level_public_types(code)
    if len(top) < 2:
        return source
    main = _MAIN.search(code)
    keep = next((m for m in top if main and m.start() < main.start() <= _body_end(code, m.end())), top[0])
    for m in reversed(top):
        if m is not keep:
            source = source[: m.start()] + source[m.start() + len("public ") :]
    return source


def file_and_main_class(source: str) -> tuple[str, str | None]:
    """The file name javac needs (the public top-level type, else Main) and the class with `main`, if any.

    Types are found with a light scan of the source (comments and strings removed), which is enough to pick names:
    the compiler still checks everything."""
    code = _strip(source)
    public = _top_level_public_types(code)
    file_name = f"{public[0].group(1) if public else 'Main'}.java"
    match = _MAIN.search(code)
    if not match:
        return file_name, None
    # The class whose body encloses `main` (nested types joined with `$`), qualified with the package.
    chain = [t.group(1) for t in _TYPE.finditer(code, 0, match.start()) if _body_end(code, t.end()) > match.start()]
    if not chain:
        return file_name, None
    package = _PACKAGE.match(code)
    return file_name, (f"{package.group(1)}." if package else "") + "$".join(chain)
