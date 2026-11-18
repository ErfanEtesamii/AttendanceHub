"""Per-company limit overrides set by the platform owner.

Revision ID: 0025_company_limit_overrides
Revises: 0024_phone_verification
"""

import sqlalchemy as sa
from alembic import op

revision = "0025_company_limit_overrides"
down_revision = "0024_phone_verification"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("companies", sa.Column("limit_overrides", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("companies", "limit_overrides")
