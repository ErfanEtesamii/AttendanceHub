"""Telegram identity, join link and webhook verification storage.

Revision ID: 0020_telegram_identity
Revises: 0019_bot_metadata
"""

import sqlalchemy as sa
from alembic import op

revision = "0020_telegram_identity"
down_revision = "0019_bot_metadata"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("bot_configurations", sa.Column("webhook_secret_hash", sa.String(64), nullable=True))
    op.add_column("bot_configurations", sa.Column("last_event_at", sa.DateTime(timezone=True), nullable=True))
    op.create_table(
        "telegram_identities",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("telegram_user_id", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_telegram_identities_telegram_user_id", "telegram_identities", ["telegram_user_id"], unique=True)
    op.create_table(
        "telegram_join_tokens",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("company_id", sa.Uuid(), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_telegram_join_tokens_company_id", "telegram_join_tokens", ["company_id"])
    op.create_index("ix_telegram_join_tokens_user_id", "telegram_join_tokens", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_telegram_join_tokens_user_id", table_name="telegram_join_tokens")
    op.drop_index("ix_telegram_join_tokens_company_id", table_name="telegram_join_tokens")
    op.drop_table("telegram_join_tokens")
    op.drop_index("ix_telegram_identities_telegram_user_id", table_name="telegram_identities")
    op.drop_table("telegram_identities")
    op.drop_column("bot_configurations", "last_event_at")
    op.drop_column("bot_configurations", "webhook_secret_hash")
