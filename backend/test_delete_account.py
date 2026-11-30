"""DELETE /auth/account (no network: Supabase and the DB are mocked)."""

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


EMAIL_USER = {"id": "u1", "email": "a@example.com", "app_metadata": {"provider": "email", "providers": ["email"]}}
OAUTH_USER = {"id": "u2", "email": "g@example.com", "app_metadata": {"provider": "google", "providers": ["google"]}}


class DeleteAccountTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        limiter.reset()
        self.user = dict(EMAIL_USER)
        for target, attr in (
            ("app.services.auth.supabase_auth_request", "auth"),
            ("app.services.auth.supabase_admin_request", "admin"),
        ):
            patcher = patch(target)
            setattr(self, attr, patcher.start())
            self.addCleanup(patcher.stop)
        patcher = patch("app.dependencies.auth.get_authenticated_user", side_effect=lambda token: self.user)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.admin.return_value = upstream(200)

    def delete(self, body):
        return self.client.request("DELETE", "/auth/account", json=body, headers={"Authorization": "Bearer tok"})

    def test_requires_bearer(self):
        response = self.client.request("DELETE", "/auth/account", json={"confirmation": "DELETE"})
        self.assertEqual(response.status_code, 401)

    def test_missing_or_wrong_confirmation(self):
        for body in ({}, {"password": "x"}, {"confirmation": "delete", "password": "x"}, {"confirmation": "", "password": "x"}):
            with self.subTest(body=body):
                response = self.delete(body)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {"detail": "Type DELETE to confirm.", "code": "confirmation_required"})
        self.auth.assert_not_called()
        self.admin.assert_not_called()

    def test_email_account_requires_password(self):
        for body in ({"confirmation": "DELETE"}, {"confirmation": "DELETE", "password": ""}):
            with self.subTest(body=body):
                response = self.delete(body)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(
                    response.json(),
                    {"detail": "Password is required to delete this account.", "code": "password_required"},
                )
        self.admin.assert_not_called()

    def test_wrong_password_is_400_and_recorded(self):
        self.auth.return_value = upstream(400, {"error_code": "invalid_credentials"})
        with patch("app.routes.auth.record_failure") as record:
            response = self.delete({"confirmation": "DELETE", "password": "bad"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"detail": "Password is incorrect.", "code": "invalid_current_password"})
        record.assert_called_once()
        self.assertEqual(record.call_args.args[0], "auth_delete_account")
        self.admin.assert_not_called()

    def test_email_success(self):
        self.auth.side_effect = [upstream(200, {"access_token": "x"}), upstream(204)]
        response = self.delete({"confirmation": "DELETE", "password": "good-password"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"success": True})
        check, logout = self.auth.call_args_list
        self.assertEqual(check.kwargs["payload"], {"email": "a@example.com", "password": "good-password"})
        self.assertEqual(logout.args[:2], ("POST", "/auth/v1/logout"))
        self.assertEqual(logout.kwargs["token"], "tok")
        self.admin.assert_called_once_with("DELETE", "/auth/v1/admin/users/u1")

    def test_oauth_only_needs_no_password(self):
        self.user = dict(OAUTH_USER)
        self.auth.return_value = upstream(204)
        response = self.delete({"confirmation": "DELETE"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"success": True})
        self.assertEqual(self.auth.call_count, 1)  # only the best-effort logout, no password grant
        self.assertEqual(self.auth.call_args.args[:2], ("POST", "/auth/v1/logout"))
        self.admin.assert_called_once_with("DELETE", "/auth/v1/admin/users/u2")

    def test_logout_failure_is_ignored(self):
        self.user = dict(OAUTH_USER)
        self.auth.side_effect = httpx.ConnectError("down")
        self.assertEqual(self.delete({"confirmation": "DELETE"}).status_code, 200)
        self.admin.assert_called_once()

    def test_unavailable(self):
        self.user = dict(OAUTH_USER)
        self.auth.return_value = upstream(204)
        for effect in (httpx.ConnectError("down"), [upstream(503)]):
            with self.subTest(effect=effect):
                self.admin.reset_mock(side_effect=True)
                if isinstance(effect, list):
                    self.admin.return_value = effect[0]
                else:
                    self.admin.side_effect = effect
                response = self.delete({"confirmation": "DELETE"})
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json()["code"], "auth_unavailable")
        # Supabase down during the password check
        self.user = dict(EMAIL_USER)
        self.auth.reset_mock(side_effect=True)
        self.auth.return_value = upstream(500)
        response = self.delete({"confirmation": "DELETE", "password": "pw"})
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["code"], "auth_unavailable")

    def test_admin_delete_refused_is_502(self):
        self.user = dict(OAUTH_USER)
        self.auth.return_value = upstream(204)
        self.admin.return_value = upstream(400, {"msg": "boom"})
        response = self.delete({"confirmation": "DELETE"})
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["code"], "account_deletion_failed")

    def test_sixth_attempt_after_five_failures_is_429(self):
        self.auth.return_value = upstream(400, {"error_code": "invalid_credentials"})
        for _ in range(5):
            self.assertEqual(self.delete({"confirmation": "DELETE", "password": "bad"}).status_code, 400)
        response = self.delete({"confirmation": "DELETE", "password": "bad"})
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()["code"], "rate_limited")
        self.admin.assert_not_called()


if __name__ == "__main__":
    unittest.main()
