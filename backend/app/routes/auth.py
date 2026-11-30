"""Auth routes for JapanApp FastAPI Backend"""

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request

from app.errors import ApiError
from app.models.auth import (
	ChangePasswordRequest,
	ForgotPasswordRequest,
	LoginRequest,
	OAuthExchangeRequest,
	RefreshRequest,
	ResetPasswordRequest,
	SignUpRequest,
	VerifyEmailRequest,
)
from app.dependencies.auth import get_current_user
from app.middleware.rate_limit import (
	enforce_email,
	enforce_login,
	ensure_not_limited,
	ip_limit,
	record_failure,
	user_key,
)
from app.services.auth import (
	build_oauth_authorize_url,
	change_password,
	check_account_deletion,
	delete_account,
	exchange_oauth_code,
	login_with_email,
	refresh_session,
	request_password_reset,
	reset_password,
	signup_with_email,
	verify_email_token,
)


router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login")
def login(payload: LoginRequest, request: Request):
	# 5/min + 20/h per IP and 10/h per normalized e-mail (counted even if the account does not exist)
	enforce_login(request, payload.email)
	return login_with_email(payload.email, payload.password)


@router.post("/signup", dependencies=[Depends(ip_limit("auth_signup"))])
def signup(payload: SignUpRequest):
	return signup_with_email(payload.email, payload.password)


@router.post("/verify-email", dependencies=[Depends(ip_limit("auth_verify_email"))])
def verify_email(payload: VerifyEmailRequest):
	return verify_email_token(payload.token_hash)


@router.post("/forgot-password", dependencies=[Depends(ip_limit("auth_forgot_ip"))])
def forgot_password(payload: ForgotPasswordRequest):
	# Counts unknown e-mails too; always 200 so existence is never revealed
	enforce_email("auth_forgot_email", payload.email)
	request_password_reset(payload.email)
	return {"success": True}


@router.post("/reset-password", dependencies=[Depends(ip_limit("auth_reset"))])
def reset_password_route(payload: ResetPasswordRequest):
	return reset_password(payload.token_hash, payload.password)


@router.post("/change-password")
def change_password_route(
	payload: ChangePasswordRequest,
	request: Request,
	user: dict = Depends(get_current_user),
	authorization: str = Header(default=""),
):
	# Password oracle: 5/h per user, only failed current-password checks count
	token = authorization.removeprefix("Bearer ").strip()  # already validated by get_current_user
	key = user_key(request)
	ensure_not_limited(("auth_change_password", key))
	try:
		return change_password(token, user.get("email") or "", payload.current_password, payload.new_password)
	except ApiError as exc:
		if exc.code == "invalid_current_password":
			record_failure("auth_change_password", key)
		raise


async def _delete_account_body(request: Request) -> dict:
	"""Lenient body parsing: a missing/invalid body becomes a 400 confirmation_required, never a 422."""
	try:
		body = await request.json()
	except Exception:
		return {}
	return body if isinstance(body, dict) else {}


@router.delete("/account")
def delete_account_route(
	request: Request,
	payload: dict = Depends(_delete_account_body),
	user: dict = Depends(get_current_user),
	authorization: str = Header(default=""),
):
	# Password oracle: 5/h per user, only failed password checks count
	token = authorization.removeprefix("Bearer ").strip()  # already validated by get_current_user
	user_id = user.get("id")  # always the token's user: ids in the body are ignored
	if not user_id:
		raise HTTPException(status_code=401, detail="Invalid or expired token")
	key = user_key(request)
	ensure_not_limited(("auth_delete_account", key))
	try:
		check_account_deletion(user, payload.get("confirmation"), payload.get("password"))
	except ApiError as exc:
		if exc.code == "invalid_current_password":
			record_failure("auth_delete_account", key)
		raise
	return delete_account(token, user_id)


# Both OAuth routes share one per-IP bucket ("auth_oauth").
@router.post("/oauth/exchange", dependencies=[Depends(ip_limit("auth_oauth"))])
def oauth_exchange(payload: OAuthExchangeRequest):
	return exchange_oauth_code(payload.auth_code, payload.code_verifier)


@router.get("/oauth/{provider}", dependencies=[Depends(ip_limit("auth_oauth"))])
def oauth_authorize(provider: str, redirect_to: str = Query(...), code_challenge: str = Query(...)):
	return {"url": build_oauth_authorize_url(provider, redirect_to, code_challenge)}


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
	return {"user": user}


@router.post("/refresh", dependencies=[Depends(ip_limit("auth_refresh"))])
def refresh(payload: RefreshRequest):
	return refresh_session(payload.refresh_token)


@router.post("/logout")
def logout():
	return {"success": True}
