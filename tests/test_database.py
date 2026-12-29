import socket

import httpx

from backend import database


def test_public_dns_is_used_only_when_local_dns_fails(monkeypatch):
    def refuse(*_):
        raise socket.gaierror
    answer = {"Answer": [{"type": 5, "data": "alias.example."}, {"type": 1, "data": "192.0.2.7"}]}
    monkeypatch.setattr(httpx, "get", lambda *_, **__: httpx.Response(200, json=answer))

    monkeypatch.setattr(socket, "getaddrinfo", lambda *_: [])
    assert database.public_address("db.example") is None
    monkeypatch.setattr(socket, "getaddrinfo", refuse)
    assert database.public_address("db.example") == "192.0.2.7"

    def offline(*_, **__):
        raise httpx.ConnectError("offline")
    monkeypatch.setattr(httpx, "get", offline)
    assert database.public_address("db.example") is None


def test_a_found_address_is_remembered_until_it_stops_working(monkeypatch):
    class Refused(Exception):
        pass

    class Dialect:
        class dbapi:
            OperationalError = Refused
        moved = False

        @classmethod
        def connect(cls, host, hostaddr):
            if cls.moved:
                raise Refused
            return f"connected to {hostaddr}"

    lookups = []
    monkeypatch.setattr(database, "public_address", lambda host: lookups.append(host) or f"192.0.2.{len(lookups)}")
    monkeypatch.setattr(database, "_addresses", {})
    params = {"host": "db.example"}
    assert database.connect_by_address(Dialect, (), params) is None and params["hostaddr"] == "192.0.2.1"
    assert database.connect_by_address(Dialect, (), {"host": "db.example"}) == "connected to 192.0.2.1"
    assert len(lookups) == 1
    Dialect.moved = True
    params = {"host": "db.example"}
    assert database.connect_by_address(Dialect, (), params) is None and params["hostaddr"] == "192.0.2.2"
