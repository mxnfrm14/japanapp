"""Pydantic models for auth endpoints."""

from pydantic import BaseModel, EmailStr, Field, field_validator

PASSWORD_MAX_BYTES = 72  # bcrypt truncates at 72 bytes


class LoginRequest(BaseModel):
    email: EmailStr
    # No length policy on login: accounts created under the old policy must still sign in.
    password: str = Field(min_length=1)


class SignUpRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        if len(value.encode("utf-8")) > PASSWORD_MAX_BYTES:
            raise ValueError(f"Password must be at most {PASSWORD_MAX_BYTES} bytes")
        return value


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=1)


class VerifyEmailRequest(BaseModel):
    token_hash: str = Field(min_length=1)
