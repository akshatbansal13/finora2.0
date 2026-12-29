import socket
from pathlib import Path
import httpx
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker, declarative_base
from .config import settings

is_sqlite = settings.DATABASE_URL.startswith("sqlite")
# A dropped cloud connection should fail or reconnect, not hang the request.
engine = create_engine(
    settings.DATABASE_URL,
    pool_pre_ping=True,
    connect_args={"check_same_thread": False} if is_sqlite else {"connect_timeout": 10},
)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _enforce_foreign_keys(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")

def public_address(host: str) -> str | None:
    """The host's address from public DNS, only when this network's own DNS cannot find it.

    Some internet providers refuse to look up neon.tech, which makes a healthy database look gone.
    """
    try:
        socket.getaddrinfo(host, None)
        return None
    except socket.gaierror:
        pass
    try:
        reply = httpx.get("https://cloudflare-dns.com/dns-query", params={"name": host, "type": "A"},
                          headers={"accept": "application/dns-json"}, timeout=5)
        return next((a["data"] for a in reply.json().get("Answer", []) if a["type"] == 1), None)
    except (httpx.HTTPError, ValueError):
        return None  # the connection then fails with its usual error

_addresses: dict[str, str] = {}

def connect_by_address(dialect, args, params):
    """Connect to the address that worked last time. A network that refuses the name takes up to 10 seconds to say so."""
    host = params.get("host")
    if address := _addresses.get(host):
        try:
            return dialect.connect(*args, **params, hostaddr=address)
        except dialect.dbapi.OperationalError:
            _addresses.pop(host, None)  # cloud databases change address, so look again
    if host and (address := public_address(host)):
        params["hostaddr"] = _addresses[host] = address
    return None  # SQLAlchemy then connects with these params

if not is_sqlite:
    @event.listens_for(engine, "do_connect")
    def _find_host(dialect, _record, args, params):
        return connect_by_address(dialect, args, params)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def migrate():
    """Bring the database up to the latest schema."""
    config = Config()
    config.set_main_option("script_location", str(Path(__file__).parent / "migrations"))
    command.upgrade(config, "head")
