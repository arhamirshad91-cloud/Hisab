"""Replace direct Meta webhook credentials with Make.com webhook tokens.

Revision ID: 0003_make_webhook_tokens
Revises: 0002_whatsapp_inbox
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_make_webhook_tokens"
down_revision: Union[str, None] = "0002_whatsapp_inbox"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_table("whatsapp_integrations")
    op.create_table(
        "whatsapp_integrations",
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("make_token_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("workspace_id"),
        sa.UniqueConstraint("make_token_hash"),
    )


def downgrade() -> None:
    op.drop_table("whatsapp_integrations")
    op.create_table(
        "whatsapp_integrations",
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("phone_number_id", sa.String(length=64), nullable=False),
        sa.Column("encrypted_app_secret", sa.Text(), nullable=False),
        sa.Column("verify_token_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("workspace_id"),
        sa.UniqueConstraint("phone_number_id"),
        sa.UniqueConstraint("verify_token_hash"),
    )
