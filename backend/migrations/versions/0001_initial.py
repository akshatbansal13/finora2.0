"""Original schema. Databases made by the old create_all() already have these tables."""
from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("portfolios"):
        return
    op.create_table(
        "portfolios",
        sa.Column("id", sa.Integer, primary_key=True, index=True),
        sa.Column("name", sa.String(255), nullable=False, index=True),
        sa.Column("description", sa.Text),
        sa.Column("initial_balance", sa.Float, nullable=False),
        sa.Column("current_balance", sa.Float, nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False),
    )
    op.create_table(
        "holdings",
        sa.Column("id", sa.Integer, primary_key=True, index=True),
        sa.Column("portfolio_id", sa.Integer, sa.ForeignKey("portfolios.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("ticker", sa.String(20), nullable=False, index=True),
        sa.Column("company_name", sa.String(255), nullable=False),
        sa.Column("quantity", sa.Float, nullable=False),
        sa.Column("average_buy_price", sa.Float, nullable=False),
        sa.Column("current_price", sa.Float, nullable=False),
        sa.Column("invested_amount", sa.Float, nullable=False),
        sa.Column("market_value", sa.Float, nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False),
    )
    op.create_table(
        "transactions",
        sa.Column("id", sa.Integer, primary_key=True, index=True),
        sa.Column("portfolio_id", sa.Integer, sa.ForeignKey("portfolios.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("ticker", sa.String(20), nullable=False, index=True),
        sa.Column("company_name", sa.String(255), nullable=False),
        sa.Column("transaction_type", sa.String(10), nullable=False),
        sa.Column("quantity", sa.Float, nullable=False),
        sa.Column("price", sa.Float, nullable=False),
        sa.Column("total_amount", sa.Float, nullable=False),
        sa.Column("transaction_date", sa.DateTime, nullable=False),
    )
    op.create_table(
        "uploaded_documents",
        sa.Column("id", sa.Integer, primary_key=True, index=True),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("company", sa.String(255), nullable=False, index=True),
        sa.Column("report_type", sa.String(100), nullable=False),
        sa.Column("upload_date", sa.DateTime, nullable=False),
        sa.Column("file_path", sa.String(500), nullable=False),
        sa.Column("processed", sa.Boolean, nullable=False),
    )
    op.create_table(
        "generated_reports",
        sa.Column("id", sa.Integer, primary_key=True, index=True),
        sa.Column("company", sa.String(255), nullable=False, index=True),
        sa.Column("recommendation", sa.Text, nullable=False),
        sa.Column("report_content", sa.Text, nullable=False),
        sa.Column("generated_at", sa.DateTime, nullable=False),
    )


def downgrade() -> None:
    for table in ("generated_reports", "uploaded_documents", "transactions", "holdings", "portfolios"):
        op.drop_table(table)
