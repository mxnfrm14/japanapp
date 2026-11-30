"""Auth service helpers for JapanApp FastAPI Backend."""

import logging
from typing import Any

import httpx
from fastapi import HTTPException, status

from app.config import settings
from app.errors import ApiError, normalize_retry_after, raise_rate_limited
from app.services.profile import fetch_profile
from app.services.services import supabase_auth_request

logger = logging.getLogger(__name__)

RATE_LIMIT_ERROR_CODES = {"over_request_rate_limit", "over_email_send_rate_limit"}
EMAIL_NOT_CONFIRMED_DETAIL = "Email not confirmed. Check your inbox for the confirmation link."


def _error_fields(response) -> tuple[str, str | None]:
	"""Return (message, supabase error_code) from a Supabase error response."""
	try:
		body = response.json()
	except Exception:
		return "Request failed", None
	if not isinstance(body, dict):
		return "Request failed", None
	message = body.get("error_description") or body.get("msg") or body.get("message") or body.get("error")
	error_code = body.get("error_code")
	if not isinstance(message, str) or not message:
		message = "Request failed"
	if not isinstance(error_code, str) or not error_code:
		error_code = None
	return message, error_code


def _get_error_detail(response) -> str:
	return _error_fields(response)[0]


def _is_rate_limited(response, error_code: str | None) -> bool:
	return response.status_code == 429 or error_code in RATE_LIMIT_ERROR_CODES


def _retry_after_from(response) -> int:
	try:
		return normalize_retry_after(response.headers.get("Retry-After"))
	except Exception:
		return normalize_retry_after(None)


def raise_for_supabase_error(response, unavailable_detail: str = "Authentication service unavailable") -> None:
	"""Translate a Supabase error response (>= 400) into the normalized ApiError. Always raises."""
	message, error_code = _error_fields(response)

	if _is_rate_limited(response, error_code):
		logger.warning("Supabase rate limit hit (status=%s, code=%s)", response.status_code, error_code)
		raise_rate_limited(_retry_after_from(response))

	if response.status_code >= 500:
		raise ApiError(status.HTTP_503_SERVICE_UNAVAILABLE, unavailable_detail, "auth_unavailable")

	if error_code == "email_not_confirmed":
		raise ApiError(status.HTTP_400_BAD_REQUEST, EMAIL_NOT_CONFIRMED_DETAIL, "email_not_confirmed")
	if error_code == "invalid_credentials":
		raise ApiError(status.HTTP_400_BAD_REQUEST, "Invalid login credentials", "invalid_credentials")
	if error_code == "weak_password":
		raise ApiError(response.status_code, message, "weak_password")

	raise ApiError(response.status_code, message, error_code or "request_failed")


def _unavailable(detail: str = "Authentication service unavailable") -> ApiError:
	return ApiError(status.HTTP_503_SERVICE_UNAVAILABLE, detail, "auth_unavailable")


def login_with_email(email: str, password: str) -> dict[str, Any]:
	try:
		response = supabase_auth_request(
			"POST",
			"/auth/v1/token?grant_type=password",
			payload={"email": email.strip().lower(), "password": password},
		)
	except httpx.RequestError:
		raise _unavailable() from None

	if response.status_code >= 400:
		raise_for_supabase_error(response)

	data = response.json()
	return {"session": data, "user": data.get("user")}


def refresh_session(refresh_token: str) -> dict[str, Any]:
	try:
		response = supabase_auth_request(
			"POST",
			"/auth/v1/token?grant_type=refresh_token",
			payload={"refresh_token": refresh_token},
		)
	except httpx.RequestError:
		raise _unavailable("Session renewal unavailable") from None

	if response.status_code >= 400:
		_, error_code = _error_fields(response)
		if _is_rate_limited(response, error_code):
			# Not an expired session: the frontend must not clear auth on this.
			logger.warning("Supabase rate limit hit on refresh (status=%s)", response.status_code)
			raise_rate_limited(_retry_after_from(response))
		if response.status_code in (400, 401, 403):
			raise ApiError(
				status.HTTP_401_UNAUTHORIZED, "Session expired. Please sign in again.", "session_expired"
			)
		raise _unavailable("Session renewal unavailable")

	data = response.json()
	return {"session": data, "user": data.get("user")}


def _unconfirmed_user(email: str, user: dict[str, Any] | None = None) -> dict[str, Any]:
	# Always the same trimmed shape, so a registered e-mail is indistinguishable from a new one.
	return {"id": (user or {}).get("id"), "email": email, "confirmed_at": None}


def signup_with_email(email: str, password: str) -> dict[str, Any]:
	"""Public Supabase signup: sends the confirmation e-mail, applies Supabase rate limits."""
	email = email.strip().lower()
	try:
		response = supabase_auth_request(
			"POST",
			"/auth/v1/signup",
			payload={"email": email, "password": password},
			params={"redirect_to": f"{settings.frontend_url.rstrip('/')}/verify-email"},
		)
	except httpx.RequestError:
		raise _unavailable() from None

	if response.status_code >= 400:
		_, error_code = _error_fields(response)
		if error_code in ("user_already_exists", "email_exists"):
			# Anti-enumeration: same answer as a brand new signup.
			return {"user": _unconfirmed_user(email), "session": None, "confirmation_required": True}
		raise_for_supabase_error(response)

	data = response.json()
	if isinstance(data, dict) and data.get("access_token"):
		# "Confirm email" is OFF on the project: Supabase returned a session.
		user = data.get("user") or {}
		return {
			"user": {"id": user.get("id"), "email": user.get("email", email)},
			"session": data,
			"confirmation_required": False,
		}

	user = data.get("user") if isinstance(data, dict) and isinstance(data.get("user"), dict) else data
	return {
		"user": _unconfirmed_user(email, user if isinstance(user, dict) else None),
		"session": None,
		"confirmation_required": True,
	}


def verify_email_token(token_hash: str) -> dict[str, Any]:
	"""Consume the signup confirmation `token_hash` (never logged) and return a session."""
	try:
		response = supabase_auth_request(
			"POST",
			"/auth/v1/verify",
			payload={"type": "signup", "token_hash": token_hash},
		)
	except httpx.RequestError:
		raise _unavailable("Verification service unavailable") from None

	if response.status_code >= 400:
		_, error_code = _error_fields(response)
		if _is_rate_limited(response, error_code) or response.status_code >= 500:
			raise_for_supabase_error(response, unavailable_detail="Verification service unavailable")
		raise ApiError(
			status.HTTP_400_BAD_REQUEST,
			"This confirmation link is invalid or has expired.",
			"invalid_or_expired_token",
		)

	data = response.json()
	return {"session": data, "user": data.get("user")}


def get_authenticated_user(token: str) -> dict[str, Any]:
	response = supabase_auth_request("GET", "/auth/v1/user", token=token)

	if response.status_code >= 400:
		raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")

	auth_user = response.json()
	user_id = auth_user.get("id")

	if not user_id:
		return auth_user

	profile = fetch_profile(user_id)
	if profile is None:
		return auth_user

	return {**auth_user, **profile}
