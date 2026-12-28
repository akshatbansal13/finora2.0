from typing import Literal

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from backend.config import settings
from backend.routes import ok
from backend.services.live import hub
from backend.services.market_data import clean_ticker, market_data

router = APIRouter(prefix="/market", tags=["Market Data"])
stream = APIRouter()

Period = Literal["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "max"]
Interval = Literal["5m", "15m", "30m", "1h", "1d", "1wk", "1mo"]


@stream.websocket("/ws/market")
async def live_prices(socket: WebSocket) -> None:
    """Send {"subscribe": ["AAPL", ...]} to choose symbols. Each message replaces the last list."""
    # Browsers do not apply CORS to WebSockets, so other sites have to be refused here.
    origin = socket.headers.get("origin")
    if origin and origin not in settings.CORS_ORIGINS:
        await socket.close(code=1008)
        return
    await socket.accept()
    await hub.join(socket)
    try:
        while True:
            message = await socket.receive_json()
            if isinstance(message, dict) and isinstance(message.get("subscribe"), list):
                await hub.subscribe(socket, message["subscribe"])
    except (WebSocketDisconnect, ValueError, KeyError, RuntimeError):
        pass
    finally:
        await hub.leave(socket)


@router.get("/search")
def search(q: str = Query(min_length=1, max_length=60)) -> dict:
    return ok(market_data.search(q.strip().lower()))


@router.get("/movers")
def get_movers(region: Literal["us", "in"] = "us") -> dict:
    return ok(market_data.get_movers(region))


@router.get("/fx/{currency}")
def get_rate(currency: Literal["INR"]) -> dict:
    """Dollars per one unit of the currency."""
    return ok({"currency": currency, "usd": market_data.get_usd_rate(currency)})


@router.get("/{ticker}")
def get_complete_analysis(ticker: str) -> dict:
    return ok(market_data.get_complete_analysis_data(clean_ticker(ticker)))


@router.get("/{ticker}/profile")
def get_profile(ticker: str) -> dict:
    return ok(market_data.get_company_profile(clean_ticker(ticker)))


@router.get("/{ticker}/price")
def get_price(ticker: str) -> dict:
    return ok(market_data.get_stock_price(clean_ticker(ticker)))


@router.get("/{ticker}/history")
def get_history(ticker: str, period: Period = "1mo", interval: Interval = "1d", native: bool = False) -> dict:
    return ok(market_data.get_historical_data(clean_ticker(ticker), period, interval, native=native))


@router.get("/{ticker}/financials")
def get_financials(ticker: str) -> dict:
    return ok(market_data.get_financial_statements(clean_ticker(ticker)))


@router.get("/{ticker}/statistics")
def get_statistics(ticker: str) -> dict:
    return ok(market_data.get_key_statistics(clean_ticker(ticker)))


@router.get("/{ticker}/news")
def get_news(ticker: str) -> dict:
    return ok(market_data.get_company_news(clean_ticker(ticker)))
