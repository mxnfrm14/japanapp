"""Normalized API errors: `{detail: str, code: str, ...}` (see the 2026-11-30 auth contracts)."""

import logging
import math
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

logger = logging.getLogger(__name__)

DEFAULT_RETRY_AFTER = 60


class ApiError(HTTPException):
    """HTTPException carrying a machine-readable `code` (and optional extra top-level fields)."""

    def __init__(
        self,
        status_code: int,
        detail: str,
        code: str,
        headers: Optional[dict[str, str]] = None,
        **extra: Any,
    ) -> None:
        super().__init__(status_code=status_code, detail=detail, headers=headers)
        self.code = code
        self.extra = extra

    def body(self) -> dict[str, Any]:
        return {"detail": self.detail, "code": self.code, **self.extra}


def rate_limited_body(retry_after: int) -> dict[str, Any]:
    return {
        "detail": f"Too many requests, retry in {retry_after} s",
        "code": "rate_limited",
        "retry_after": retry_after,
    }


def normalize_retry_after(value: Any, default: int = DEFAULT_RETRY_AFTER) -> int:
    """Return an integer number of seconds >= 1."""
    try:
        seconds = math.ceil(float(value))
    except (TypeError, ValueError):
        return default
    return max(1, seconds)


def rate_limited_response(retry_after: int) -> JSONResponse:
    retry_after = normalize_retry_after(retry_after)
    return JSONResponse(
        status_code=429,
        content=rate_limited_body(retry_after),
        headers={"Retry-After": str(retry_after)},
    )


def raise_rate_limited(retry_after: Any = DEFAULT_RETRY_AFTER) -> None:
    """Raise the normalized 429 (body + Retry-After header)."""
    seconds = normalize_retry_after(retry_after)
    body = rate_limited_body(seconds)
    raise ApiError(
        429,
        body["detail"],
        body["code"],
        headers={"Retry-After": str(seconds)},
        retry_after=seconds,
    )


_BODY_LOCATIONS = ("body", "query", "path", "header", "cookie")


def _friendly_message(field: str, error: dict[str, Any]) -> str:
    error_type = error.get("type", "")
    ctx = error.get("ctx") or {}
    label = field.split(".")[-1].capitalize() if field else "Value"

    if field == "email" and error_type in ("value_error", "string_type", "string_too_short"):
        return "Enter a valid email address"
    if error_type == "string_too_short":
        min_length = ctx.get("min_length")
        if field == "password" and min_length:
            return f"Password must be at least {min_length} characters"
        if min_length == 1:
            return f"{label} is required"
        return f"{label} must be at least {min_length} characters"
    if error_type == "string_too_long":
        max_length = ctx.get("max_length")
        return f"{label} must be at most {max_length} characters"
    if error_type == "missing":
        return f"{label} is required"
    if error_type == "string_type":
        return f"{label} must be a string"
    message = str(error.get("msg", "Invalid value"))
    return message.removeprefix("Value error, ")


def build_validation_errors(exc: RequestValidationError) -> list[dict[str, str]]:
    errors = []
    for error in exc.errors():
        field = ".".join(str(part) for part in error.get("loc", ()) if part not in _BODY_LOCATIONS)
        errors.append(
            {
                "field": field,
                "message": _friendly_message(field, error),
                "type": str(error.get("type", "value_error")),
            }
        )
    return errors


async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    # Never echo `input` / `ctx`: they may contain the submitted password.
    errors = build_validation_errors(exc)
    detail = "; ".join(f"{e['field']}: {e['message']}" if e["field"] else e["message"] for e in errors)
    if len(errors) == 1:
        detail = errors[0]["message"]
    return JSONResponse(
        status_code=422,
        content={"detail": detail, "code": "validation_error", "errors": errors},
    )


async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content=exc.body(), headers=exc.headers)


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(ApiError, api_error_handler)
