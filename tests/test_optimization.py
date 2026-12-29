import numpy as np
import pandas as pd
import pytest

from backend.services.optimization import PortfolioOptimizationService


def test_max_sharpe_has_the_best_ratio():
    noise = np.random.default_rng(3).normal([0.0015, 0.0006, 0.0002], [0.02, 0.01, 0.006], (250, 3))
    prices = pd.DataFrame(100 * np.exp(noise.cumsum(axis=0)), columns=["A", "B", "C"])
    service = PortfolioOptimizationService()
    mu, S = service.calculate_expected_returns(prices), service.calculate_covariance_matrix(prices)
    _, best = service.optimize_max_sharpe(mu, S)
    assert best["sharpe_ratio"] == pytest.approx(best["expected_annual_return"] / best["annual_volatility"])
    for risk in (0.12, 0.15, 0.2, 0.25):
        assert best["sharpe_ratio"] >= service.optimize_efficient_risk(mu, S, risk)[1]["sharpe_ratio"] - 1e-4
