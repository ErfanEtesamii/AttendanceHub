"""Constrain core tenant state values at the database boundary.

Revision ID: 0021_domain_checks
Revises: 0020_telegram_identity
"""

from alembic import op

revision = "0021_domain_checks"
down_revision = "0020_telegram_identity"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_check_constraint("ck_companies_status", "companies", "status IN ('active', 'pending_review', 'suspended')")
    op.create_check_constraint("ck_memberships_status", "memberships", "status IN ('active', 'suspended')")
    op.create_check_constraint("ck_memberships_role", "memberships", "role IN ('owner', 'admin', 'hr', 'manager', 'employee')")
    op.create_check_constraint("ck_attendance_policies_mode", "attendance_policies", "mode IN ('ip', 'location', 'ip_or_location', 'ip_and_location')")
    op.create_check_constraint("ck_bot_configurations_mode", "bot_configurations", "mode IN ('shared', 'dedicated')")
    op.create_check_constraint("ck_work_calendar_hours", "company_work_calendars", "work_start < work_end")


def downgrade() -> None:
    op.drop_constraint("ck_work_calendar_hours", "company_work_calendars", type_="check")
    op.drop_constraint("ck_bot_configurations_mode", "bot_configurations", type_="check")
    op.drop_constraint("ck_attendance_policies_mode", "attendance_policies", type_="check")
    op.drop_constraint("ck_memberships_role", "memberships", type_="check")
    op.drop_constraint("ck_memberships_status", "memberships", type_="check")
    op.drop_constraint("ck_companies_status", "companies", type_="check")
