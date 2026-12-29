"""Keep document search in this database instead of Qdrant. Run python -m backend.rag.reindex afterwards."""
from alembic import op
import sqlalchemy as sa

from backend.models import EMBEDDING, WORDS

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    postgres = op.get_bind().dialect.name == "postgresql"
    if postgres:
        op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.create_table(
        "document_chunks",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("document_id", sa.Integer, sa.ForeignKey("uploaded_documents.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("model", sa.String(200), nullable=False),
        sa.Column("payload", sa.JSON, nullable=False),
        sa.Column("words", WORDS, nullable=False),
        sa.Column("embedding", EMBEDDING, nullable=False),
    )
    if postgres:
        op.create_index("ix_document_chunks_words", "document_chunks", ["words"], postgresql_using="gin")


def downgrade() -> None:
    op.drop_table("document_chunks")
