"""mark adjustments

Revision ID: b7d3e1f9a2c4
Revises: 9e4b7c2a5d18
Create Date: 2026-12-20 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'b7d3e1f9a2c4'
down_revision: Union[str, None] = '9e4b7c2a5d18'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

JSONType = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql')


def upgrade() -> None:
    op.create_table('exam_mark_adjustments',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('sitting_id', sa.Uuid(), nullable=False),
    sa.Column('question_id', sa.Uuid(), nullable=False),
    sa.Column('admin_id', sa.Uuid(), nullable=True),
    sa.Column('previous_awarded', sa.Float(), nullable=False),
    sa.Column('new_awarded', sa.Float(), nullable=False),
    sa.Column('previous_criteria', JSONType, nullable=True),
    sa.Column('new_criteria', JSONType, nullable=True),
    sa.Column('reason', sa.Text(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['admin_id'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['question_id'], ['exam_questions.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['sitting_id'], ['exam_sittings.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_exam_mark_adjustments_admin_id'), 'exam_mark_adjustments', ['admin_id'], unique=False)
    op.create_index(op.f('ix_exam_mark_adjustments_question_id'), 'exam_mark_adjustments', ['question_id'], unique=False)
    op.create_index(op.f('ix_exam_mark_adjustments_sitting_id'), 'exam_mark_adjustments', ['sitting_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_exam_mark_adjustments_sitting_id'), table_name='exam_mark_adjustments')
    op.drop_index(op.f('ix_exam_mark_adjustments_question_id'), table_name='exam_mark_adjustments')
    op.drop_index(op.f('ix_exam_mark_adjustments_admin_id'), table_name='exam_mark_adjustments')
    op.drop_table('exam_mark_adjustments')
