"""Rate limiting (slowapi + limits), see 2026-11-30-rate-limit-backend-contract.md.

The table in section 2 of that contract is the source of truth; it is mirrored in `BUCKETS` below.

How it is wired:
- `limiter` (slowapi `Limiter`) owns the storage (memory:// or Redis) and applies the default limit
  (120/minute per client IP, per route) through `SlowAPIMiddleware`. `/health` is exempt, and
  CORS preflights never reach the limiter.
- Named buckets (`BUCKETS`) are enforced explicitly with the helpers below, so that several limits can be
  combined, keys can be an e-mail or a user id, and the 429 always has the normalized shape. Use them as
  route dependencies (`Depends(ip_limit("auth_signup"))`) or by calling `enforce(...)` inside a route when the
  key comes from the body.
- If the storage is unreachable the request is let through (fail open) and an error is logged.
"""

import hashlib
import logging
import math
import time
from typing import Iterable

from fastapi import Depends, Request
from limits import RateLimitItem, parse_many
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from starlette.responses import Response

from app.config import settings
from app.errors import raise_rate_limited, rate_limited_response

logger = logging.getLogger(__name__)

# name -> limits (all of them apply, the longest wait among the exceeded ones is reported).
BUCKETS: dict[str, list[RateLimitItem]] = {
    name: parse_many(spec)
    for name, spec in {
        # POST /auth/login: IP limits here, per-email limit in `auth_login_email`
        "auth_login_ip": "5/minute;20/hour",
        "auth_login_email": "10/hour",
        "auth_signup": "3/hour",
        "auth_refresh": "30/minute",
        # POST /auth/forgot-password: both buckets apply (IP and normalized e-mail)
        "auth_forgot_ip": "3/hour",
        "auth_forgot_email": "3/hour",
        "auth_reset": "10/hour",
        "auth_verify_email": "10/hour",
        # POST /auth/change-password: keyed by user id, only FAILED current-password checks count
        "auth_change_password": "5/hour",
        # DELETE /auth/account: keyed by user id, only FAILED password checks count
        "auth_delete_account": "5/hour",
        # GET /auth/oauth/{provider} and POST /auth/oauth/exchange share this one bucket (IP)
        "auth_oauth": "10/minute",
        # /ai/* and POST /diary/correct share one bucket per user id
        "ai": "20/minute",
    }.items()
}

limiter = Limiter(
    key_func=get_remote_address,  # request.client.host, rewritten by uvicorn --proxy-headers
    default_limits=[settings.rate_limit_default],
    storage_uri=settings.rate_limit_storage_uri,
    strategy="moving-window",
    enabled=settings.rate_limit_enabled,
    headers_enabled=False,
    swallow_errors=True,  # fail open if the storage is down
    in_memory_fallback_enabled=True,
)


def client_ip(request: Request) -> str:
    return get_remote_address(request)


def normalize_email(email: str) -> str:
    return email.strip().lower()


def hashed_key(value: str) -> str:
    """Keys that contain personal data (e-mails) are hashed before reaching the storage."""
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _wait_seconds(item: RateLimitItem, bucket: str, key: str) -> int:
    stats = limiter.limiter.get_window_stats(item, bucket, key)
    return max(1, math.ceil(stats[0] - time.time()))


def _exceeded_waits(checks: Iterable[tuple[str, str]], consume: bool) -> list[int]:
    waits: list[int] = []
    for bucket, key in checks:
        for item in BUCKETS[bucket]:
            allowed = (
                limiter.limiter.hit(item, bucket, key) if consume else limiter.limiter.test(item, bucket, key)
            )
            if not allowed:
                logger.warning("rate limit %s exceeded (bucket=%s)", item, bucket)
                waits.append(_wait_seconds(item, bucket, key))
    return waits


def _run(checks: Iterable[tuple[str, str]], consume: bool) -> None:
    if not limiter.enabled:
        return
    try:
        waits = _exceeded_waits(checks, consume)
    except Exception:
        logger.exception("Rate limit storage error, letting the request through")
        return
    if waits:
        raise_rate_limited(max(waits))


def enforce(*checks: tuple[str, str]) -> None:
    """Count one hit on every (bucket, key) and raise the normalized 429 if any limit is exceeded."""
    _run(checks, consume=True)


def ensure_not_limited(*checks: tuple[str, str]) -> None:
    """Raise the 429 if a bucket is already full, without counting this request."""
    _run(checks, consume=False)


def record_failure(bucket: str, key: str) -> None:
    """Count one hit without checking (e.g. a failed current-password check)."""
    if not limiter.enabled:
        return
    try:
        for item in BUCKETS[bucket]:
            limiter.limiter.hit(item, bucket, key)
    except Exception:
        logger.exception("Rate limit storage error while recording a failure")


# ---------------------------------------------------------------------------
# Route dependencies
# ---------------------------------------------------------------------------

def ip_limit(*buckets: str):
    """Dependency factory: count the request against `buckets`, keyed by client IP.

    Runs before the body is validated, so malformed requests count too.
    """

    def dependency(request: Request) -> None:
        ip = client_ip(request)
        enforce(*((bucket, ip) for bucket in buckets))

    return dependency


def enforce_email(bucket: str, email: str) -> None:
    """Per-e-mail limit, to call inside a route once the body is parsed (counts unknown e-mails too)."""
    enforce((bucket, hashed_key(normalize_email(email))))


def enforce_login(request: Request, email: str) -> None:
    """Login: IP limits and per-email limit evaluated together (longest wait wins)."""
    enforce(
        ("auth_login_ip", client_ip(request)),
        ("auth_login_email", hashed_key(normalize_email(email))),
    )


def _user_or_ip_key(request: Request) -> str:
    user_id = getattr(request.state, "auth_user_id", None)
    return f"user:{user_id}" if user_id else f"ip:{client_ip(request)}"


def user_limit(bucket: str, auth_dependency):
    """Dependency factory: count against `bucket`, keyed by the authenticated user id.

    `auth_dependency` (get_auth_token / get_current_user) runs first and stores the user id on
    `request.state.auth_user_id`; FastAPI caches it, so Supabase is not called twice. If no id is
    available the key falls back to the client IP.
    """

    def dependency(request: Request, _auth=Depends(auth_dependency)) -> None:
        enforce((bucket, _user_or_ip_key(request)))

    return dependency


def user_key(request: Request) -> str:
    """Key to use with `ensure_not_limited` / `record_failure` for per-user buckets."""
    return _user_or_ip_key(request)


# ---------------------------------------------------------------------------
# Handler for limits raised by slowapi itself (default limit applied by the middleware)
# ---------------------------------------------------------------------------

def slowapi_exceeded_handler(request: Request, exc: RateLimitExceeded) -> Response:
    # Must stay synchronous: SlowAPIMiddleware falls back to its own handler for coroutines.
    retry_after = 60
    try:
        item, args = request.state.view_rate_limit
        stats = limiter.limiter.get_window_stats(item, *args)
        retry_after = max(1, math.ceil(stats[0] - time.time()))
    except Exception:
        logger.warning("Could not compute Retry-After for the default limit")
    return rate_limited_response(retry_after)
