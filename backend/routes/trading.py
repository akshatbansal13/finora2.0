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


@router.post("/buy")
def execute_buy(trade: TradeRequest, db: Session = Depends(get_db)) -> dict:
    data = paper_trading_service.buy_stock(db, trade.portfolio_id, trade.ticker, trade.quantity)
    return ok(data, f"Bought {trade.quantity:g} {trade.ticker.upper()}.")


@router.post("/sell")
def execute_sell(trade: TradeRequest, db: Session = Depends(get_db)) -> dict:
    data = paper_trading_service.sell_stock(db, trade.portfolio_id, trade.ticker, trade.quantity)
    return ok(data, f"Sold {trade.quantity:g} {trade.ticker.upper()}.")


@router.get("/history/{portfolio_id}")
def get_trading_history(portfolio_id: int, db: Session = Depends(get_db)) -> dict:
    return ok(paper_trading_service.get_transaction_history(db, portfolio_id))
