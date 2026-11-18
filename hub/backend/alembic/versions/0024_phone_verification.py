"""Phone verification: users.phone_verified_at, phone_challenges (round 3 §5).

Revision ID: 0024_phone_verification
Revises: 0023_invitation_lifecycle
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0024_phone_verification"
down_revision = "0023_invitation_lifecycle"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("phone_verified_at", sa.DateTime(timezone=True), nullable=True))
    # One verified number can belong to one account only.
    op.create_index("uq_users_verified_phone", "users", ["phone"], unique=True, postgresql_where=sa.text("phone_verified_at IS NOT NULL"))
    op.create_table(
        "phone_challenges",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("phone", sa.String(16), nullable=False),
        sa.Column("code_hash", sa.String(64), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("invalidated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )


def downgrade() -> None:
    op.drop_table("phone_challenges")
    op.drop_index("uq_users_verified_phone", table_name="users")
    op.drop_column("users", "phone_verified_at")
