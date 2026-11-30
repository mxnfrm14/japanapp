"""Pydantic models for auth endpoints."""

from pydantic import BaseModel, EmailStr, Field, field_validator

PASSWORD_MAX_BYTES = 72  # bcrypt truncates at 72 bytes


class LoginRequest(BaseModel):
    email: EmailStr
    # No length policy on login: accounts created under the old policy must still sign in.
    password: str = Field(min_length=1)


def _password_fits_bcrypt(value: str) -> str:
    if len(value.encode("utf-8")) > PASSWORD_MAX_BYTES:
        raise ValueError(f"Password must be at most {PASSWORD_MAX_BYTES} bytes")
    return value


class SignUpRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        return _password_fits_bcrypt(value)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=1)


class VerifyEmailRequest(BaseModel):
    token_hash: str = Field(min_length=1)


class OAuthExchangeRequest(BaseModel):
    auth_code: str = Field(min_length=1)
    # Length (43-128) is checked in the service so a bad verifier is a 400 oauth_exchange_failed.
    code_verifier: str = Field(min_length=1)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token_hash: str = Field(min_length=1)
    password: str = Field(min_length=8, max_length=72)

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        return _password_fits_bcrypt(value)


class ChangePasswordRequest(BaseModel):
    # No length policy on the current password: it may predate the 8-72 rule.
    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=8, max_length=72)

    @field_validator("new_password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        return _password_fits_bcrypt(value)


class DeleteAccountRequest(BaseModel):
    # Both checked in the service so that failures are normalized 400s with a `code`.
    confirmation: str | None = None
    password: str | None = None
