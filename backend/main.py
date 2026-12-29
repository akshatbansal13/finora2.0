import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from .config import settings
from .database import engine, migrate
from .errors import AppError
from .rag.embeddings import warm_up
from .routes import analysis, documents, market, portfolio, trading, watchlist
from .services.live import hub


@asynccontextmanager
async def lifespan(app: FastAPI):
    migrate()
    threading.Thread(target=warm_up, daemon=True).start()
    yield
    await hub.stop()


app = FastAPI(
    title="Finora API",
    description="Backend for Finora AI-powered investment research platform",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)
for module in (documents, market, portfolio, trading, analysis, watchlist):
    app.include_router(module.router)
app.include_router(market.stream)


def _failure(status: int, message: str) -> JSONResponse:
    return JSONResponse({"success": False, "message": message, "detail": message, "data": None}, status)


@app.exception_handler(AppError)
def show_error(_: Request, error: AppError) -> JSONResponse:
    return _failure(error.status, str(error))


@app.exception_handler(OperationalError)
def show_database_down(_: Request, error: OperationalError) -> JSONResponse:
    print(f"Database error: {type(error.orig).__name__}")
    return _failure(503, "The database did not respond. Try again shortly.")


@app.exception_handler(RequestValidationError)
def show_invalid(_: Request, error: RequestValidationError) -> JSONResponse:
    first = error.errors()[0]
    return _failure(422, f"{first['loc'][-1]}: {first['msg']}")


@app.get("/")
def read_root() -> dict:
    """Returns a welcome message."""
    return {"message": "Welcome to Finora by AKSHAT BANSAL"}


@app.get("/health")
def health() -> dict:
    """What is configured and working, for the settings page. Never includes a key or address."""
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        database = True
    except Exception:
        database = False
    return {"success": True, "message": "", "data": {
        "database": database,
        "database_kind": engine.dialect.name,
        "ai_key": bool(settings.OPENROUTER_API_KEY),
        "ai_model": settings.LLM_MODEL,
        "embedding_model": settings.EMBEDDING_MODEL,
        "sec_import": bool(settings.SEC_USER_AGENT),
        "live_prices": hub.upstream_ok,
    }}
