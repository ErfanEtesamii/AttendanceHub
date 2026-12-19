"""Optional paid add-on features a company requested / has enabled (see app/feature_catalog.py).

Revision ID: 0027_company_features
Revises: 0026_attendance_policy_any_mode
"""

import sqlalchemy as sa
from alembic import op

revision = "0027_company_features"
down_revision = "0026_attendance_policy_any_mode"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("companies", sa.Column("requested_features", sa.JSON(), nullable=True))
    op.add_column("companies", sa.Column("features", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("companies", "features")
    op.drop_column("companies", "requested_features")
