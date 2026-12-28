import os
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    # Database (Postgres in production, a local SQLite file otherwise)
    DATABASE_URL: str = "sqlite:///./finora.db"

    # Optional: an in-process cache is used when Redis is unset or unreachable
    REDIS_URL: str | None = None

    # Optional: vectors are stored in backend/data/qdrant when unset
    QDRANT_URL: str | None = None
    QDRANT_API_KEY: str | None = None

    # OpenRouter serves every LLM call
    OPENROUTER_API_KEY: str | None = None
    LLM_MODEL: str = "deepseek/deepseek-v4.1-flash"
    LLM_FALLBACK_MODEL: str = "nvidia/nemotron-3.5-super-vl:free"
    DECISION_MODEL: str = "typesafe/jev-1.16"

    # Local embedding and reranking models
    EMBEDDING_MODEL: str = "sentence-transformers/all-MiniLM-L6-v2"
    RERANKER_MODEL: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"

    # The SEC asks automated clients to identify themselves, e.g. "Your Name you@example.com"
    SEC_USER_AGENT: str | None = None

    CORS_ORIGINS: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]

    model_config = SettingsConfigDict(
        env_file=os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"),
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore"
    )

settings = Settings()
