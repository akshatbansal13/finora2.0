"""Document facts, watchlist, and richer reports."""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("uploaded_documents", sa.Column("ticker", sa.String(20)))
    op.create_index("ix_uploaded_documents_ticker", "uploaded_documents", ["ticker"])
    op.add_column("generated_reports", sa.Column("confidence", sa.Float))
    op.add_column("generated_reports", sa.Column("details", sa.JSON))
    op.create_table(
        "document_facts",
        sa.Column("id", sa.Integer, primary_key=True, index=True),
        sa.Column("document_id", sa.Integer, sa.ForeignKey("uploaded_documents.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("company", sa.String(255), nullable=False),
        sa.Column("table_title", sa.String(300), nullable=False),
        sa.Column("label", sa.String(300), nullable=False, index=True),
        sa.Column("period", sa.String(20), nullable=False),
        sa.Column("value", sa.Float, nullable=False),
        sa.Column("page", sa.Integer, nullable=False),
    )
    op.create_table(
        "watchlist_items",
        sa.Column("id", sa.Integer, primary_key=True, index=True),
        sa.Column("ticker", sa.String(20), nullable=False, unique=True),
        sa.Column("alert_above", sa.Float),
        sa.Column("alert_below", sa.Float),
        sa.Column("created_at", sa.DateTime, nullable=False),
    )


def downgrade() -> None:
    op.drop_table("watchlist_items")
    op.drop_table("document_facts")
    op.drop_column("generated_reports", "details")
    op.drop_column("generated_reports", "confidence")
    op.drop_index("ix_uploaded_documents_ticker", "uploaded_documents")
    op.drop_column("uploaded_documents", "ticker")
