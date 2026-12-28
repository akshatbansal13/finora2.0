"""Errors whose message is safe and useful to show the user. main.py turns them into HTTP responses."""


class AppError(Exception):
    status = 400


class NotFound(AppError):
    status = 404


class Unavailable(AppError):
    status = 503
