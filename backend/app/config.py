import re
from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_PERIODS = {"second": 1, "minute": 60, "hour": 3600, "day": 86400}
_LIMIT = re.compile(r"^\s*(\d+)\s*(?:/|per)\s*(\d+)?\s*(second|minute|hour|day)s?\s*$")


def parse_limit(limit: str) -> tuple[int, int]:
    """'10/minute' -> (10, 60); also accepts '5 per 2 hours'."""
    match = _LIMIT.match(limit.lower())
    if not match:
        raise ValueError(f"Invalid rate limit: {limit!r}")
    amount, multiplier = int(match[1]), int(match[2] or 1)
    if amount < 1 or multiplier < 1:
        raise ValueError(f"Rate limit {limit!r} needs at least 1 request per period and a period of at least 1")
    return amount, multiplier * _PERIODS[match[3]]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    app_name: str = "OOP-AI"
    api_prefix: str = "/api"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    # "json": one JSON object per line for log aggregation; "text" for reading in a terminal.
    log_format: Literal["json", "text"] = "json"
    # Interactive API docs at {API_PREFIX}/docs. Off in production unless explicitly enabled.
    api_docs_enabled: bool | None = None

    database_url: str = "postgresql+psycopg://oopai:oopai@localhost:5432/oopai"

    jwt_secret_key: str = Field(default="", min_length=0)
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 15
    refresh_token_days: int = 1
    remember_me_refresh_token_days: int = 30
    password_reset_minutes: int = 30

    cors_origins: list[str] = ["http://localhost:8081", "http://localhost:19006"]

    rate_limit_enabled: bool = True
    # Limits are stored in the database, so all workers share them. Logins count only failed attempts, per account
    # (email and student ID resolve to the same account): strictly per account and client IP, so an attacker
    # elsewhere cannot lock a student out, plus a looser cap per account across all IPs against distributed guessing.
    auth_rate_limit: str = "10/minute"
    auth_account_rate_limit: str = "100/hour"
    # A device that signed in correctly gets a signed device token; with it, its sign-ins use their own budgets, so
    # failed guesses from elsewhere cannot lock the student out on that device. A password change revokes it.
    login_device_days: int = 90
    # Per client IP; generous because a whole campus can share one address behind NAT.
    auth_ip_rate_limit: str = "100/minute"

    password_reset_url: str = "oopai://reset-password"
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_from: str | None = None
    smtp_use_tls: bool = True

    # AI exam generation. Keys stay on the server; the mobile app never sees them.
    ai_provider: Literal["fake", "gemini"] = "fake"
    gemini_api_key: SecretStr | None = None
    gemini_model: str = "gemini-3.5-flash"
    # Comma-separated models tried in order when the primary one is overloaded, rate-limited or unavailable.
    gemini_fallback_models: str = "gemini-3.5-flash-lite"
    ai_timeout_seconds: int = Field(default=300, ge=1)
    ai_max_attempts: int = Field(default=3, ge=1, le=5)
    ai_retry_backoff_seconds: float = 10.0
    exam_create_rate_limit: str = "10/minute"  # per student, shared by all workers
    exam_daily_limit: int = 30

    # Taking exams. Saves arriving up to this many seconds after the deadline still count (requests already in
    # flight when time ran out); after that the sitting is submitted automatically.
    exam_submit_grace_seconds: int = Field(default=10, ge=0, le=120)
    exam_save_rate_limit: str = "120/minute"  # per student: autosaves, starts and submissions

    # Java code execution. "docker": run each program in a locked-down throwaway container on this host (needs the
    # Docker CLI and daemon). "remote": send it to the separate runner service (`uvicorn app.sandbox.server:app`,
    # run with SANDBOX_MODE=docker on a Docker host), so API and worker hosts need no Docker access. "disabled":
    # code is not executed and code answers are marked from reading them only.
    sandbox_mode: Literal["disabled", "docker", "remote"] = "disabled"
    sandbox_image: str = "eclipse-temurin:21-jdk-alpine"
    sandbox_compile_seconds: int = Field(default=20, ge=1, le=120)
    sandbox_run_seconds: int = Field(default=5, ge=1, le=60)
    sandbox_memory_mb: int = Field(default=384, ge=128, le=4096)
    sandbox_cpus: float = Field(default=1.0, gt=0, le=8)
    sandbox_pids: int = Field(default=64, ge=16, le=1024)
    sandbox_max_output_bytes: int = Field(default=65536, ge=1024, le=1048576)
    sandbox_max_concurrent: int = Field(default=2, ge=1, le=64)  # per process
    sandbox_url: str | None = None  # remote mode, e.g. http://sandbox:8100
    sandbox_token: SecretStr | None = None  # shared secret between the API/worker and the runner service
    sandbox_run_rate_limit: str = "10/minute"  # per student: "run my code" during an exam

    # Where exams are generated. "api": inside the API process (development and tests). "worker": the API only
    # stores the exam as pending; separate `python -m app.worker` processes take pending exams from the database,
    # so a crash, restart or deploy of the API never loses or blocks a generation. Production requires "worker".
    generation_execution: Literal["api", "worker"] = "api"
    worker_poll_interval_seconds: float = Field(default=2.0, gt=0)
    worker_shutdown_grace_seconds: float = Field(default=30.0, ge=0)

    # Recovery of exams left pending/generating by a crashed or restarted process. In "api" mode every API process
    # runs it; in "worker" mode the workers do.
    generation_recovery_enabled: bool = True
    generation_recovery_interval_seconds: float = 60.0
    generation_pending_grace_seconds: int = 120
    generation_lease_seconds: int = 900
    generation_max_runs: int = Field(default=3, ge=1)
    generation_workers: int = Field(default=2, ge=1)

    @field_validator("jwt_secret_key")
    @classmethod
    def _require_strong_secret(cls, value: str) -> str:
        if len(value) < 32:
            raise ValueError("JWT_SECRET_KEY must be set to at least 32 characters")
        return value

    @field_validator(
        "auth_rate_limit",
        "auth_account_rate_limit",
        "auth_ip_rate_limit",
        "exam_create_rate_limit",
        "exam_save_rate_limit",
        "sandbox_run_rate_limit",
    )
    @classmethod
    def _valid_rate_limit(cls, value: str) -> str:
        parse_limit(value)
        return value

    @model_validator(mode="after")
    def _no_fake_ai_in_production(self) -> "Settings":
        if self.environment == "production" and self.ai_provider == "fake":
            raise ValueError("AI_PROVIDER must be a real provider (e.g. gemini) in production")
        if self.environment == "production" and self.generation_execution != "worker":
            raise ValueError("GENERATION_EXECUTION must be 'worker' in production (run `python -m app.worker`)")
        if self.sandbox_mode == "remote" and not self.sandbox_url:
            raise ValueError("SANDBOX_URL is required when SANDBOX_MODE=remote")
        token = self.sandbox_token.get_secret_value() if self.sandbox_token else ""
        if self.environment == "production" and self.sandbox_mode == "remote" and len(token) < 32:
            raise ValueError("SANDBOX_TOKEN must be at least 32 characters in production")
        return self

    @property
    def docs_enabled(self) -> bool:
        return self.api_docs_enabled if self.api_docs_enabled is not None else self.environment != "production"

    @property
    def gemini_fallback_model_list(self) -> tuple[str, ...]:
        return tuple(m.strip() for m in self.gemini_fallback_models.split(",") if m.strip())

    @property
    def smtp_configured(self) -> bool:
        return bool(self.smtp_host and self.smtp_from)


@lru_cache
def get_settings() -> Settings:
    return Settings()
