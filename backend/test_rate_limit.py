"""Rate limiting and normalized 429 (no network: Supabase, Ollama and the DB are mocked)."""

import os
import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

with patch.dict(os.environ, {
    "SUPABASE_URL": "https://example.invalid",
    "SUPABASE_KEY": "test",
    "SUPABASE_SERVICE_KEY": "test",
    "DATABASE_URL": "postgresql://localhost/japanapp_test",
    "JWT_SECRET": "test",
    "DEBUG": "false",
}):
    from app.errors import ApiError
    from app.main import app
    from app.middleware import rate_limit


def upstream(status_code, body=None):
    return Mock(status_code=status_code, json=lambda: body if body is not None else {}, headers={})


SESSION = {"access_token": "a", "refresh_token": "r", "user": {"id": "u"}}
LOGIN = {"email": "a@example.com", "password": "pw"}


class RateLimitTestCase(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        patcher = patch("app.services.auth.supabase_auth_request")
        self.supabase = patcher.start()
        self.addCleanup(patcher.stop)
        self.supabase.return_value = upstream(200, SESSION)

    def assert_rate_limited(self, response):
        self.assertEqual(response.status_code, 429)
        body = response.json()
        retry_after = body["retry_after"]
        self.assertIsInstance(retry_after, int)
        self.assertGreaterEqual(retry_after, 1)
        self.assertEqual(body, {
            "detail": f"Too many requests, retry in {retry_after} s",
            "code": "rate_limited",
            "retry_after": retry_after,
        })
        self.assertEqual(response.headers["Retry-After"], str(retry_after))
        return retry_after


class AuthLimitTests(RateLimitTestCase):
    def test_sixth_login_per_minute_is_429_and_stays_429(self):
        for _ in range(5):
            self.assertEqual(self.client.post("/auth/login", json=LOGIN).status_code, 200)
        first = self.assert_rate_limited(self.client.post("/auth/login", json=LOGIN))
        second = self.assert_rate_limited(self.client.post("/auth/login", json=LOGIN))
        self.assertLessEqual(second, first)
        self.assertLessEqual(first, 60)
        self.assertEqual(self.supabase.call_count, 5)  # nothing reaches Supabase once limited

    def test_429_carries_cors_headers_and_exposes_retry_after(self):
        headers = {"Origin": "http://localhost:5173"}
        for _ in range(5):
            self.client.post("/auth/login", json=LOGIN, headers=headers)
        response = self.client.post("/auth/login", json=LOGIN, headers=headers)
        self.assert_rate_limited(response)
        self.assertEqual(response.headers["access-control-allow-origin"], "http://localhost:5173")
        self.assertIn("Retry-After", response.headers["access-control-expose-headers"])

    def test_login_email_limit_applies_across_ips_and_normalizes_email(self):
        current_ip = {"value": "10.0.0.1"}
        with patch.object(rate_limit, "client_ip", side_effect=lambda request: current_ip["value"]):
            for index in range(10):
                current_ip["value"] = f"10.0.0.{index}"
                email = ["A@Example.com", " a@example.com "][index % 2]
                response = self.client.post("/auth/login", json={"email": email, "password": "pw"})
                self.assertEqual(response.status_code, 200)
            current_ip["value"] = "10.0.0.99"
            self.assert_rate_limited(self.client.post("/auth/login", json=LOGIN))
            current_ip["value"] = "10.0.0.98"
            other = self.client.post("/auth/login", json={"email": "b@example.com", "password": "pw"})
            self.assertEqual(other.status_code, 200)

    def test_login_twenty_per_hour_per_ip(self):
        # 5/minute is checked first, so spread the hits over fake "minutes" by resetting only that window.
        with patch.dict(rate_limit.BUCKETS, {"auth_login_ip": rate_limit.parse_many("20/hour")}):
            for index in range(20):
                response = self.client.post(
                    "/auth/login", json={"email": f"user{index}@example.com", "password": "pw"})
                self.assertEqual(response.status_code, 200)
            self.assert_rate_limited(
                self.client.post("/auth/login", json={"email": "user99@example.com", "password": "pw"}))

    def test_signup_fourth_per_hour(self):
        self.supabase.return_value = upstream(200, {"id": "u", "email": "n@example.com"})
        body = {"email": "n@example.com", "password": "longenough1"}
        for _ in range(3):
            self.assertEqual(self.client.post("/auth/signup", json=body).status_code, 200)
        self.assert_rate_limited(self.client.post("/auth/signup", json=body))

    def test_refresh_thirty_first_per_minute(self):
        for _ in range(30):
            self.assertEqual(self.client.post("/auth/refresh", json={"refresh_token": "r"}).status_code, 200)
        self.assert_rate_limited(self.client.post("/auth/refresh", json={"refresh_token": "r"}))

    def test_verify_email_eleventh_per_hour(self):
        for _ in range(10):
            self.assertEqual(self.client.post("/auth/verify-email", json={"token_hash": "h"}).status_code, 200)
        self.assert_rate_limited(self.client.post("/auth/verify-email", json={"token_hash": "h"}))

    def test_buckets_are_independent(self):
        for _ in range(3):
            self.client.post("/auth/signup", json={"email": "n@example.com", "password": "longenough1"})
        self.assert_rate_limited(
            self.client.post("/auth/signup", json={"email": "n@example.com", "password": "longenough1"}))
        self.assertEqual(self.client.post("/auth/login", json=LOGIN).status_code, 200)


class AiLimitTests(RateLimitTestCase):
    CHAT = {"messages": [{"role": "user", "content": "hi"}]}

    def setUp(self):
        super().setUp()
        self.users = {"token-a": "user-a", "token-b": "user-b"}

        def fake_user(method, path, payload=None, token=None, params=None):
            return upstream(200, {"id": self.users[token]})

        for target in ("app.dependencies.auth.supabase_auth_request",):
            patcher = patch(target, side_effect=fake_user)
            patcher.start()
            self.addCleanup(patcher.stop)
        for target, value in (
            ("app.routes.ai.generate_chat_reply", {"reply": "ok", "model": "m"}),
            ("app.routes.diary.request_correction", {"corrected": "x"}),
        ):
            patcher = patch(target, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = patch("app.dependencies.auth.get_authenticated_user", side_effect=lambda token: {"id": self.users[token]})
        patcher.start()
        self.addCleanup(patcher.stop)

    def chat(self, token="token-a"):
        return self.client.post("/ai/chat", json=self.CHAT, headers={"Authorization": f"Bearer {token}"})

    def correct(self, token="token-a"):
        return self.client.post(
            "/diary/correct", json={"text": "hello"}, headers={"Authorization": f"Bearer {token}"})

    def test_twenty_first_request_is_429_per_user_not_per_ip(self):
        for _ in range(20):
            self.assertEqual(self.chat().status_code, 200)
        self.assert_rate_limited(self.chat())
        self.assertEqual(self.chat("token-b").status_code, 200)  # same IP, other user

    def test_ai_and_diary_correct_share_one_bucket(self):
        for index in range(20):
            response = self.chat() if index % 2 else self.correct()
            self.assertEqual(response.status_code, 200, response.text)
        self.assert_rate_limited(self.correct())
        self.assert_rate_limited(self.chat())

    def test_rejected_before_streaming_starts(self):
        for _ in range(20):
            self.chat()
        response = self.client.post(
            "/ai/chat/stream", json=self.CHAT, headers={"Authorization": "Bearer token-a"})
        self.assert_rate_limited(response)
        self.assertEqual(response.headers["content-type"], "application/json")

    def test_missing_token_still_gets_401(self):
        response = self.client.post("/ai/chat", json=self.CHAT)
        self.assertEqual(response.status_code, 401)


class DefaultAndExemptionTests(RateLimitTestCase):
    def test_health_is_exempt(self):
        for _ in range(150):
            self.assertEqual(self.client.get("/health").status_code, 200)

    def test_default_limit_is_120_per_minute(self):
        for _ in range(120):
            self.assertEqual(self.client.get("/").status_code, 200)
        self.assert_rate_limited(self.client.get("/"))

    def test_preflight_is_never_limited(self):
        headers = {
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        }
        for _ in range(40):
            self.assertEqual(self.client.options("/auth/login", headers=headers).status_code, 200)
        self.assertEqual(self.client.post("/auth/login", json=LOGIN).status_code, 200)

    def test_fails_open_when_storage_is_down(self):
        with patch.object(rate_limit, "_exceeded_waits", side_effect=ConnectionError("redis down")):
            for _ in range(10):
                self.assertEqual(self.client.post("/auth/login", json=LOGIN).status_code, 200)


class FailureOnlyBucketTests(unittest.TestCase):
    """Mechanism for POST /auth/change-password (only failed current-password checks count)."""

    def test_only_recorded_failures_consume_the_budget(self):
        key = "user:abc"
        for _ in range(20):  # successful attempts only check, never count
            rate_limit.ensure_not_limited(("auth_change_password", key))
        for _ in range(5):
            rate_limit.ensure_not_limited(("auth_change_password", key))
            rate_limit.record_failure("auth_change_password", key)
        with self.assertRaises(ApiError) as caught:
            rate_limit.ensure_not_limited(("auth_change_password", key))
        self.assertEqual(caught.exception.status_code, 429)
        self.assertEqual(caught.exception.code, "rate_limited")
        self.assertGreaterEqual(caught.exception.extra["retry_after"], 1)
        rate_limit.ensure_not_limited(("auth_change_password", "user:other"))


if __name__ == "__main__":
    unittest.main()
