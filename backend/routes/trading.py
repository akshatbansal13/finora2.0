from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.routes import ok
from backend.services.paper_trading import PaperTradingService

router = APIRouter(prefix="/trading", tags=["Trading"])
paper_trading_service = PaperTradingService()


class TradeRequest(BaseModel):
    portfolio_id: int
    ticker: str = Field(..., min_length=1, max_length=20)
    quantity: float = Field(..., gt=0, le=1e9, allow_inf_nan=False)


def _at(data: dict) -> str:
    """The price and exchange rate a trade really used, which may have moved since the page showed them."""
    price = f"at ${data['current_price']:,.2f} each"
    if data["native_currency"] == "USD":
        return price
    return f"{price} ({data['native_price']:,.2f} {data['native_currency']}, $1 = {1 / data['exchange_rate']:,.2f} {data['native_currency']})"


@router.post("/buy")
def execute_buy(trade: TradeRequest, db: Session = Depends(get_db)) -> dict:
    data = paper_trading_service.buy_stock(db, trade.portfolio_id, trade.ticker, trade.quantity)
    return ok(data, f"Bought {trade.quantity:,.10g} {trade.ticker.upper()} {_at(data)}.")


@router.post("/sell")
def execute_sell(trade: TradeRequest, db: Session = Depends(get_db)) -> dict:
    data = paper_trading_service.sell_stock(db, trade.portfolio_id, trade.ticker, trade.quantity)
    return ok(data, f"Sold {trade.quantity:,.10g} {trade.ticker.upper()} {_at(data)}.")


@router.get("/history/{portfolio_id}")
def get_trading_history(portfolio_id: int, db: Session = Depends(get_db)) -> dict:
    return ok(paper_trading_service.get_transaction_history(db, portfolio_id))
