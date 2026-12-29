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
