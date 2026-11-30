"""Auth dependency helpers for JapanApp FastAPI Backend."""

from typing import Any, Optional

from fastapi import HTTPException, Header, Request, status

from app.services.auth import get_authenticated_user
from app.services.services import supabase_auth_request


def _get_token_from_header(authorization: Optional[str]) -> str:
	if not authorization or not authorization.startswith("Bearer "):
		raise HTTPException(
			status_code=status.HTTP_401_UNAUTHORIZED,
			detail="Missing bearer token",
		)
	return authorization.removeprefix("Bearer ").strip()


def get_current_user(request: Request, authorization: Optional[str] = Header(default=None)) -> dict[str, Any]:
	"""Validate bearer token and return authenticated user + profile."""
	token = _get_token_from_header(authorization)
	user = get_authenticated_user(token)
	# Used by per-user rate limits (app.middleware.rate_limit.user_limit)
	request.state.auth_user_id = user.get("id")
	return user


def get_auth_token(request: Request, authorization: Optional[str] = Header(default=None)) -> str:
	"""Validate bearer token and return the raw token for DB reads."""
	token = _get_token_from_header(authorization)
	response = supabase_auth_request("GET", "/auth/v1/user", token=token)

	if response.status_code >= 400:
		raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")

	try:
		# Used by per-user rate limits (app.middleware.rate_limit.user_limit)
		request.state.auth_user_id = response.json().get("id")
	except Exception:
		request.state.auth_user_id = None

	return token