"""JSON cache backed by Redis, or by this process's memory when Redis is unset or unreachable."""
import json
import time
from typing import Any
import redis
from backend.config import settings

_memory: dict[str, tuple[float, str]] = {}
_redis = redis.Redis.from_url(
    settings.REDIS_URL, decode_responses=True, socket_connect_timeout=2, socket_timeout=2
) if settings.REDIS_URL else None
_redis_retry_at = 0.0


def _use_redis(operation):
    """Run a Redis operation. After a failure Redis is left alone for a minute, so an outage costs one timeout."""
    global _redis_retry_at
    if _redis is None or time.monotonic() < _redis_retry_at:
        return False, None
    try:
        return True, operation(_redis)
    except redis.RedisError as e:
        print(f"Redis unavailable, using memory: {type(e).__name__}")
        _redis_retry_at = time.monotonic() + 60
        return False, None


def get(key: str) -> Any:
    ok, data = _use_redis(lambda r: r.get(key))
    if not ok:
        expires, data = _memory.get(key, (0, None))
        if expires < time.monotonic():
            data = None
    return json.loads(data) if data else None


def put(key: str, value: Any, ttl: int) -> None:
    data = json.dumps(value)
    ok, _ = _use_redis(lambda r: r.setex(key, ttl, data))
    if not ok:
        if len(_memory) > 2000:
            _memory.clear()
        _memory[key] = (time.monotonic() + ttl, data)
