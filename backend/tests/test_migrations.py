"""The response-sequence migration keeps existing answers and flags, and can be rolled back."""

import json
import uuid
from pathlib import Path

import pytest
import sqlalchemy as sa

from alembic import command
from alembic.config import Config
from app.config import get_settings

BEFORE, SPLIT = "7b3e5d9f1a64", "4d8a2c6f1b37"


@pytest.fixture
def alembic_db(tmp_path, monkeypatch):
    url = f"sqlite+pysqlite:///{tmp_path / 'migrate.db'}"
    monkeypatch.setattr(get_settings(), "database_url", url)
    cfg = Config()  # no ini file: env.py would otherwise reset the test logging configuration
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "alembic"))
    engine = sa.create_engine(url)
    yield cfg, engine
    engine.dispose()


def _responses(engine) -> list[dict]:
    with engine.connect() as conn:
        rows = conn.execute(sa.text("SELECT * FROM exam_responses ORDER BY seq")).mappings()
        return [dict(r) for r in rows]


def test_split_sequences_keep_responses_and_roll_back(alembic_db):
    cfg, engine = alembic_db
    command.upgrade(cfg, BEFORE)
    rows = [
        (uuid.uuid4().hex, {"choice": 2}, True, 7),
        (uuid.uuid4().hex, {"text": "Encapsulation hides state."}, False, 1765000000000),
        (uuid.uuid4().hex, None, True, 0),
    ]
    with engine.begin() as conn:
        for id_, answer, flagged, seq in rows:
            conn.execute(
                sa.text(
                    "INSERT INTO exam_responses (id, sitting_id, question_id, answer, flagged, seq, saved_at) "
                    "VALUES (:id, :s, :q, :a, :f, :seq, '2026-12-01 10:00:00')"
                ),
                {
                    "id": id_,
                    "s": uuid.uuid4().hex,
                    "q": uuid.uuid4().hex,
                    "a": json.dumps(answer),
                    "f": flagged,
                    "seq": seq,
                },
            )
    before = _responses(engine)

    command.upgrade(cfg, SPLIT)
    after = _responses(engine)
    assert [{k: r[k] for k in before[0]} for r in after] == before
    assert all(r["answer_seq"] == r["flagged_seq"] == r["seq"] for r in after)

    command.downgrade(cfg, BEFORE)
    assert _responses(engine) == before
    command.upgrade(cfg, "head")
    assert [r["answer_seq"] for r in _responses(engine)] == [r["seq"] for r in before]
