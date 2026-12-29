from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session
from backend.models import Portfolio, Holding, Transaction
from backend.schemas import PortfolioCreate, PortfolioResponse, HoldingResponse, TransactionResponse
from backend.errors import AppError, NotFound
from backend.services.live import hub
from backend.services.market_data import clean_ticker, is_old, market_data

def day_change(holdings: list[Holding], recent: list[Transaction], prices: dict[str, dict]) -> float:
    """Gain or loss of the latest trading day. A stock bought that day counts from what was paid, not from the close before."""
    change = 0.0
    for ticker, price in prices.items():
        opened = datetime.fromisoformat(price["session_date"])
        today = [t for t in recent if t.ticker == ticker and t.transaction_date.replace(tzinfo=timezone.utc) >= opened]
        signed = [(1 if t.transaction_type == "BUY" else -1, t) for t in today]
        now = sum(h.quantity for h in holdings if h.ticker == ticker)
        before = now - sum(sign * t.quantity for sign, t in signed)
        spent = sum(sign * t.total_amount for sign, t in signed)
        change += price["current_price"] * now - price["previous_close"] * before - spent
    return change


class PaperTradingService:
    def _portfolio(self, db: Session, portfolio_id: int, lock: bool = False) -> Portfolio:
        """`lock` holds the row until commit, so two trades cannot spend the same cash."""
        query = db.query(Portfolio).filter(Portfolio.id == portfolio_id)
        portfolio = (query.with_for_update().populate_existing() if lock else query).first()
        if not portfolio:
            raise NotFound("Portfolio not found.")
        return portfolio

    def create_portfolio(self, db: Session, data: PortfolioCreate) -> dict:
        portfolio = Portfolio(
            name=data.name,
            description=data.description,
            initial_balance=data.initial_balance,
            current_balance=data.initial_balance
        )
        db.add(portfolio)
        db.commit()
        db.refresh(portfolio)
        return PortfolioResponse.model_validate(portfolio).model_dump()

    def list_portfolios(self, db: Session) -> list:
        portfolios = db.query(Portfolio).order_by(Portfolio.id).all()  # pages open the first one, and Postgres moves a row when it changes
        return [PortfolioResponse.model_validate(p).model_dump() for p in portfolios]

    def get_portfolio(self, db: Session, portfolio_id: int) -> dict:
        portfolio = self._portfolio(db, portfolio_id)
        return PortfolioResponse.model_validate(portfolio).model_dump()

    def delete_portfolio(self, db: Session, portfolio_id: int):
        portfolio = self._portfolio(db, portfolio_id)
        db.delete(portfolio)
        db.commit()

    @staticmethod
    def _rate_used(price: dict) -> dict:
        return {key: price[key] for key in ("current_price", "native_price", "native_currency", "exchange_rate")}

    def buy_stock(self, db: Session, portfolio_id: int, ticker: str, quantity: float) -> dict:
        self._portfolio(db, portfolio_id)
        ticker = clean_ticker(ticker)
        price = hub.freshest(market_data.get_stock_price(ticker), ticker)
        current_price = price["current_price"]
        try:
            company_name = market_data.get_company_profile(ticker)["company_name"]
        except AppError:
            company_name = ticker

        total_cost = current_price * quantity
        portfolio = self._portfolio(db, portfolio_id, lock=True)
        if portfolio.current_balance < total_cost:
            raise AppError(f"Not enough cash: this costs ${total_cost:,.2f} and you have ${portfolio.current_balance:,.2f}.")
            
        # Deduct cash balance
        portfolio.current_balance -= total_cost
        
        # Create Transaction record
        transaction = Transaction(
            portfolio_id=portfolio.id,
            ticker=ticker,
            company_name=company_name,
            transaction_type="BUY",
            quantity=quantity,
            price=current_price,
            total_amount=total_cost
        )
        db.add(transaction)
        
        # Update or Create Holding
        holding = db.query(Holding).filter(Holding.portfolio_id == portfolio.id, Holding.ticker == ticker).first()
        if holding:
            new_quantity = holding.quantity + quantity
            new_invested = holding.invested_amount + total_cost
            holding.average_buy_price = new_invested / new_quantity
            holding.quantity = new_quantity
            holding.invested_amount = new_invested
            holding.current_price = current_price
            holding.market_value = current_price * new_quantity
        else:
            holding = Holding(
                portfolio_id=portfolio.id,
                ticker=ticker,
                company_name=company_name,
                quantity=quantity,
                average_buy_price=current_price,
                current_price=current_price,
                invested_amount=total_cost,
                market_value=total_cost
            )
            db.add(holding)
            
        db.commit()
        
        return {
            "transaction_id": transaction.id,
            "total_cost": total_cost,
            **self._rate_used(price),
            "remaining_balance": portfolio.current_balance
        }

    def sell_stock(self, db: Session, portfolio_id: int, ticker: str, quantity: float) -> dict:
        self._portfolio(db, portfolio_id)
        ticker = clean_ticker(ticker)
        price = hub.freshest(market_data.get_stock_price(ticker), ticker)
        current_price = price["current_price"]

        portfolio = self._portfolio(db, portfolio_id, lock=True)
        holding = db.query(Holding).filter(Holding.portfolio_id == portfolio.id, Holding.ticker == ticker).first()
        held = holding.quantity if holding else 0
        if holding and abs(held - quantity) < 1e-9:  # 0.7 + 0.1 is stored as 0.7999999999999999
            quantity = held
        if held < quantity:
            raise AppError(f"You hold {held:,.10g} of {ticker}, so you cannot sell {quantity:,.10g}.")
            
        total_revenue = current_price * quantity
        
        # Add to cash balance
        portfolio.current_balance += total_revenue
        
        # Create Transaction record
        transaction = Transaction(
            portfolio_id=portfolio.id,
            ticker=ticker,
            company_name=holding.company_name,
            transaction_type="SELL",
            quantity=quantity,
            price=current_price,
            total_amount=total_revenue
        )
        db.add(transaction)
        
        # Update holding
        holding.quantity -= quantity
        holding.invested_amount -= (holding.average_buy_price * quantity)
        holding.current_price = current_price
        holding.market_value = current_price * holding.quantity
        
        if holding.quantity < 1e-9: # floating point leftovers
            db.delete(holding)
            
        db.commit()
        
        return {
            "transaction_id": transaction.id,
            "total_revenue": total_revenue,
            **self._rate_used(price),
            "new_balance": portfolio.current_balance
        }

    def get_holdings(self, db: Session, portfolio_id: int) -> list:
        self._portfolio(db, portfolio_id)
        holdings = db.query(Holding).filter(Holding.portfolio_id == portfolio_id).all()
        prices = market_data.get_prices([h.ticker for h in holdings])
        result = []
        for holding in holdings:
            item = HoldingResponse.model_validate(holding).model_dump()
            if holding.ticker in prices:
                item["current_price"] = prices[holding.ticker]["current_price"]
                item["market_value"] = item["current_price"] * holding.quantity
            result.append(item)
        return result

    def get_transaction_history(self, db: Session, portfolio_id: int) -> list:
        self._portfolio(db, portfolio_id)
        transactions = db.query(Transaction).filter(Transaction.portfolio_id == portfolio_id).order_by(Transaction.transaction_date.desc()).all()
        return [TransactionResponse.model_validate(t).model_dump() for t in transactions]

    def calculate_portfolio_performance(self, db: Session, portfolio_id: int) -> dict:
        portfolio = self._portfolio(db, portfolio_id)
            
        holdings = db.query(Holding).filter(Holding.portfolio_id == portfolio_id).all()
        
        total_market_value = 0.0
        total_invested = 0.0
        allocation = []
        
        # Long enough to reach the last trading day over any holiday, and to include stocks sold completely since.
        recent = db.query(Transaction).filter(
            Transaction.portfolio_id == portfolio_id, Transaction.transaction_date >= datetime.now(timezone.utc) - timedelta(days=14)
        ).all()
        prices = market_data.get_prices([h.ticker for h in holdings] + [t.ticker for t in recent], wait=False)
        change = day_change(holdings, recent, prices)

        for holding in holdings:
            price = prices.get(holding.ticker)
            current_price = price["current_price"] if price else holding.current_price
            market_value = current_price * holding.quantity
            total_market_value += market_value
            total_invested += holding.invested_amount
            
            allocation.append({
                "ticker": holding.ticker,
                "company": holding.company_name,
                "quantity": holding.quantity,
                "average_buy_price": holding.average_buy_price,
                "current_price": current_price,
                "invested_amount": holding.invested_amount,
                "market_value": market_value,
                "day_change_pct": price["day_change_pct"] if price else None,
                "exchange_rate": price["exchange_rate"] if price else None,
                "price_time": datetime.fromisoformat(price["as_of"]).timestamp() if price else None,
                "session_end": datetime.fromisoformat(price["session_date"]).timestamp() + 86400 if price else None,
                "profit_loss": market_value - holding.invested_amount,
                "return_pct": ((market_value - holding.invested_amount) / holding.invested_amount * 100) if holding.invested_amount > 0 else 0
            })
            
        current_value = portfolio.current_balance + total_market_value
        total_profit_loss = current_value - portfolio.initial_balance
        
        for item in allocation:
            item["weight_pct"] = (item["market_value"] / total_market_value * 100) if total_market_value > 0 else 0

        return {
            "portfolio_id": portfolio.id,
            "name": portfolio.name,
            "cash_balance": portfolio.current_balance,
            "total_invested": total_invested,
            "total_market_value": total_market_value,
            "current_portfolio_value": current_value,
            "total_profit_loss": total_profit_loss,
            "total_return_pct": (total_profit_loss / portfolio.initial_balance) * 100 if portfolio.initial_balance > 0 else 0,
            "day_change": change,
            "day_change_pct": change / (current_value - change) * 100 if current_value != change else 0,
            "number_of_holdings": len(holdings),
            "refreshing": any(h.ticker not in prices for h in holdings) or any(map(is_old, prices.values())),  # ask again shortly
            "diversification": allocation
        }
