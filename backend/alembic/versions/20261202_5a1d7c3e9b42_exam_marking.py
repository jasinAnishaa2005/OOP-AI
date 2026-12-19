"""exam marking

Revision ID: 5a1d7c3e9b42
Revises: 3c7e9a1d5f20
Create Date: 2026-12-02 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '5a1d7c3e9b42'
down_revision: Union[str, None] = '3c7e9a1d5f20'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

JSONType = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql')


def upgrade() -> None:
    with op.batch_alter_table('exam_sittings') as batch:
        batch.add_column(sa.Column('marking_status', sa.String(length=12), server_default='pending', nullable=False))
        batch.add_column(sa.Column('marking_id', sa.Uuid(), nullable=True))
        batch.add_column(sa.Column('marking_runs', sa.Integer(), server_default='0', nullable=False))
        batch.add_column(sa.Column('marking_error', sa.String(length=300), nullable=True))
        batch.add_column(sa.Column('score', sa.Float(), nullable=True))
        batch.add_column(sa.Column('marked_at', sa.DateTime(timezone=True), nullable=True))
        batch.create_index(batch.f('ix_exam_sittings_marking_status'), ['marking_status'], unique=False)
    op.create_table('exam_question_marks',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('sitting_id', sa.Uuid(), nullable=False),
    sa.Column('question_id', sa.Uuid(), nullable=False),
    sa.Column('awarded', sa.Float(), nullable=False),
    sa.Column('max_marks', sa.Integer(), nullable=False),
    sa.Column('method', sa.String(length=10), nullable=False),
    sa.Column('criteria', JSONType, nullable=True),
    sa.Column('feedback', sa.Text(), nullable=True),
    sa.ForeignKeyConstraint(['question_id'], ['exam_questions.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['sitting_id'], ['exam_sittings.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('sitting_id', 'question_id', name='uq_exam_question_marks_sitting_question')
    )
    op.create_index(op.f('ix_exam_question_marks_question_id'), 'exam_question_marks', ['question_id'], unique=False)
    op.create_index(op.f('ix_exam_question_marks_sitting_id'), 'exam_question_marks', ['sitting_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_exam_question_marks_sitting_id'), table_name='exam_question_marks')
    op.drop_index(op.f('ix_exam_question_marks_question_id'), table_name='exam_question_marks')
    op.drop_table('exam_question_marks')
    with op.batch_alter_table('exam_sittings') as batch:
        batch.drop_index(batch.f('ix_exam_sittings_marking_status'))
        for column in ('marked_at', 'score', 'marking_error', 'marking_runs', 'marking_id', 'marking_status'):
            batch.drop_column(column)
