"""Allow the unrestricted ('any') attendance-policy mode at the database level.

Revision ID: 0026_attendance_policy_any_mode
Revises: 0025_company_limit_overrides
"""

from alembic import op

revision = "0026_attendance_policy_any_mode"
down_revision = "0025_company_limit_overrides"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_attendance_policies_mode", "attendance_policies", type_="check")
    op.create_check_constraint("ck_attendance_policies_mode", "attendance_policies", "mode IN ('ip', 'location', 'ip_or_location', 'ip_and_location', 'any')")


def downgrade() -> None:
    op.drop_constraint("ck_attendance_policies_mode", "attendance_policies", type_="check")
    op.create_check_constraint("ck_attendance_policies_mode", "attendance_policies", "mode IN ('ip', 'location', 'ip_or_location', 'ip_and_location')")
