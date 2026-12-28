from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.errors import AppError, NotFound
from backend.models import WatchlistItem
from backend.routes import ok
from backend.services.live import MAX_SYMBOLS
from backend.services.market_data import clean_ticker, market_data

router = APIRouter(prefix="/watchlist", tags=["Watchlist"])


class Alerts(BaseModel):
    """Prices in the stock's own currency. Null clears an alert."""
    alert_above: float | None = Field(None, gt=0, allow_inf_nan=False)
    alert_below: float | None = Field(None, gt=0, allow_inf_nan=False)


def _view(item: WatchlistItem) -> dict:
    return {"ticker": item.ticker, "alert_above": item.alert_above, "alert_below": item.alert_below}


def _find(db: Session, ticker: str) -> WatchlistItem | None:
    return db.query(WatchlistItem).filter(WatchlistItem.ticker == clean_ticker(ticker)).first()


@router.get("/")
def get_watchlist(db: Session = Depends(get_db)) -> dict:
    return ok([_view(i) for i in db.query(WatchlistItem).order_by(WatchlistItem.created_at)])


@router.post("/{ticker}")
def add(ticker: str, db: Session = Depends(get_db)) -> dict:
    item = _find(db, ticker)
    if not item:
        if db.query(WatchlistItem).count() >= MAX_SYMBOLS:
            raise AppError(f"The watchlist holds up to {MAX_SYMBOLS} symbols.")
        market_data.get_stock_price(clean_ticker(ticker))  # rejects symbols that do not exist
        item = WatchlistItem(ticker=clean_ticker(ticker))
        db.add(item)
        db.commit()
    return ok(_view(item), f"{item.ticker} added.")


@router.put("/{ticker}")
def set_alerts(ticker: str, alerts: Alerts, db: Session = Depends(get_db)) -> dict:
    item = _find(db, ticker)
    if not item:
        raise NotFound(f"{ticker.upper()} is not on the watchlist.")
    item.alert_above, item.alert_below = alerts.alert_above, alerts.alert_below
    db.commit()
    return ok(_view(item), "Alerts saved.")


@router.delete("/{ticker}")
def remove(ticker: str, db: Session = Depends(get_db)) -> dict:
    if item := _find(db, ticker):
        db.delete(item)
        db.commit()
    return ok(message=f"{ticker.upper()} removed.")
