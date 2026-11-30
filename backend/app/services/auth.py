"""Auth service helpers for JapanApp FastAPI Backend."""

import logging
import re
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException, status

from app.config import settings
from app.errors import ApiError, normalize_retry_after, raise_rate_limited
from app.services.profile import ensure_profile, fetch_profile
from app.services.services import supabase_admin_request, supabase_auth_request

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


PASSWORD_UNAVAILABLE = "Password service unavailable"


def _password_validation_error(response) -> ApiError:
	"""Supabase refused the new password (weak, same as old): normalized 422 validation_error."""
	message, _ = _error_fields(response)
	return ApiError(
		status.HTTP_422_UNPROCESSABLE_ENTITY,
		message,
		"validation_error",
		errors=[{"field": "password", "message": message, "type": "value_error"}],
	)


def _update_password(access_token: str, password: str):
	"""PUT /auth/v1/user with the given token. Returns the response if it succeeded, else raises."""
	try:
		response = supabase_auth_request(
			"PUT", "/auth/v1/user", payload={"password": password}, token=access_token
		)
	except httpx.RequestError:
		raise _unavailable(PASSWORD_UNAVAILABLE) from None
	return response


def request_password_reset(email: str) -> None:
	"""Ask Supabase to send the recovery e-mail. Every outcome is swallowed (anti-enumeration)."""
	email = email.strip().lower()
	try:
		response = supabase_auth_request(
			"POST",
			"/auth/v1/recover",
			payload={"email": email},
			params={"redirect_to": f"{settings.frontend_url.rstrip('/')}/reset-password"},
		)
		if response.status_code >= 400:
			_, error_code = _error_fields(response)
			logger.warning(
				"Password recovery refused by Supabase (status=%s, code=%s)", response.status_code, error_code
			)
	except Exception as exc:
		logger.warning("Password recovery request failed (%s)", type(exc).__name__)


def reset_password(token_hash: str, password: str) -> dict[str, Any]:
	"""Consume the recovery `token_hash`, set the new password, return `{user, session}`."""
	try:
		response = supabase_auth_request(
			"POST",
			"/auth/v1/verify",
			payload={"type": "recovery", "token_hash": token_hash},
		)
	except httpx.RequestError:
		raise _unavailable(PASSWORD_UNAVAILABLE) from None

	if response.status_code >= 400:
		_, error_code = _error_fields(response)
		if _is_rate_limited(response, error_code) or response.status_code >= 500:
			raise_for_supabase_error(response, unavailable_detail=PASSWORD_UNAVAILABLE)
		raise ApiError(
			status.HTTP_400_BAD_REQUEST,
			"This reset link is invalid or has expired.",
			"invalid_or_expired_token",
		)

	session = response.json()
	access_token = session.get("access_token") if isinstance(session, dict) else None
	if not access_token:
		raise _unavailable(PASSWORD_UNAVAILABLE)

	update = _update_password(access_token, password)
	if update.status_code >= 400:
		if update.status_code == 422:
			raise _password_validation_error(update)
		raise_for_supabase_error(update, unavailable_detail=PASSWORD_UNAVAILABLE)

	user = session.get("user")
	try:
		updated_user = update.json()
		if isinstance(updated_user, dict) and updated_user.get("id"):
			user = updated_user
	except Exception:
		pass
	return {"user": user, "session": session}


def change_password(access_token: str, email: str, current_password: str, new_password: str) -> dict[str, Any]:
	"""Verify the current password, then set the new one with the caller's token."""
	try:
		check = supabase_auth_request(
			"POST",
			"/auth/v1/token?grant_type=password",
			payload={"email": email.strip().lower(), "password": current_password},
		)
	except httpx.RequestError:
		raise _unavailable(PASSWORD_UNAVAILABLE) from None

	if check.status_code >= 400:
		_, error_code = _error_fields(check)
		if _is_rate_limited(check, error_code) or check.status_code >= 500:
			raise_for_supabase_error(check, unavailable_detail=PASSWORD_UNAVAILABLE)
		# Never a 401: the frontend would treat it as an expired session.
		raise ApiError(
			status.HTTP_400_BAD_REQUEST, "Current password is incorrect.", "invalid_current_password"
		)

	update = _update_password(access_token, new_password)
	if update.status_code >= 400:
		if update.status_code == 422:
			raise _password_validation_error(update)
		if update.status_code in (401, 403):
			raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")
		raise_for_supabase_error(update, unavailable_detail=PASSWORD_UNAVAILABLE)
	return {"success": True}


DELETE_CONFIRMATION = "DELETE"
ACCOUNT_UNAVAILABLE = "Account service unavailable"


def _has_password_identity(user: dict[str, Any]) -> bool:
	"""True when the account can sign in with e-mail/password. Unknown provider info counts as yes."""
	meta = user.get("app_metadata") if isinstance(user.get("app_metadata"), dict) else {}
	providers = meta.get("providers")
	if isinstance(providers, list):
		return "email" in providers
	provider = meta.get("provider")
	if isinstance(provider, str):
		return provider == "email"
	return True


def check_account_deletion(user: dict[str, Any], confirmation: Any, password: Any) -> None:
	"""Validate the confirmation word and (for e-mail accounts) the password. Raises ApiError."""
	if confirmation != DELETE_CONFIRMATION:
		raise ApiError(status.HTTP_400_BAD_REQUEST, "Type DELETE to confirm.", "confirmation_required")
	if not _has_password_identity(user):
		return
	if not isinstance(password, str) or not password:
		raise ApiError(
			status.HTTP_400_BAD_REQUEST, "Password is required to delete this account.", "password_required"
		)
	email = user.get("email") if isinstance(user.get("email"), str) else ""
	email = email.strip().lower()
	if not email:
		# Cannot verify the password: fail closed without calling Supabase (and without counting a failure).
		logger.error("Account deletion blocked: password account without e-mail")
		raise _unavailable(ACCOUNT_UNAVAILABLE)
	try:
		check = supabase_auth_request(
			"POST",
			"/auth/v1/token?grant_type=password",
			payload={"email": email, "password": password},
		)
	except httpx.RequestError:
		raise _unavailable(ACCOUNT_UNAVAILABLE) from None
	if check.status_code >= 400:
		_, error_code = _error_fields(check)
		if _is_rate_limited(check, error_code) or check.status_code >= 500:
			raise_for_supabase_error(check, unavailable_detail=ACCOUNT_UNAVAILABLE)
		# Never a 401: the frontend would treat it as an expired session.
		raise ApiError(status.HTTP_400_BAD_REQUEST, "Password is incorrect.", "invalid_current_password")


def delete_account(access_token: str, user_id: str) -> dict[str, Any]:
	"""Hard-delete the auth user (public data goes away through `on delete cascade`)."""
	# No logout beforehand: it would sign the user out everywhere even if the delete then fails,
	# and deleting the auth user already drops its sessions.
	try:
		response = supabase_admin_request("DELETE", f"/auth/v1/admin/users/{user_id}")
	except httpx.RequestError:
		raise _unavailable(ACCOUNT_UNAVAILABLE) from None

	if response.status_code >= 400:
		_, error_code = _error_fields(response)
		logger.error(
			"Account deletion refused by Supabase (status=%s, code=%s)", response.status_code, error_code
		)
		if _is_rate_limited(response, error_code) or response.status_code in (502, 503, 504):
			raise_for_supabase_error(response, unavailable_detail=ACCOUNT_UNAVAILABLE)
		raise ApiError(
			status.HTTP_502_BAD_GATEWAY, "Could not delete the account. Please try again.", "account_deletion_failed"
		)
	return {"success": True}


OAUTH_PROVIDERS = frozenset({"google"})
CODE_CHALLENGE_RE = re.compile(r"[A-Za-z0-9_-]{43,128}")
CODE_VERIFIER_RE = re.compile(r"[A-Za-z0-9._~-]{43,128}")
OAUTH_FAILED_DETAIL = "OAuth sign-in failed. Please try again."
OAUTH_UNAVAILABLE = "Sign-in unavailable"


def build_oauth_authorize_url(provider: str, redirect_to: str, code_challenge: str) -> str:
	"""Supabase authorize URL (PKCE, S256 only). Checks: provider, then redirect_to, then code_challenge."""
	if provider not in OAUTH_PROVIDERS:
		raise ApiError(status.HTTP_400_BAD_REQUEST, "Unsupported OAuth provider", "unsupported_provider")
	if redirect_to not in settings.oauth_redirect_urls:
		raise ApiError(status.HTTP_400_BAD_REQUEST, "Redirect URL not allowed", "invalid_redirect")
	if not CODE_CHALLENGE_RE.fullmatch(code_challenge):
		raise ApiError(status.HTTP_400_BAD_REQUEST, "Invalid code challenge", "invalid_code_challenge")

	query = urlencode(
		{
			"provider": provider,
			"redirect_to": redirect_to,
			"code_challenge": code_challenge,
			"code_challenge_method": "s256",
		}
	)
	return f"{settings.supabase_url.rstrip('/')}/auth/v1/authorize?{query}"


def _ensure_oauth_profile(user: dict[str, Any]) -> None:
	"""Create the public.profile row when missing. Never fails the sign-in."""
	user_id = user.get("id")
	if not user_id:
		return
	meta = user.get("user_metadata") if isinstance(user.get("user_metadata"), dict) else {}
	display_name = meta.get("full_name") or meta.get("name") or None
	avatar_url = meta.get("avatar_url") or meta.get("picture") or None
	try:
		ensure_profile(user_id, display_name, avatar_url)
	except Exception:
		logger.exception("Could not create the profile row after OAuth sign-in")


def _revoke_session(access_token: str | None) -> None:
	"""Best effort: invalidate a session we decided not to hand out."""
	if not access_token:
		return
	try:
		supabase_auth_request("POST", "/auth/v1/logout", token=access_token)
	except Exception:
		logger.warning("Could not revoke the rejected OAuth session")


def exchange_oauth_code(auth_code: str, code_verifier: str) -> dict[str, Any]:
	"""PKCE exchange. Same `{session, user}` shape as login, without the provider's own tokens."""
	failed = ApiError(status.HTTP_400_BAD_REQUEST, OAUTH_FAILED_DETAIL, "oauth_exchange_failed")
	if not CODE_VERIFIER_RE.fullmatch(code_verifier):
		raise failed

	try:
		response = supabase_auth_request(
			"POST",
			"/auth/v1/token?grant_type=pkce",
			payload={"auth_code": auth_code, "code_verifier": code_verifier},
		)
	except httpx.RequestError:
		raise _unavailable(OAUTH_UNAVAILABLE) from None

	if response.status_code >= 400:
		message, error_code = _error_fields(response)
		if _is_rate_limited(response, error_code) or response.status_code >= 500:
			raise_for_supabase_error(response, unavailable_detail=OAUTH_UNAVAILABLE)
		# Supabase's text stays in the logs; the client only gets the generic message.
		logger.warning(
			"OAuth code exchange refused (status=%s, code=%s): %s", response.status_code, error_code, message
		)
		raise failed

	session = response.json()
	if not isinstance(session, dict) or not session.get("access_token"):
		raise _unavailable(OAUTH_UNAVAILABLE)

	user = session.get("user") if isinstance(session.get("user"), dict) else {}

	# Identity linking (safest option): Supabase links a Google identity to an existing user with the
	# same e-mail. We never hand out a session for an account that has (or had) a password identity.
	app_metadata = user.get("app_metadata") if isinstance(user.get("app_metadata"), dict) else {}
	providers = app_metadata.get("providers")
	if isinstance(providers, list) and "email" in providers:
		logger.warning("OAuth sign-in rejected: account %s already has an e-mail identity", user.get("id"))
		_revoke_session(session.get("access_token"))
		raise ApiError(
			status.HTTP_400_BAD_REQUEST,
			"An account with this email already exists. Sign in with your password.",
			"oauth_exchange_failed",
		)

	session.pop("provider_token", None)
	session.pop("provider_refresh_token", None)
	_ensure_oauth_profile(user)
	return {"session": session, "user": user or None}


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
