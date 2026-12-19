"""split response save sequences

Answer and flag saves each get their own sequence, so a delayed answer save is no longer dropped because a newer
flag change arrived first (and vice versa). Existing rows start both sequences at their current `seq`.

Revision ID: 4d8a2c6f1b37
Revises: 7b3e5d9f1a64
Create Date: 2026-12-08 01:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '4d8a2c6f1b37'
down_revision: Union[str, None] = '7b3e5d9f1a64'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('exam_responses') as batch:
        batch.add_column(sa.Column('answer_seq', sa.BigInteger(), server_default='0', nullable=False))
        batch.add_column(sa.Column('flagged_seq', sa.BigInteger(), server_default='0', nullable=False))
    op.execute('UPDATE exam_responses SET answer_seq = seq, flagged_seq = seq')


def downgrade() -> None:
    # `seq` is kept up to date as the larger of the two, so nothing is lost.
    with op.batch_alter_table('exam_responses') as batch:
        batch.drop_column('flagged_seq')
        batch.drop_column('answer_seq')
