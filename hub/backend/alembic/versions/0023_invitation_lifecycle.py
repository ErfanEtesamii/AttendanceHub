"""Invitation lifecycle: status, inviter, delivery result, resend counters, department/manager (round 3 §4).

Revision ID: 0023_invitation_lifecycle
Revises: 0022_company_plan
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0023_invitation_lifecycle"
down_revision = "0022_company_plan"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("invitations", sa.Column("status", sa.String(12), nullable=False, server_default="pending"))
    op.add_column("invitations", sa.Column("invited_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True))
    op.add_column("invitations", sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("invitations", sa.Column("last_sent_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("invitations", sa.Column("send_count", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("invitations", sa.Column("delivery_status", sa.String(10), nullable=False, server_default="sent"))
    op.add_column("invitations", sa.Column("delivery_error", sa.String(40), nullable=True))
    op.add_column("invitations", sa.Column("department", sa.String(80), nullable=True))
    op.add_column("invitations", sa.Column("manager_membership_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("memberships.id", ondelete="SET NULL"), nullable=True))
    op.add_column("invitations", sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")))
    op.execute("UPDATE invitations SET status = 'accepted' WHERE accepted_at IS NOT NULL")
    # Older data could hold several open invitations for one email: keep the newest, revoke the rest (needed for the unique index).
    op.execute(
        """
        UPDATE invitations SET status = 'revoked', revoked_at = now()
        WHERE status = 'pending' AND id NOT IN (
            SELECT DISTINCT ON (company_id, lower(email)) id FROM invitations WHERE status = 'pending'
            ORDER BY company_id, lower(email), expires_at DESC
        )
        """
    )
    op.create_check_constraint("ck_invitations_status", "invitations", "status IN ('pending', 'accepted', 'revoked')")
    op.create_check_constraint("ck_invitations_delivery", "invitations", "delivery_status IN ('sent', 'failed')")
    op.create_index("uq_invitations_open_email", "invitations", ["company_id", sa.text("lower(email)")], unique=True, postgresql_where=sa.text("status = 'pending'"))


def downgrade() -> None:
    op.drop_index("uq_invitations_open_email", table_name="invitations")
    op.drop_constraint("ck_invitations_delivery", "invitations", type_="check")
    op.drop_constraint("ck_invitations_status", "invitations", type_="check")
    for col in ("created_at", "manager_membership_id", "department", "delivery_error", "delivery_status", "send_count", "last_sent_at", "revoked_at", "invited_by", "status"):
        op.drop_column("invitations", col)
