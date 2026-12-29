from datetime import datetime, timezone
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator

# Portfolio Schemas
class PortfolioBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None

class PortfolioCreate(PortfolioBase):
    initial_balance: float = Field(default=100000.0, gt=0, le=1e12, allow_inf_nan=False)

class PortfolioUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None

class PortfolioResponse(PortfolioBase):
    id: int
    initial_balance: float
    current_balance: float
    created_at: datetime
    
    model_config = ConfigDict(from_attributes=True)


# Holding Schemas
class HoldingBase(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=20)
    company_name: str
    quantity: float = Field(..., gt=0)
    average_buy_price: float = Field(..., gt=0)
    current_price: float = Field(..., gt=0)

class HoldingResponse(HoldingBase):
    id: int
    portfolio_id: int
    invested_amount: float
    market_value: float
    created_at: datetime
    
    model_config = ConfigDict(from_attributes=True)


# Transaction Schemas
class TransactionBase(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=20)
    company_name: str
    transaction_type: str
    quantity: float = Field(..., gt=0)
    price: float = Field(..., gt=0)

    @field_validator('transaction_type')
    def validate_type(cls, v):
        v = v.upper()
        if v not in ('BUY', 'SELL'):
            raise ValueError('Transaction type must be BUY or SELL')
        return v

class TransactionResponse(TransactionBase):
    id: int
    portfolio_id: int
    total_amount: float
    transaction_date: datetime

    @field_validator('transaction_date')
    def stored_in_utc(cls, v):
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)  # without this a browser reads it as local time
    
    model_config = ConfigDict(from_attributes=True)
