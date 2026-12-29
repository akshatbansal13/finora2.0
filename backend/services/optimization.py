import pandas as pd
from sqlalchemy.orm import Session
from pypfopt import expected_returns, risk_models
from pypfopt.efficient_frontier import EfficientFrontier
from backend.models import Portfolio, Holding
from backend.errors import AppError, NotFound
from backend.services.analytics import _prices, price_frame
from backend.services.market_data import market_data

MIN_DAYS = 120  # about six months. The newest stock sets how much history all of them are compared on

class PortfolioOptimizationService:
    def get_portfolio_data(self, db: Session, portfolio_id: int) -> tuple:
        """The portfolio, its weights, and a year of prices for every holding that is not too new to judge."""
        portfolio = db.query(Portfolio).filter(Portfolio.id == portfolio_id).first()
        if not portfolio:
            raise NotFound("Portfolio not found.")
            
        holdings = db.query(Holding).filter(Holding.portfolio_id == portfolio_id).all()
        if len(holdings) < 2:
            raise AppError("Optimisation needs at least two holdings.")
            
        tickers = [h.ticker for h in holdings]
        current_weights = {}
        latest = market_data.get_prices(tickers, wait=False)  # market_value is only as fresh as the last trade
        values = {h.ticker: h.quantity * latest[h.ticker]["current_price"] if h.ticker in latest else h.market_value for h in holdings}
        total_value = sum(values.values())
        for ticker, value in values.items():
            current_weights[ticker] = value / total_value if total_value > 0 else 0

        frame = _prices(tickers, "1y", "1d")
        if missing := set(tickers) - set(frame.columns):  # a failed request, not a new stock
            raise AppError(f"Not enough price history to optimise: {', '.join(sorted(missing))}.")
        judged = [t for t in tickers if frame[t].count() >= MIN_DAYS]
        if len(judged) < 2 or not sum(current_weights[t] for t in judged):
            raise AppError("Not enough price history to optimise. At least two holdings need about six months of prices.")
        return portfolio, current_weights, price_frame(judged, "1y")

    def calculate_expected_returns(self, prices_df: pd.DataFrame) -> pd.Series:
        """Calculates expected returns using historical mean."""
        return expected_returns.mean_historical_return(prices_df)

    def calculate_covariance_matrix(self, prices_df: pd.DataFrame) -> pd.DataFrame:
        """Ledoit-Wolf shrinkage, which is steadier than the raw sample covariance on a year of prices."""
        return risk_models.CovarianceShrinkage(prices_df).ledoit_wolf()
        
    def _get_metrics(self, ef: EfficientFrontier) -> dict:
        perf = ef.portfolio_performance()
        return {
            "expected_annual_return": perf[0],
            "annual_volatility": perf[1],
            "sharpe_ratio": perf[2]
        }
        
    def _clean_weights(self, ef: EfficientFrontier) -> dict:
        raw_weights = ef.clean_weights()
        return {k: v for k, v in raw_weights.items()}

    def optimize_max_sharpe(self, mu: pd.Series, S: pd.DataFrame) -> tuple:
        ef = EfficientFrontier(mu, S)
        if mu.max() <= 0:
            raise AppError("None of these holdings had a positive return last year, so Max Sharpe has no answer. Try Min Volatility.")
        ef.max_sharpe(risk_free_rate=0)  # the rate every other ratio on the page is measured with
        return self._clean_weights(ef), self._get_metrics(ef)

    def optimize_min_volatility(self, mu: pd.Series, S: pd.DataFrame) -> tuple:
        ef = EfficientFrontier(mu, S)
        ef.min_volatility()
        return self._clean_weights(ef), self._get_metrics(ef)

    def optimize_efficient_return(self, mu: pd.Series, S: pd.DataFrame, target_return: float) -> tuple:
        ef = EfficientFrontier(mu, S)
        try:
            ef.efficient_return(target_return=target_return)
            return self._clean_weights(ef), self._get_metrics(ef)
        except Exception:
            raise AppError("Target return is not possible with these assets.")

    def optimize_efficient_risk(self, mu: pd.Series, S: pd.DataFrame, target_volatility: float) -> tuple:
        ef = EfficientFrontier(mu, S)
        try:
            ef.efficient_risk(target_volatility=target_volatility)
            return self._clean_weights(ef), self._get_metrics(ef)
        except Exception:
            raise AppError("Target volatility is not possible with these assets.")

    def optimize_equal_weight(self, mu: pd.Series, S: pd.DataFrame) -> tuple:
        n = len(mu)
        weights = {ticker: 1.0/n for ticker in mu.index}
        ef = EfficientFrontier(mu, S)
        ef.set_weights(weights)
        return weights, self._get_metrics(ef)

    def generate_rebalancing_plan(self, current_weights: dict, optimized_weights: dict) -> list:
        recommendations = []
        for ticker in optimized_weights.keys():
            curr = current_weights.get(ticker, 0.0)
            opt = optimized_weights.get(ticker, 0.0)
            diff = opt - curr
            
            action = "Hold"
            if diff > 0.01:
                action = "Buy"
            elif diff < -0.01:
                action = "Sell"
                
            if action != "Hold":
                recommendations.append({
                    "ticker": ticker,
                    "current_weight": curr,
                    "optimized_weight": opt,
                    "difference": diff,
                    "recommendation": f"{action} {abs(diff)*100:.1f}% {ticker}"
                })
        return recommendations

    def compare_current_vs_optimized(self, db: Session, portfolio_id: int, strategy: str = "max_sharpe") -> dict:
        portfolio, current_weights, prices_df = self.get_portfolio_data(db, portfolio_id)
        # Stocks too new to judge keep their weight. Everything is measured on the others, as if they were the whole portfolio.
        too_new = {t: w for t, w in current_weights.items() if t not in prices_df}
        room = sum(w for t, w in current_weights.items() if t not in too_new)
        mu = self.calculate_expected_returns(prices_df)
        S = self.calculate_covariance_matrix(prices_df)
        
        # Current portfolio metrics
        ef_current = EfficientFrontier(mu, S)
        ef_current.set_weights({t: w / room for t, w in current_weights.items() if t not in too_new})
        current_metrics = self._get_metrics(ef_current)
        
        if strategy == "max_sharpe":
            opt_weights, opt_metrics = self.optimize_max_sharpe(mu, S)
        elif strategy == "min_volatility":
            opt_weights, opt_metrics = self.optimize_min_volatility(mu, S)
        elif strategy == "efficient_return":
            # Target current return + 5% relative or somewhat reasonable
            current = current_metrics["expected_annual_return"]
            target = min(current + abs(current) * 0.10, mu.max() * 0.999)
            opt_weights, opt_metrics = self.optimize_efficient_return(mu, S, target)
        elif strategy == "efficient_risk":
            # Target current volatility - 10% relative
            _, lowest = self.optimize_min_volatility(mu, S)
            target = max(current_metrics["annual_volatility"] * 0.90, lowest["annual_volatility"] * 1.001)
            opt_weights, opt_metrics = self.optimize_efficient_risk(mu, S, target)
        elif strategy == "equal_weight":
            opt_weights, opt_metrics = self.optimize_equal_weight(mu, S)
        else:
            raise AppError(f"Invalid strategy: {strategy}")
            
        opt_weights = {t: w * room for t, w in opt_weights.items()} | too_new
        rebalancing_plan = self.generate_rebalancing_plan(current_weights, opt_weights)
        
        performance = {
            "return_improvement": opt_metrics["expected_annual_return"] - current_metrics["expected_annual_return"],
            "volatility_reduction": current_metrics["annual_volatility"] - opt_metrics["annual_volatility"],
            "sharpe_improvement": opt_metrics["sharpe_ratio"] - current_metrics["sharpe_ratio"]
        }
        
        return {
            "strategy": strategy,
            "excluded": sorted(too_new),
            "current_portfolio": {
                "weights": current_weights,
                "metrics": current_metrics
            },
            "optimized_portfolio": {
                "weights": opt_weights,
                "metrics": opt_metrics
            },
            "performance": performance,
            "recommendations": rebalancing_plan
        }
