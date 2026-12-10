"""Store WhatsApp chat identity and display name in the review inbox.

Revision ID: 0005_whatsapp_chat_context
Revises: 0004_qr_whatsapp_sessions
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0005_whatsapp_chat_context"
down_revision: Union[str, None] = "0004_qr_whatsapp_sessions"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("whatsapp_messages", sa.Column("chat_id", sa.String(length=128), nullable=True))
    op.add_column("whatsapp_messages", sa.Column("chat_name", sa.String(length=120), nullable=True))


def downgrade() -> None:
    op.drop_column("whatsapp_messages", "chat_name")
    op.drop_column("whatsapp_messages", "chat_id")
