"""exam sittings and responses

Revision ID: 3c7e9a1d5f20
Revises: 8e2f4a6b9c13
Create Date: 2026-12-01 20:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '3c7e9a1d5f20'
down_revision: Union[str, None] = '8e2f4a6b9c13'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('exam_sittings',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('exam_id', sa.Uuid(), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('status', sa.String(length=12), nullable=False),
    sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('deadline_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('submitted_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('submit_reason', sa.String(length=20), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    sa.ForeignKeyConstraint(['exam_id'], ['exams.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('exam_id')
    )
    op.create_index(op.f('ix_exam_sittings_deadline_at'), 'exam_sittings', ['deadline_at'], unique=False)
    op.create_index(op.f('ix_exam_sittings_status'), 'exam_sittings', ['status'], unique=False)
    op.create_index(op.f('ix_exam_sittings_user_id'), 'exam_sittings', ['user_id'], unique=False)
    op.create_table('exam_responses',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('sitting_id', sa.Uuid(), nullable=False),
    sa.Column('question_id', sa.Uuid(), nullable=False),
    sa.Column('answer', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=True),
    sa.Column('flagged', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('seq', sa.BigInteger(), server_default='0', nullable=False),
    sa.Column('saved_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    sa.ForeignKeyConstraint(['question_id'], ['exam_questions.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['sitting_id'], ['exam_sittings.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('sitting_id', 'question_id', name='uq_exam_responses_sitting_question')
    )
    op.create_index(op.f('ix_exam_responses_question_id'), 'exam_responses', ['question_id'], unique=False)
    op.create_index(op.f('ix_exam_responses_sitting_id'), 'exam_responses', ['sitting_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_exam_responses_sitting_id'), table_name='exam_responses')
    op.drop_index(op.f('ix_exam_responses_question_id'), table_name='exam_responses')
    op.drop_table('exam_responses')
    op.drop_index(op.f('ix_exam_sittings_user_id'), table_name='exam_sittings')
    op.drop_index(op.f('ix_exam_sittings_status'), table_name='exam_sittings')
    op.drop_index(op.f('ix_exam_sittings_deadline_at'), table_name='exam_sittings')
    op.drop_table('exam_sittings')
