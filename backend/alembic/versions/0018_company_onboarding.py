"""Company work calendars, holiday records, onboarding drafts and platform settings.

Revision ID: 0018_company_onboarding
Revises: 0017_backfill_policy_children
"""

import sqlalchemy as sa
from alembic import op

revision = "0018_company_onboarding"
down_revision = "0017_backfill_policy_children"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "company_work_calendars",
        sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("weekend_days", sa.JSON(), nullable=False),
        sa.Column("half_day_weekdays", sa.JSON(), nullable=False),
        sa.Column("work_start", sa.Time(), nullable=False),
        sa.Column("work_end", sa.Time(), nullable=False),
        sa.Column("late_grace_minutes", sa.Integer(), nullable=False),
        sa.CheckConstraint("late_grace_minutes BETWEEN 0 AND 180", name="ck_work_calendar_late_grace"),
    )
    op.create_table(
        "company_holidays",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("title", sa.String(160), nullable=False),
        sa.UniqueConstraint("company_id", "date", name="uq_company_holiday_date"),
    )
    op.create_index("ix_company_holidays_company_id", "company_holidays", ["company_id"])
    op.create_table(
        "draft_companies",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "platform_settings",
        sa.Column("key", sa.String(100), primary_key=True),
        sa.Column("value", sa.String(512), nullable=False),
    )
    op.bulk_insert(
        sa.table("platform_settings", sa.column("key", sa.String()), sa.column("value", sa.String())),
        [
            {"key": "require_company_review", "value": "false"},
            {"key": "max_companies_per_user", "value": "3"},
        ],
    )
    op.execute(sa.text("""
        INSERT INTO company_work_calendars
            (company_id, weekend_days, half_day_weekdays, work_start, work_end, late_grace_minutes)
        SELECT id, '[4]'::json, '[3]'::json, '09:00'::time, '17:00'::time, 15
        FROM companies
    """))


def downgrade() -> None:
    op.drop_table("platform_settings")
    op.drop_table("draft_companies")
    op.drop_index("ix_company_holidays_company_id", table_name="company_holidays")
    op.drop_table("company_holidays")
    op.drop_table("company_work_calendars")
