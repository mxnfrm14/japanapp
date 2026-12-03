"""Auth validation, normalized errors, signup and e-mail verification (Supabase mocked, no network)."""

import os
import unittest
from unittest.mock import Mock, patch

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

with patch.dict(os.environ, {
    "SUPABASE_URL": "https://example.invalid",
    "SUPABASE_KEY": "test",
    "SUPABASE_SERVICE_KEY": "test",
    "DATABASE_URL": "postgresql://localhost/japanapp_test",
    "JWT_SECRET": "test",
    "DEBUG": "false",
}):
    from app.config import settings
    from app.errors import register_exception_handlers
    from app.routes.auth import router


def upstream(status_code, body=None, headers=None):
    return Mock(status_code=status_code, json=lambda: body if body is not None else {}, headers=headers or {})


class AuthApiTestCase(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        register_exception_handlers(app)
        app.include_router(router)
        self.client = TestClient(app)
        patcher = patch("app.services.auth.supabase_auth_request")
        self.request = patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.client.close)


class ValidationTests(AuthApiTestCase):
    def test_short_signup_password_returns_normalized_422(self):
        response = self.client.post("/auth/signup", json={"email": "a@example.com", "password": "1234567"})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json(), {
            "detail": "Password must be at least 8 characters",
            "code": "validation_error",
            "errors": [{"field": "password", "message": "Password must be at least 8 characters", "type": "string_too_short"}],
        })
        self.request.assert_not_called()

    def test_invalid_email_returns_normalized_422(self):
        response = self.client.post("/auth/signup", json={"email": "a@b", "password": "longenough1"})
        body = response.json()
        self.assertEqual(response.status_code, 422)
        self.assertIsInstance(body["detail"], str)
        self.assertEqual(body["detail"], "Enter a valid email address")
        self.assertEqual(body["code"], "validation_error")
        self.assertEqual(body["errors"][0]["field"], "email")

    def test_password_over_72_characters_or_bytes_is_rejected_without_echo(self):
        for password in ("a" * 73, "é" * 40):  # 73 chars; 40 chars = 80 bytes
            with self.subTest(length=len(password)):
                response = self.client.post("/auth/signup", json={"email": "a@example.com", "password": password})
                body = response.json()
                self.assertEqual(response.status_code, 422)
                self.assertIsInstance(body["detail"], str)
                self.assertEqual(body["code"], "validation_error")
                self.assertNotIn(password, response.text)
        self.request.assert_not_called()

    def test_72_byte_password_is_accepted(self):
        self.request.return_value = upstream(200, {"id": "u1", "email": "a@example.com", "confirmed_at": None})
        response = self.client.post("/auth/signup", json={"email": "a@example.com", "password": "a" * 72})
        self.assertEqual(response.status_code, 200)

    def test_missing_fields_use_string_detail(self):
        response = self.client.post("/auth/signup", json={})
        body = response.json()
        self.assertEqual(response.status_code, 422)
        self.assertIsInstance(body["detail"], str)
        self.assertEqual({e["field"] for e in body["errors"]}, {"email", "password"})
        for error in body["errors"]:
            self.assertEqual(set(error), {"field", "message", "type"})

    def test_login_accepts_short_passwords_but_not_empty(self):
        session = {"access_token": "a", "refresh_token": "r", "user": {"id": "u"}}
        self.request.return_value = upstream(200, session)
        ok = self.client.post("/auth/login", json={"email": "a@example.com", "password": "123456"})
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json(), {"session": session, "user": session["user"]})
        empty = self.client.post("/auth/login", json={"email": "a@example.com", "password": ""})
        self.assertEqual(empty.status_code, 422)
        self.assertEqual(empty.json()["code"], "validation_error")

    def test_empty_token_hash_is_422(self):
        response = self.client.post("/auth/verify-email", json={"token_hash": ""})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["code"], "validation_error")
        self.request.assert_not_called()


class LoginErrorTests(AuthApiTestCase):
    def login(self):
        return self.client.post("/auth/login", json={"email": " A@Example.com ", "password": "whatever"})

    def test_email_not_confirmed(self):
        self.request.return_value = upstream(400, {"code": 400, "error_code": "email_not_confirmed", "msg": "Email not confirmed"})
        response = self.login()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {
            "detail": "Email not confirmed. Check your inbox for the confirmation link.",
            "code": "email_not_confirmed",
        })

    def test_invalid_credentials(self):
        self.request.return_value = upstream(400, {"error_code": "invalid_credentials", "msg": "Invalid login credentials"})
        response = self.login()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"detail": "Invalid login credentials", "code": "invalid_credentials"})

    def test_unknown_error_code_is_forwarded_or_defaults(self):
        self.request.return_value = upstream(400, {"error_code": "something_else", "msg": "Nope"})
        self.assertEqual(self.login().json(), {"detail": "Nope", "code": "something_else"})
        self.request.return_value = upstream(418, {})
        response = self.login()
        self.assertEqual(response.status_code, 418)
        self.assertEqual(response.json(), {"detail": "Request failed", "code": "request_failed"})

    def test_supabase_429_is_normalized(self):
        self.request.return_value = upstream(429, {"error_code": "over_request_rate_limit"}, {"Retry-After": "42"})
        response = self.login()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers["Retry-After"], "42")
        self.assertEqual(response.json(), {"detail": "Too many requests, retry in 42 s", "code": "rate_limited", "retry_after": 42})

    def test_supabase_rate_limit_code_with_400_defaults_to_60(self):
        self.request.return_value = upstream(400, {"error_code": "over_email_send_rate_limit", "msg": "email rate limit exceeded"})
        response = self.login()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers["Retry-After"], "60")
        self.assertEqual(response.json()["retry_after"], 60)

    def test_supabase_5xx_and_network_errors_are_503(self):
        self.request.return_value = upstream(502, {"msg": "bad gateway"})
        response = self.login()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["code"], "auth_unavailable")
        self.request.side_effect = httpx.ConnectError("private details")
        response = self.login()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["code"], "auth_unavailable")
        self.assertNotIn("private", response.text)

    def test_refresh_rate_limit_is_429_not_session_expiry(self):
        self.request.return_value = upstream(429, {}, {"Retry-After": "7"})
        response = self.client.post("/auth/refresh", json={"refresh_token": "r"})
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()["code"], "rate_limited")


class SignupTests(AuthApiTestCase):
    def signup(self):
        return self.client.post("/auth/signup", json={"email": " New@Example.com ", "password": "longenough1"})

    def test_uses_public_signup_with_redirect_and_never_admin(self):
        self.request.return_value = upstream(200, {"id": "u1", "email": "new@example.com", "confirmed_at": None})
        with patch("app.services.auth.settings") as mocked_settings, \
                patch("app.services.services.supabase_admin_request") as admin:
            mocked_settings.frontend_url = "https://sachi.example/"
            response = self.signup()
        self.assertEqual(response.status_code, 200)
        self.request.assert_called_once_with(
            "POST", "/auth/v1/signup",
            payload={"email": "new@example.com", "password": "longenough1"},
            params={"redirect_to": "https://sachi.example/verify-email"},
        )
        admin.assert_not_called()

    def test_confirmation_required(self):
        self.request.return_value = upstream(200, {"id": "u1", "email": "new@example.com", "confirmed_at": None, "identities": []})
        response = self.signup()
        self.assertEqual(response.json(), {
            "user": {"id": "u1", "email": "new@example.com", "confirmed_at": None},
            "session": None,
            "confirmation_required": True,
        })

    def test_confirmation_disabled_returns_session(self):
        session = {"access_token": "a", "refresh_token": "r", "user": {"id": "u1", "email": "new@example.com"}}
        self.request.return_value = upstream(200, session)
        response = self.signup()
        self.assertEqual(response.json(), {
            "user": {"id": "u1", "email": "new@example.com"},
            "session": session,
            "confirmation_required": False,
        })

    def test_existing_email_is_indistinguishable(self):
        self.request.return_value = upstream(422, {"error_code": "user_already_exists", "msg": "User already registered"})
        response = self.signup()
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["confirmation_required"])
        self.assertIsNone(body["session"])
        self.assertNotIn("already", response.text.lower())

    def test_weak_password_from_supabase(self):
        self.request.return_value = upstream(422, {"error_code": "weak_password", "msg": "Password is too weak"})
        response = self.signup()
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json(), {"detail": "Password is too weak", "code": "weak_password"})

    def test_rate_limit_and_outage(self):
        self.request.return_value = upstream(429, {"error_code": "over_email_send_rate_limit"})
        self.assertEqual(self.signup().json()["code"], "rate_limited")
        self.request.side_effect = httpx.ConnectTimeout("x")
        response = self.signup()
        self.assertEqual((response.status_code, response.json()["code"]), (503, "auth_unavailable"))


class VerifyEmailTests(AuthApiTestCase):
    def verify(self, token="hash123"):
        return self.client.post("/auth/verify-email", json={"token_hash": token})

    def test_success_returns_login_shape(self):
        session = {"access_token": "a", "refresh_token": "r", "user": {"id": "u1", "email": "a@example.com"}}
        self.request.return_value = upstream(200, session)
        response = self.verify()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"session": session, "user": session["user"]})
        self.request.assert_called_once_with(
            "POST", "/auth/v1/verify", payload={"type": "signup", "token_hash": "hash123"},
        )

    def test_invalid_expired_or_used_token_is_400(self):
        for status_code in (400, 401, 403, 404, 410, 422):
            with self.subTest(status_code=status_code):
                self.request.return_value = upstream(status_code, {"error_code": "otp_expired", "msg": "Token has expired or is invalid"})
                response = self.verify()
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {
                    "detail": "This confirmation link is invalid or has expired.",
                    "code": "invalid_or_expired_token",
                })

    def test_rate_limit_is_normalized(self):
        self.request.return_value = upstream(429, {}, {})
        response = self.verify()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json(), {"detail": "Too many requests, retry in 60 s", "code": "rate_limited", "retry_after": 60})

    def test_outage_is_503_without_leaking_token(self):
        for effect in ({"return_value": upstream(500, {})}, {"side_effect": httpx.ConnectError("boom hash123")}):
            with self.subTest(effect=list(effect)):
                self.request.reset_mock(return_value=True, side_effect=True)
                self.request.configure_mock(**effect)
                response = self.verify()
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json(), {"detail": "Verification service unavailable", "code": "auth_unavailable"})


class HandlerScopeTests(unittest.TestCase):
    def test_plain_http_exceptions_keep_string_detail(self):
        app = FastAPI()
        register_exception_handlers(app)
        client = TestClient(app)
        response = client.get("/missing")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"detail": "Not Found"})

    def test_frontend_url_default_has_no_trailing_slash(self):
        self.assertFalse(settings.frontend_url.endswith("/"))


if __name__ == "__main__":
    unittest.main()
