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
        self.auth.return_value = upstream(200, {"access_token": "x"})
        response = self.delete({"confirmation": "DELETE", "password": "good-password"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"success": True})
        self.auth.assert_called_once()  # password check only, no logout
        self.assertEqual(self.auth.call_args.kwargs["payload"], {"email": "a@example.com", "password": "good-password"})
        self.admin.assert_called_once_with("DELETE", "/auth/v1/admin/users/u1")

    def test_oauth_only_needs_no_password(self):
        self.user = dict(OAUTH_USER)
        self.auth.return_value = upstream(204)
        response = self.delete({"confirmation": "DELETE"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"success": True})
        self.auth.assert_not_called()  # no password grant, no logout
        self.admin.assert_called_once_with("DELETE", "/auth/v1/admin/users/u2")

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


    def test_unknown_or_missing_providers_require_password(self):
        for meta in (None, {}, {"foo": "bar"}, {"providers": ["email", "google"]}, {"provider": "email"}):
            with self.subTest(meta=meta):
                self.user = {"id": "u1", "email": "a@example.com"}
                if meta is not None:
                    self.user["app_metadata"] = meta
                response = self.delete({"confirmation": "DELETE"})
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json()["code"], "password_required")
        self.admin.assert_not_called()

    def test_body_ids_are_ignored(self):
        self.auth.return_value = upstream(200, {"access_token": "x"})
        response = self.delete({"confirmation": "DELETE", "password": "pw", "id": "evil", "user_id": "evil"})
        self.assertEqual(response.status_code, 200)
        self.admin.assert_called_once_with("DELETE", "/auth/v1/admin/users/u1")

    def test_supabase_429_during_password_check_is_not_a_failure(self):
        self.auth.return_value = upstream(429, {"error_code": "over_request_rate_limit"}, {"Retry-After": "30"})
        with patch("app.routes.auth.record_failure") as record:
            response = self.delete({"confirmation": "DELETE", "password": "pw"})
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()["code"], "rate_limited")
        record.assert_not_called()
        self.admin.assert_not_called()

    def test_admin_500_is_502_and_logged_without_logout(self):
        self.auth.return_value = upstream(200, {"access_token": "x"})
        self.admin.return_value = upstream(500, {"error_code": "unexpected_failure", "msg": "boom"})
        with self.assertLogs("app.services.auth", level="ERROR") as logs:
            response = self.delete({"confirmation": "DELETE", "password": "secret-pw"})
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["code"], "account_deletion_failed")
        text = "\n".join(logs.output)
        self.assertIn("500", text)
        self.assertIn("unexpected_failure", text)
        self.assertNotIn("secret-pw", text)
        self.assertNotIn("tok", text.replace("unexpected_failure", ""))
        for call in self.auth.call_args_list:
            self.assertNotIn("/logout", call.args[1])

    def test_admin_502_503_504_are_503(self):
        self.user = dict(OAUTH_USER)
        for code in (502, 503, 504):
            with self.subTest(code=code):
                self.admin.return_value = upstream(code)
                response = self.delete({"confirmation": "DELETE"})
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json()["code"], "auth_unavailable")

    def test_no_record_failure_except_wrong_password(self):
        with patch("app.routes.auth.record_failure") as record:
            self.delete({})  # confirmation_required
            self.delete({"confirmation": "DELETE"})  # password_required
            self.auth.return_value = upstream(200, {"access_token": "x"})
            self.assertEqual(self.delete({"confirmation": "DELETE", "password": "pw"}).status_code, 200)
            self.user = dict(OAUTH_USER)
            self.assertEqual(self.delete({"confirmation": "DELETE"}).status_code, 200)
        record.assert_not_called()

    def test_missing_or_invalid_body_is_400_confirmation_required(self):
        headers = {"Authorization": "Bearer tok"}
        for kwargs in ({}, {"content": b"not json", "headers": {**headers, "Content-Type": "application/json"}},
                       {"json": ["x"]}, {"json": "DELETE"}):
            with self.subTest(kwargs=kwargs):
                kwargs.setdefault("headers", headers)
                response = self.client.request("DELETE", "/auth/account", **kwargs)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json()["code"], "confirmation_required")

    def test_non_string_confirmation_or_password(self):
        self.assertEqual(self.delete({"confirmation": ["DELETE"], "password": "x"}).json()["code"], "confirmation_required")
        self.assertEqual(self.delete({"confirmation": "DELETE", "password": 123}).json()["code"], "password_required")

    def test_email_identity_without_email_fails_closed(self):
        self.user = {"id": "u1", "email": "", "app_metadata": {"providers": ["email"]}}
        with patch("app.routes.auth.record_failure") as record:
            response = self.delete({"confirmation": "DELETE", "password": "pw"})
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["code"], "auth_unavailable")
        self.auth.assert_not_called()
        self.admin.assert_not_called()
        record.assert_not_called()

    def test_missing_user_id_is_401(self):
        self.user = {"email": "a@example.com", "app_metadata": {"providers": ["google"]}}
        response = self.delete({"confirmation": "DELETE"})
        self.assertEqual(response.status_code, 401)
        self.admin.assert_not_called()


if __name__ == "__main__":
    unittest.main()
