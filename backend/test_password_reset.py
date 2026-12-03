"""Forgot / reset / change password (no network: Supabase and the DB are mocked)."""

import os
import unittest
from unittest.mock import Mock, patch

import httpx
from fastapi.testclient import TestClient

with patch.dict(os.environ, {
    "SUPABASE_URL": "https://example.invalid",
    "SUPABASE_KEY": "test",
    "SUPABASE_SERVICE_KEY": "test",
    "DATABASE_URL": "postgresql://localhost/japanapp_test",
    "JWT_SECRET": "test",
    "DEBUG": "false",
}):
    from app.main import app
    from app.middleware.rate_limit import limiter


def upstream(status_code, body=None, headers=None):
    return Mock(status_code=status_code, json=lambda: body if body is not None else {}, headers=headers or {})


SESSION = {"access_token": "acc", "refresh_token": "ref", "expires_in": 3600, "user": {"id": "u1", "email": "a@example.com"}}
UNAVAILABLE = {"detail": "Password service unavailable", "code": "auth_unavailable"}


class Base(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        patcher = patch("app.services.auth.supabase_auth_request")
        self.supabase = patcher.start()
        self.addCleanup(patcher.stop)

    def set_effect(self, effect):
        self.supabase.reset_mock(side_effect=True, return_value=True)
        limiter.reset()
        if isinstance(effect, (Exception, list)):
            self.supabase.side_effect = effect
        else:
            self.supabase.return_value = effect


class ForgotPasswordTests(Base):
    def post(self, email=" A@Example.com "):
        return self.client.post("/auth/forgot-password", json={"email": email})

    def test_calls_recover_with_redirect_and_returns_success(self):
        self.supabase.return_value = upstream(200)
        response = self.post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"success": True})
        self.supabase.assert_called_once()
        args, kwargs = self.supabase.call_args
        self.assertEqual(args[:2], ("POST", "/auth/v1/recover"))
        self.assertEqual(kwargs["payload"], {"email": "a@example.com"})
        self.assertTrue(kwargs["params"]["redirect_to"].endswith("/reset-password"))

    def test_every_supabase_outcome_is_swallowed(self):
        outcomes = [
            upstream(400, {"error_code": "user_not_found", "msg": "nope"}),
            upstream(429, {"error_code": "over_email_send_rate_limit"}),
            upstream(500),
            httpx.ConnectError("down"),
        ]
        for outcome in outcomes:
            with self.subTest(outcome=outcome):
                self.set_effect(outcome)
                response = self.post()
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), {"success": True})

    def test_invalid_email_is_422(self):
        response = self.post("nope")
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["code"], "validation_error")
        self.supabase.assert_not_called()

    def test_fourth_call_for_same_email_is_429(self):
        self.supabase.return_value = upstream(200)
        for _ in range(3):
            self.assertEqual(self.post().status_code, 200)
        response = self.post("A@example.com")
        self.assertEqual(response.status_code, 429)
        body = response.json()
        self.assertEqual(body["code"], "rate_limited")
        self.assertEqual(response.headers["Retry-After"], str(body["retry_after"]))
        self.assertEqual(body["detail"], f"Too many requests, retry in {body['retry_after']} s")

    def test_ip_limit_applies_across_emails(self):
        self.supabase.return_value = upstream(200)
        for i in range(3):
            self.assertEqual(self.post(f"u{i}@example.com").status_code, 200)
        self.assertEqual(self.post("u9@example.com").status_code, 429)


class ResetPasswordTests(Base):
    def post(self, password="new-password-1"):
        return self.client.post("/auth/reset-password", json={"token_hash": "th", "password": password})

    def test_success_returns_session_and_user(self):
        self.supabase.side_effect = [
            upstream(200, SESSION),
            upstream(200, {"id": "u1", "email": "a@example.com", "updated_at": "x"}),
        ]
        response = self.post()
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["session"], SESSION)
        self.assertEqual(body["user"]["updated_at"], "x")
        verify, put = self.supabase.call_args_list
        self.assertEqual(verify.args[:2], ("POST", "/auth/v1/verify"))
        self.assertEqual(verify.kwargs["payload"], {"type": "recovery", "token_hash": "th"})
        self.assertEqual(put.args[:2], ("PUT", "/auth/v1/user"))
        self.assertEqual(put.kwargs["payload"], {"password": "new-password-1"})
        self.assertEqual(put.kwargs["token"], "acc")

    def test_invalid_token_is_400(self):
        self.supabase.return_value = upstream(403, {"error_code": "otp_expired", "msg": "expired"})
        response = self.post()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(),
            {"detail": "This reset link is invalid or has expired.", "code": "invalid_or_expired_token"},
        )
        self.assertEqual(self.supabase.call_count, 1)

    def test_password_length_422(self):
        for password in ("1234567", "a" * 73, "é" * 40):
            with self.subTest(password=len(password)):
                response = self.post(password)
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json()["code"], "validation_error")
                self.assertNotIn(password, response.text)
        self.supabase.assert_not_called()

    def test_supabase_same_password_is_422(self):
        self.supabase.side_effect = [
            upstream(200, SESSION),
            upstream(422, {"error_code": "same_password", "msg": "New password should be different"}),
        ]
        response = self.post()
        self.assertEqual(response.status_code, 422)
        body = response.json()
        self.assertEqual(body["code"], "validation_error")
        self.assertEqual(body["detail"], "New password should be different")
        self.assertEqual(body["errors"][0]["field"], "password")

    def test_unavailable(self):
        for effect in (httpx.ConnectError("down"), [upstream(500)], [upstream(200, SESSION), upstream(502)]):
            with self.subTest(effect=effect):
                self.set_effect(effect)
                response = self.post()
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json(), UNAVAILABLE)

    def test_ip_rate_limit(self):
        self.supabase.return_value = upstream(403)
        for _ in range(10):
            self.assertEqual(self.post().status_code, 400)
        self.assertEqual(self.post().status_code, 429)


class ChangePasswordTests(Base):
    BODY = {"current_password": "old-password", "new_password": "new-password-1"}

    def setUp(self):
        super().setUp()
        patcher = patch(
            "app.dependencies.auth.get_authenticated_user",
            return_value={"id": "u1", "email": "a@example.com"},
        )
        patcher.start()
        self.addCleanup(patcher.stop)

    def post(self, body=None):
        return self.client.post(
            "/auth/change-password", json=body or self.BODY, headers={"Authorization": "Bearer tok"}
        )

    def test_success(self):
        self.supabase.side_effect = [upstream(200, SESSION), upstream(200, {"id": "u1"})]
        response = self.post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"success": True})
        check, put = self.supabase.call_args_list
        self.assertEqual(check.kwargs["payload"], {"email": "a@example.com", "password": "old-password"})
        self.assertEqual(put.kwargs["token"], "tok")
        self.assertEqual(put.kwargs["payload"], {"password": "new-password-1"})

    def test_requires_bearer(self):
        response = self.client.post("/auth/change-password", json=self.BODY)
        self.assertEqual(response.status_code, 401)

    def test_wrong_current_password_is_400_never_401(self):
        self.supabase.return_value = upstream(400, {"error_code": "invalid_credentials"})
        response = self.post()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(), {"detail": "Current password is incorrect.", "code": "invalid_current_password"}
        )
        self.assertEqual(self.supabase.call_count, 1)

    def test_validation(self):
        for body in (
            {**self.BODY, "new_password": "1234567"},
            {**self.BODY, "new_password": "a" * 73},
            {**self.BODY, "current_password": ""},
        ):
            with self.subTest(body=body):
                response = self.post(body)
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json()["code"], "validation_error")
        self.supabase.assert_not_called()

    def test_short_current_password_is_allowed(self):
        self.supabase.side_effect = [upstream(200, SESSION), upstream(200, {})]
        self.assertEqual(self.post({**self.BODY, "current_password": "123"}).status_code, 200)

    def test_same_password_is_422(self):
        self.supabase.side_effect = [
            upstream(200, SESSION),
            upstream(422, {"error_code": "same_password", "msg": "Same password"}),
        ]
        response = self.post()
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["code"], "validation_error")

    def test_unavailable(self):
        for effect in (httpx.ConnectError("down"), [upstream(503)], [upstream(200, SESSION), upstream(500)]):
            with self.subTest(effect=effect):
                self.set_effect(effect)
                response = self.post()
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json(), UNAVAILABLE)

    def test_only_failed_checks_count_and_sixth_is_429(self):
        self.supabase.return_value = upstream(400, {"error_code": "invalid_credentials"})
        for _ in range(5):
            self.assertEqual(self.post().status_code, 400)
        response = self.post()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()["code"], "rate_limited")

    def test_successes_do_not_count(self):
        for _ in range(7):
            self.supabase.side_effect = [upstream(200, SESSION), upstream(200, {})]
            self.assertEqual(self.post().status_code, 200)


if __name__ == "__main__":
    unittest.main()
