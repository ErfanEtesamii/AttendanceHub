"""Add companies.plan (R8).

Revision ID: 0022_company_plan
Revises: 0021_domain_checks
"""

import sqlalchemy as sa
from alembic import op

revision = "0022_company_plan"
down_revision = "0021_domain_checks"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("companies", sa.Column("plan", sa.String(16), nullable=False, server_default="free"))
    op.create_check_constraint("ck_companies_plan", "companies", "plan IN ('free', 'team', 'business')")
    op.execute("UPDATE companies SET plan = 'business' WHERE is_system_seeded")


def downgrade() -> None:
    op.drop_constraint("ck_companies_plan", "companies", type_="check")
    op.drop_column("companies", "plan")
