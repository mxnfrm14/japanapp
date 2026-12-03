"""Google OAuth (PKCE) endpoints. No network: Supabase and the DB are mocked."""

import os
import unittest
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlparse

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
    from app.config import settings
    from app.main import app


def upstream(status_code, body=None, headers=None):
    return Mock(status_code=status_code, json=lambda: body if body is not None else {}, headers=headers or {})


REDIRECT = "https://sachi.maxence-fromentin.fr/auth/callback"
CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"

GOOGLE_USER = {
    "id": "u1",
    "email": "someone@gmail.com",
    "app_metadata": {"provider": "google", "providers": ["google"]},
    "user_metadata": {"full_name": "Some One", "avatar_url": "https://img/x.png"},
}


def google_session(**overrides):
    session = {
        "access_token": "acc",
        "refresh_token": "ref",
        "expires_in": 3600,
        "provider_token": "google-access",
        "provider_refresh_token": "google-refresh",
        "user": GOOGLE_USER,
    }
    session.update(overrides)
    return session


class AuthorizeTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def get(self, provider="google", **params):
        params.setdefault("redirect_to", REDIRECT)
        params.setdefault("code_challenge", CHALLENGE)
        return self.client.get(f"/auth/oauth/{provider}", params=params)

    def test_builds_supabase_url(self):
        response = self.get()
        self.assertEqual(response.status_code, 200)
        url = response.json()["url"]
        parsed = urlparse(url)
        self.assertEqual(f"{parsed.scheme}://{parsed.netloc}{parsed.path}", "https://example.invalid/auth/v1/authorize")
        self.assertEqual(
            list(parse_qs(parsed.query).items()),
            [
                ("provider", ["google"]),
                ("redirect_to", [REDIRECT]),
                ("code_challenge", [CHALLENGE]),
                ("code_challenge_method", ["s256"]),
            ],
        )
        self.assertIn("redirect_to=https%3A%2F%2Fsachi.maxence-fromentin.fr%2Fauth%2Fcallback", url)

    def test_localhost_default_is_allowed(self):
        self.assertEqual(self.get(redirect_to="http://localhost:5173/auth/callback").status_code, 200)

    def test_unsupported_provider(self):
        for provider in ("facebook", "apple", "github"):
            response = self.get(provider)
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.json(), {"detail": "Unsupported OAuth provider", "code": "unsupported_provider"})

    def test_provider_is_checked_before_redirect(self):
        self.assertEqual(self.get("facebook", redirect_to="https://evil.example/cb").json()["code"], "unsupported_provider")

    def test_redirect_must_match_exactly(self):
        for redirect in (
            "https://evil.example/cb",
            REDIRECT + "/",
            REDIRECT + "?x=1",
            REDIRECT + "#frag",
            "https://user@sachi.maxence-fromentin.fr/auth/callback",
            "https://sachi.maxence-fromentin.fr.evil.example/auth/callback",
            "https://sachi.maxence-fromentin.fr/auth/callback/../x",
        ):
            with self.subTest(redirect=redirect):
                response = self.get(redirect_to=redirect)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {"detail": "Redirect URL not allowed", "code": "invalid_redirect"})

    def test_malformed_code_challenge(self):
        for challenge in ("short", "a" * 42, "a" * 129, "a" * 42 + "+", "a" * 42 + "=", "a" * 42 + " "):
            with self.subTest(challenge=challenge):
                response = self.get(code_challenge=challenge)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {"detail": "Invalid code challenge", "code": "invalid_code_challenge"})

    def test_challenge_length_bounds_accepted(self):
        for challenge in ("a" * 43, "a" * 128):
            self.assertEqual(self.get(code_challenge=challenge).status_code, 200)

    def test_missing_params_are_422(self):
        self.assertEqual(self.client.get("/auth/oauth/google").status_code, 422)
        self.assertEqual(self.client.get("/auth/oauth/google", params={"redirect_to": REDIRECT}).status_code, 422)

    def test_allowlist_is_configurable(self):
        with patch.object(settings, "oauth_redirect_allowlist", "https://a.example/cb, https://b.example/cb"):
            self.assertEqual(self.get(redirect_to="https://b.example/cb").status_code, 200)
            self.assertEqual(self.get(redirect_to=REDIRECT).status_code, 400)

    def test_shares_ip_bucket_with_exchange(self):
        for _ in range(10):
            self.assertEqual(self.get().status_code, 200)
        response = self.get()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()["code"], "rate_limited")
        self.assertEqual(response.headers["Retry-After"], str(response.json()["retry_after"]))
        exchange = self.client.post("/auth/oauth/exchange", json={"auth_code": "c", "code_verifier": VERIFIER})
        self.assertEqual(exchange.status_code, 429)


class ExchangeTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        patcher = patch("app.services.auth.supabase_auth_request")
        self.supabase = patcher.start()
        self.addCleanup(patcher.stop)
        patcher = patch("app.services.auth.ensure_profile")
        self.ensure_profile = patcher.start()
        self.addCleanup(patcher.stop)

    def post(self, auth_code="code", verifier=VERIFIER):
        return self.client.post("/auth/oauth/exchange", json={"auth_code": auth_code, "code_verifier": verifier})

    def test_success_strips_provider_tokens_and_creates_profile(self):
        self.supabase.return_value = upstream(200, google_session())
        response = self.post()
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["user"], GOOGLE_USER)
        self.assertNotIn("provider_token", body["session"])
        self.assertNotIn("provider_refresh_token", body["session"])
        self.assertEqual(body["session"]["access_token"], "acc")
        self.assertEqual(body["session"]["user"], GOOGLE_USER)
        self.supabase.assert_called_once_with(
            "POST", "/auth/v1/token?grant_type=pkce", payload={"auth_code": "code", "code_verifier": VERIFIER}
        )
        self.ensure_profile.assert_called_once_with("u1", "Some One", "https://img/x.png")

    def test_profile_falls_back_to_name_and_picture(self):
        user = {**GOOGLE_USER, "user_metadata": {"name": "N", "picture": "p"}}
        self.supabase.return_value = upstream(200, google_session(user=user))
        self.assertEqual(self.post().status_code, 200)
        self.ensure_profile.assert_called_once_with("u1", "N", "p")

    def test_profile_failure_does_not_fail_login(self):
        self.ensure_profile.side_effect = RuntimeError("db down")
        self.supabase.return_value = upstream(200, google_session())
        response = self.post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["session"]["access_token"], "acc")

    def test_supabase_4xx_is_generic_400_without_leaking_text(self):
        self.supabase.return_value = upstream(400, {"error_code": "bad_code_verifier", "msg": "secret internal text"})
        response = self.post()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"detail": "OAuth sign-in failed. Please try again.", "code": "oauth_exchange_failed"})
        self.assertNotIn("secret", response.text)
        self.ensure_profile.assert_not_called()

    def test_bad_verifier_shape_is_400_without_supabase_call(self):
        for verifier in ("short", "a" * 129, "a" * 42 + "!"):
            with self.subTest(verifier=verifier):
                response = self.post(verifier=verifier)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json()["code"], "oauth_exchange_failed")
        self.supabase.assert_not_called()

    def test_missing_fields_are_422(self):
        response = self.client.post("/auth/oauth/exchange", json={"auth_code": ""})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["code"], "validation_error")

    def test_unavailable(self):
        for effect in (httpx.ConnectError("down"), [upstream(500)], [upstream(502)]):
            with self.subTest(effect=effect):
                self.supabase.reset_mock(side_effect=True, return_value=True)
                self.supabase.side_effect = effect
                response = self.post()
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json(), {"detail": "Sign-in unavailable", "code": "auth_unavailable"})

    def test_supabase_429_is_rate_limited(self):
        self.supabase.return_value = upstream(429, {"error_code": "over_request_rate_limit"}, {"Retry-After": "30"})
        response = self.post()
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.json()["code"], "rate_limited")
        self.assertEqual(response.headers["Retry-After"], "30")

    def test_existing_email_identity_is_rejected_and_session_revoked(self):
        linked = {**GOOGLE_USER, "app_metadata": {"provider": "email", "providers": ["email", "google"]}}
        self.supabase.side_effect = [upstream(200, google_session(user=linked)), upstream(204)]
        response = self.post()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json(),
            {
                "detail": "An account with this email already exists. Sign in with your password.",
                "code": "oauth_exchange_failed",
            },
        )
        self.assertNotIn("access_token", response.text)
        logout = self.supabase.call_args_list[1]
        self.assertEqual(logout.args[:2], ("POST", "/auth/v1/logout"))
        self.assertEqual(logout.kwargs["token"], "acc")
        self.ensure_profile.assert_not_called()

    def test_revoke_failure_still_rejects(self):
        linked = {**GOOGLE_USER, "app_metadata": {"providers": ["email", "google"]}}
        self.supabase.side_effect = [upstream(200, google_session(user=linked)), httpx.ConnectError("down")]
        self.assertEqual(self.post().status_code, 400)


if __name__ == "__main__":
    unittest.main()
