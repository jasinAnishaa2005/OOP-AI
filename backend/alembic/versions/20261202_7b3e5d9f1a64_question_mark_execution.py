"""question mark execution

Revision ID: 7b3e5d9f1a64
Revises: 5a1d7c3e9b42
Create Date: 2026-12-02 14:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '7b3e5d9f1a64'
down_revision: Union[str, None] = '5a1d7c3e9b42'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql')
    with op.batch_alter_table('exam_question_marks') as batch:
        batch.add_column(sa.Column('execution', json_type, nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('exam_question_marks') as batch:
        batch.drop_column('execution')
