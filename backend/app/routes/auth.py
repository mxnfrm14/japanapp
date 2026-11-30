"""Auth routes for JapanApp FastAPI Backend"""

from fastapi import APIRouter, Depends, Request

from app.models.auth import LoginRequest, RefreshRequest, SignUpRequest, VerifyEmailRequest
from app.dependencies.auth import get_current_user
from app.middleware.rate_limit import enforce_login, ip_limit
from app.services.auth import login_with_email, refresh_session, signup_with_email, verify_email_token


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


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
	return {"user": user}


@router.post("/refresh", dependencies=[Depends(ip_limit("auth_refresh"))])
def refresh(payload: RefreshRequest):
	return refresh_session(payload.refresh_token)


@router.post("/logout")
def logout():
	return {"success": True}
