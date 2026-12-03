# Backend change request — OAuth Google (PKCE, orchestrated by the backend)

**Requested by:** frontend (ticket C4: login page "Continue with Google", new `/auth/callback` page, `authStore`)
**Date:** 2026-11-30
**Scope:** `backend/app/routes/auth.py`, `backend/app/services/auth.py`, `backend/app/models/auth.py`,
`backend/app/config.py` (two allowlists). No schema change. Supabase and Google console configuration (below).

## Why

Login is email/password only. We want "Sign in with Google". The frontend never talks to Supabase, so the
backend builds the Supabase authorize URL and performs the PKCE code exchange. Only Google for now
(Facebook and Apple are out).

Flow:

1. Frontend generates `code_verifier` (random, kept in `sessionStorage`) and `code_challenge = base64url(SHA256(verifier))` (S256, no padding).
2. `GET /auth/oauth/google?redirect_to=...&code_challenge=...` returns `{ url }`; frontend does `window.location = url`.
3. Google, then Supabase, then redirect to `redirect_to?code=<auth_code>` (or `?error=...&error_description=...`).
4. `/auth/callback` reads `code`, then `POST /auth/oauth/exchange { auth_code, code_verifier }`, which returns `{ user, session }`, same as `/auth/login`. The frontend stores the tokens exactly as after a login.

## PREREQUISITE (security): deploy C2 first

`2026-11-30-auth-validation-backend-contract.md` must be deployed **before** this one. Today
`signup_with_email` (`services/auth.py`) creates users through the admin API with `email_confirm: True`, so
nobody proves they own the email. An attacker can pre-register `victim@gmail.com` with their own password.
Supabase links an OAuth identity to an existing user with the same **verified** email automatically. When
the victim then signs in with Google, the identity is attached to the attacker's account, and the attacker's
password still works: account takeover.

The backend agent must verify the identity-linking behaviour of the project (Auth settings, GoTrue version)
and **not ship this contract until signups no longer create confirmed accounts for unproven emails**
(C2). See "Same email as an existing account" for the expected behaviour.

## 1. `GET /auth/oauth/{provider}`

Public (no Bearer). Does not call Supabase; it only builds a URL.

| Param | In | Required | Rules |
|---|---|---|---|
| `provider` | path | yes | allowlist `{"google"}` |
| `redirect_to` | query | yes | exact match against `OAUTH_REDIRECT_ALLOWLIST` |
| `code_challenge` | query | yes | 43 to 128 chars, `[A-Za-z0-9_-]` (base64url of a SHA-256 is 43 chars) |

`OAUTH_REDIRECT_ALLOWLIST` (setting, comma-separated env var, exact string comparison, no prefix or
wildcard matching, no userinfo or fragment):

```
https://sachi.maxence-fromentin.fr/auth/callback
http://localhost:5173/auth/callback
```

Order of checks: provider first, then redirect_to, then code_challenge.

Request:

```
GET /auth/oauth/google?redirect_to=https%3A%2F%2Fsachi.maxence-fromentin.fr%2Fauth%2Fcallback&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
```

Response 200 (build the query with `urllib.parse.urlencode`, parameters in this order):

```json
{
  "url": "https://<project>.supabase.co/auth/v1/authorize?provider=google&redirect_to=https%3A%2F%2Fsachi.maxence-fromentin.fr%2Fauth%2Fcallback&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=s256"
}
```

`<project>.supabase.co` is `settings.supabase_url` (rstrip `/`). `code_challenge_method` is always `s256`;
the client cannot choose it.

Errors (all use the standard FastAPI envelope plus a `code` key; the exception handler must emit
`{ "detail": str, "code": str }` at top level, not nested under `detail`):

```json
// 400 unknown provider (facebook, apple, anything else)
{ "detail": "Unsupported OAuth provider", "code": "unsupported_provider" }

// 400 redirect_to not in the allowlist
{ "detail": "Redirect URL not allowed", "code": "invalid_redirect" }
```

Missing `redirect_to` or `code_challenge`, or a malformed `code_challenge`: FastAPI default 422 (missing) or
400 `{ "detail": "Invalid code challenge", "code": "invalid_code_challenge" }` (malformed).

## 2. `POST /auth/oauth/exchange`

Public (no Bearer).

Body (`OAuthExchangeRequest`):

```json
{ "auth_code": "<code from ?code=>", "code_verifier": "<verifier from sessionStorage>" }
```

Both `str`, `min_length=1`; `code_verifier` `min_length=43, max_length=128`.

Backend calls Supabase with the anon key (`supabase_auth_request`):

```
POST {SUPABASE_URL}/auth/v1/token?grant_type=pkce
{ "auth_code": "...", "code_verifier": "..." }
```

Response 200, **same shape as `/auth/login`** (`login_with_email`): `session` is the raw Supabase token
payload, `user` is `session.user`:

```json
{
  "session": {
    "access_token": "eyJ...",
    "token_type": "bearer",
    "expires_in": 3600,
    "expires_at": 1764500000,
    "refresh_token": "abc...",
    "user": { "id": "uuid", "email": "someone@gmail.com", "app_metadata": { "provider": "google", "providers": ["google"] }, "user_metadata": { "full_name": "...", "avatar_url": "..." } },
    "provider_token": "..."
  },
  "user": { "id": "uuid", "email": "someone@gmail.com", "app_metadata": { "provider": "google" }, "user_metadata": { } }
}
```

Do **not** forward `provider_token` / `provider_refresh_token` (Google access tokens) to the client: strip them
from `session` before returning.

Profile row. The table is `public.profile` (singular; see `init_japanapp.sql`), no DB trigger creates it,
and `get_authenticated_user` today only tolerates a missing row (returns the bare auth user). After a
successful exchange, make sure the row exists:

```sql
INSERT INTO public.profile (id, display_name, avatar_url)
VALUES (%s, %s, %s)
ON CONFLICT (id) DO NOTHING
```

with `display_name = user_metadata.full_name or name` and `avatar_url = user_metadata.avatar_url or picture`
(both may be null). Never overwrite an existing row. A failure of this insert must not fail the login
(log it, return the session anyway). Existing email/password users have no profile row either today, so
this is consistent with `/auth/me`.

Errors:

```json
// 400 any Supabase 4xx (bad/expired/reused code, wrong verifier), or a malformed body field
{ "detail": "OAuth sign-in failed. Please try again.", "code": "oauth_exchange_failed" }
```

- Do not leak Supabase's error text in `detail`; log it server-side.
- Supabase 5xx or `httpx.RequestError`: 503 `{ "detail": "Sign-in unavailable", "code": "auth_unavailable" }`
  (same spirit as `refresh_session`; `auth_unavailable` is the single 503 code for all auth endpoints, see
  `2026-11-30-password-reset-backend-contract.md`).
- A Supabase 429, or our own limiter: the normalized 429 from `2026-11-30-rate-limit-backend-contract.md`
  (`code: "rate_limited"`), never `oauth_exchange_failed`.
- Auth codes are single use and short-lived (about 5 minutes); a retry with the same code fails with `oauth_exchange_failed`. The frontend restarts the flow.

## Same email as an existing account (documented behaviour)

Expected after C2 is deployed (agent to confirm against the real project and document the result here or in
the backend notes):

| Existing account for that email | Result |
|---|---|
| none | New user created by Supabase, `{ user, session }` returned, profile row inserted. |
| email/password, **email confirmed** (through C2's verified flow) | Supabase links the Google identity to the same user (same `user.id`, `app_metadata.providers = ["email","google"]`). Sign-in works. Safe only because the email was proven. |
| email/password, **unconfirmed** | Must not be linked to or taken over by the Google identity; the pending unconfirmed account is replaced or ignored by Supabase. Verify this on the project. |

If the project's linking settings cannot guarantee this, fall back to rejecting the exchange with
400 `{ "detail": "An account with this email already exists. Sign in with your password.", "code": "oauth_exchange_failed" }`
when `user.app_metadata.providers` contains `email` and the account predates the exchange. Tell the frontend
which behaviour shipped.

Google only returns verified emails; Supabase marks the OAuth email as confirmed.

## Frontend callback handling (for the record)

- `?error=...` (user cancelled, access_denied): the frontend shows a message, no backend call.
- `?code=...`: `POST /auth/oauth/exchange`, then clears `code_verifier` from `sessionStorage` whatever the result.
- The returned `session.access_token` must work on `GET /auth/me` (Bearer), which re-validates against `/auth/v1/user`. No change needed there.

## Configuration

Google Cloud Console:
- Create an OAuth client of type "Web application".
- Scopes: `openid`, `email`, `profile` only (non-sensitive, so no Google verification is needed).
- Authorized redirect URI: `https://<project>.supabase.co/auth/v1/callback`.

Supabase dashboard:
- Auth > Providers > Google: enabled, with the client id and secret.
- Auth > URL Configuration > Redirect URLs: both
  `https://sachi.maxence-fromentin.fr/auth/callback` and `http://localhost:5173/auth/callback`.
- Confirm that "Allow manual linking" is irrelevant (not used) and review automatic identity linking per the prerequisite.

Backend settings: add `oauth_redirect_allowlist` (list of the two URLs above, overridable by env). `supabase_url`
already exists. CORS: both front origins are already needed for the other routes; no change.

## Rate limiting

`GET /auth/oauth/{provider}` and `POST /auth/oauth/exchange` share one "auth" bucket per client IP. The value
is defined only in the table of `2026-11-30-rate-limit-backend-contract.md` (section 2; currently 10/minute
per IP). Do not hardcode a different number here.

## Acceptance criteria

- `GET /auth/oauth/facebook?...` returns 400 `unsupported_provider`.
- `GET /auth/oauth/google?redirect_to=https://evil.example/cb&...` returns 400 `invalid_redirect`.
- `GET /auth/oauth/google` with a valid redirect and challenge returns the Supabase authorize URL above.
- A full flow gives an exchange response whose `session.access_token` is accepted by `GET /auth/me`.
- A bad code or verifier returns 400 `oauth_exchange_failed`.
- Supabase unreachable on exchange returns 503 with `code: "auth_unavailable"`.
- Exceeding the auth bucket returns the normalized 429 (`code: "rate_limited"`, `retry_after`, `Retry-After`).
- Same-email behaviour matches the table above and is confirmed by the backend agent.

## Out of scope

- Facebook, Apple, other providers.
- Account linking UI, unlinking identities.
- Storing Google provider tokens or calling Google APIs.

## Changelog

- 503 code unified: `oauth_unavailable` replaced by `auth_unavailable` (same code on every auth endpoint).
- Rate limiting section now points to the table in `2026-11-30-rate-limit-backend-contract.md` (shared auth
  bucket for both OAuth routes) instead of "default limit"; normalized 429 documented for exchange.
- Acceptance criteria added for 503 and 429.
