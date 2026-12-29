from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.errors import AppError, NotFound
from backend.models import Portfolio
from backend.routes import ok
from backend.schemas import PortfolioCreate, PortfolioUpdate
from backend.services import analytics
from backend.services.optimization import PortfolioOptimizationService
from backend.services.paper_trading import PaperTradingService

router = APIRouter(prefix="/portfolio", tags=["Portfolio"])
paper_trading_service = PaperTradingService()
optimization_service = PortfolioOptimizationService()


def _portfolio(portfolio_id: int, db: Session = Depends(get_db)) -> Portfolio:
    portfolio = db.get(Portfolio, portfolio_id)
    if not portfolio:
        raise NotFound("Portfolio not found.")
    return portfolio


@router.post("/")
def create_portfolio(portfolio: PortfolioCreate, db: Session = Depends(get_db)) -> dict:
    return ok(paper_trading_service.create_portfolio(db, portfolio), "Portfolio created.")


@router.get("/")
def list_portfolios(db: Session = Depends(get_db)) -> dict:
    return ok(paper_trading_service.list_portfolios(db))


@router.get("/{portfolio_id}")
def get_portfolio(portfolio_id: int, db: Session = Depends(get_db)) -> dict:
    return ok(paper_trading_service.get_portfolio(db, portfolio_id))


@router.delete("/{portfolio_id}")
def delete_portfolio(portfolio_id: int, db: Session = Depends(get_db)) -> dict:
    paper_trading_service.delete_portfolio(db, portfolio_id)
    return ok(message="Portfolio deleted.")


@router.put("/{portfolio_id}")
def update_portfolio(update: PortfolioUpdate, portfolio: Portfolio = Depends(_portfolio), db: Session = Depends(get_db)) -> dict:
    for field, value in update.model_dump(exclude_none=True).items():
        setattr(portfolio, field, value)
    db.commit()
    return ok(paper_trading_service.get_portfolio(db, portfolio.id), "Portfolio updated.")


@router.get("/{portfolio_id}/holdings")
def get_holdings(portfolio_id: int, db: Session = Depends(get_db)) -> dict:
    return ok(paper_trading_service.get_holdings(db, portfolio_id))


@router.get("/{portfolio_id}/performance")
def get_portfolio_performance(portfolio_id: int, db: Session = Depends(get_db)) -> dict:
    return ok(paper_trading_service.calculate_portfolio_performance(db, portfolio_id))


@router.get("/{portfolio_id}/history")
def get_equity_curve(
    span: Literal["1d", "1w", "1m", "3m", "1y", "all"] = "all", portfolio: Portfolio = Depends(_portfolio), db: Session = Depends(get_db)
) -> dict:
    """Value over a stretch of time, never from before the portfolio existed."""
    return ok(analytics.equity_curve(db, portfolio, span))


@router.get("/{portfolio_id}/risk")
def get_risk(portfolio_id: int, db: Session = Depends(get_db)) -> dict:
    """Risk of the current holdings over the past year. Cash is left out."""
    holdings = paper_trading_service.get_holdings(db, portfolio_id)
    if not holdings:
        raise AppError("Buy something first to see its risk.")
    return ok(analytics.holdings_risk({h["ticker"]: h["market_value"] for h in holdings}))


@router.get("/{portfolio_id}/backtest")
def get_backtest(
    portfolio_id: int,
    strategy: Literal["equal_weight", "min_volatility", "max_sharpe", "momentum"] = "equal_weight",
    years: int = Query(3, ge=1, le=4),
    db: Session = Depends(get_db),
) -> dict:
    """How a strategy would have done with these holdings, against the S&P 500."""
    holdings = paper_trading_service.get_holdings(db, portfolio_id)
    if not holdings:
        raise AppError("Buy something first to run a backtest.")
    return ok(analytics.run_backtest([h["ticker"] for h in holdings], strategy, years))


@router.get("/{portfolio_id}/optimize")
def optimize_portfolio(portfolio_id: int, strategy: str = "max_sharpe", db: Session = Depends(get_db)) -> dict:
    return ok(optimization_service.compare_current_vs_optimized(db, portfolio_id, strategy))
