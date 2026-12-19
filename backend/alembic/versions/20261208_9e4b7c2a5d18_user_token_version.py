"""user token version

Every access token carries the user's token version; blocking a user or resetting their password raises it, so access
tokens issued before stay invalid even after the user is unblocked. Existing users start at 0, which also matches
access tokens issued before this change.

Revision ID: 9e4b7c2a5d18
Revises: 4d8a2c6f1b37
Create Date: 2026-12-08 23:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '9e4b7c2a5d18'
down_revision: Union[str, None] = '4d8a2c6f1b37'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('users') as batch:
        batch.add_column(sa.Column('token_version', sa.Integer(), server_default='0', nullable=False))


def downgrade() -> None:
    with op.batch_alter_table('users') as batch:
        batch.drop_column('token_version')
