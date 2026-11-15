"""Track dedicated bot identity and token rotation metadata.

Revision ID: 0019_bot_metadata
Revises: 0018_company_onboarding
"""

import sqlalchemy as sa
from alembic import op

revision = "0019_bot_metadata"
down_revision = "0018_company_onboarding"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("bot_configurations", sa.Column("token_last4", sa.String(4), nullable=True))
    op.add_column("bot_configurations", sa.Column("key_id", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("bot_configurations", sa.Column("status", sa.String(20), nullable=False, server_default="not_configured"))
    op.add_column("bot_configurations", sa.Column("last_checked_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("bot_configurations", sa.Column("rotated_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint("ck_bot_configurations_status", "bot_configurations", "status IN ('ready', 'not_configured', 'broken')")
    op.execute(sa.text("""
        UPDATE bot_configurations
        SET status = 'not_configured'
        WHERE mode = 'dedicated' AND token_ciphertext IS NOT NULL
    """))


def downgrade() -> None:
    op.drop_constraint("ck_bot_configurations_status", "bot_configurations", type_="check")
    op.drop_column("bot_configurations", "rotated_at")
    op.drop_column("bot_configurations", "last_checked_at")
    op.drop_column("bot_configurations", "status")
    op.drop_column("bot_configurations", "key_id")
    op.drop_column("bot_configurations", "token_last4")
