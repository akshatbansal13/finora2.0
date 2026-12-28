import pytest
from starlette.websockets import WebSocketDisconnect

from backend.services import live


def test_live_prices_and_watchlist(client, monkeypatch):
    async def no_upstream(self):
        pass
    monkeypatch.setattr(live.LiveHub, "_stream", no_upstream)
    with client.websocket_connect("/ws/market", headers={"origin": "http://localhost:3000"}) as socket:
        socket.send_json({"subscribe": ["INFY.NS", "NOPE", "<script>", 5]})
        snapshot = socket.receive_json()
        tick, = snapshot["ticks"]
        assert (tick["price"], tick["price_usd"], tick["currency"]) == (1000, 10, "INR")
        assert snapshot["live"] is False and tick["live"] is False  # polled prices are never labelled live
        live.hub._update("INFY.NS", 1010, 2.0, "INR", 0.01, "OPEN", True)
        while (message := socket.receive_json())["ticks"][0]["price"] != 1010:
            pass
        assert message["type"] == "ticks"


def test_other_websites_cannot_open_the_stream(client):
    with pytest.raises(WebSocketDisconnect), client.websocket_connect("/ws/market", headers={"origin": "https://evil.example"}):
        pass


def test_watchlist(client):
    assert client.post("/watchlist/aapl").status_code == 200
    assert client.post("/watchlist/AAPL").status_code == 200  # adding twice is harmless
    assert client.post("/watchlist/NOPE").status_code == 404
    client.put("/watchlist/AAPL", json={"alert_above": 120})
    assert client.get("/watchlist/").json()["data"] == [{"ticker": "AAPL", "alert_above": 120, "alert_below": None}]
    client.delete("/watchlist/AAPL")
    assert client.get("/watchlist/").json()["data"] == []


def test_migration_adopts_a_database_made_by_the_old_version(tmp_path):
    """The old app used create_all(), so its tables exist without any migration history."""
    import subprocess, sys, os
    path = (tmp_path / "old.db").as_posix()
    script = """
import sqlalchemy as sa
from backend.database import engine, migrate
from alembic.migration import MigrationContext
from alembic.autogenerate import compare_metadata
import backend.models as m
with engine.begin() as c:
    for sql in ("create table portfolios (id integer primary key, name varchar(255) not null, description text, initial_balance float not null, current_balance float not null, created_at datetime not null)",
                "create table uploaded_documents (id integer primary key, filename varchar(255) not null, company varchar(255) not null, report_type varchar(100) not null, upload_date datetime not null, file_path varchar(500) not null, processed boolean not null)",
                "create table generated_reports (id integer primary key, company varchar(255) not null, recommendation text not null, report_content text not null, generated_at datetime not null)",
                "insert into portfolios values (1, 'Kept', null, 5, 5, '2026-01-01')"):
        c.execute(sa.text(sql))
migrate(); migrate()
with engine.connect() as c:
    assert c.execute(sa.text("select name from portfolios")).scalar() == "Kept"
    assert "ticker" in {x["name"] for x in sa.inspect(c).get_columns("uploaded_documents")}
"""
    env = os.environ | {"DATABASE_URL": f"sqlite:///{path}"}
    result = subprocess.run([sys.executable, "-c", script], env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr[-1500:]


def test_migrations_match_the_models(client):
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext
    from backend.database import Base, engine
    with engine.connect() as connection:
        assert compare_metadata(MigrationContext.configure(connection), Base.metadata) == []
