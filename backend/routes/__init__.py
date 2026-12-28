from typing import Any


def ok(data: Any = None, message: str = "") -> dict:
    """The response shape the frontend expects. Failures are raised as AppError and shaped in main.py."""
    return {"success": True, "message": message, "data": data}
