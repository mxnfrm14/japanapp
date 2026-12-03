# Backend change request — Password reset and password change

**Requested by:** frontend (ticket C3: `ForgotPassword`, `ResetPassword` pages, Settings "change password")
**Date:** 2026-11-30
**Scope:** `backend/app/routes/auth.py`, `backend/app/services/auth.py`, `backend/app/models/auth.py`,
`backend/app/config.py` (new `frontend_url` setting). No schema change. Supabase dashboard configuration (below).

## Why

Nothing exists today to recover a lost password or to change one. `/auth/*` only has `login`, `signup`,
`me`, `refresh`, `logout`. We need three endpoints:

1. ask for a reset e-mail,
2. set a new password from the e-mail link,
3. change the password while signed in.

The frontend never talks to Supabase directly, so all three go through FastAPI, like the rest of `/auth`.

This contract builds on two sibling contracts at the repo root:

- `2026-11-30-rate-limit-backend-contract.md` for the 429 body and **every rate limit value** (section 2 of that
  file is the source of truth; the limits below only point to it).
- `2026-11-30-auth-validation-backend-contract.md` for the 422 body and the error `code` table.

If either one changes the shape or a value, it wins.

## Conventions reused from the existing code

- Supabase calls go through `supabase_auth_request` (anon key; pass `token=` for a user token) in `services/services.py`.
- Successful session responses are `{ "user": {...}, "session": {...} }`, as in `login_with_email`:
  `session` is the Supabase token payload (`access_token`, `refresh_token`, `expires_in`, `expires_at`, `token_type`, `user`)
  and `user` is `session["user"]`.
- Supabase errors are normalised by `_get_error_detail` (`error_description` / `msg` / `error`). The new
  endpoints add a machine-readable `code` next to `detail`, so the response body is
  `{ "detail": "<text>", "code": "<code>" }`. The frontend branches on `code`, never on `detail`.
- `httpx.RequestError` (Supabase unreachable) and Supabase 5xx map to 503
  `{ "detail": "Password service unavailable", "code": "auth_unavailable" }`. `auth_unavailable` is the single
  503 code for every auth endpoint (login, refresh, verify-email, reset/change password, OAuth).

## New setting

`FRONTEND_URL` in the backend env (`Settings.frontend_url: str`), without a trailing slash.
Production: `https://sachi.maxence-fromentin.fr`. Local: `http://localhost:5173`.

## 1. `POST /auth/forgot-password`

Auth: none (public).

Request:

```json
{ "email": "user@example.com" }
```

- `email`: `EmailStr`. Trim and lowercase before use (same as login).

Flow: `POST /auth/v1/recover?redirect_to=<FRONTEND_URL>/reset-password` with body `{ "email": "<email>" }`
(anon key; `redirect_to` as a query parameter, as GoTrue expects).

Response, **always** `200`:

```json
{ "success": true }
```

Anti-enumeration rules:

- Return the same 200 body whether the e-mail exists or not.
- Swallow every Supabase outcome: 4xx (unknown user, GoTrue's own per-user cooldown, SMTP error, Supabase 429),
  5xx and `httpx.RequestError`. Log it server-side, still return 200.
- No timing shortcut either: do not skip the Supabase call for malformed-but-valid addresses. Do not return
  early based on an existence check.
- The only non-200 answers are request-level: 422 for a malformed body and 429 from **our** rate limiter.

Rate limit: 3 per hour per IP **and** 3 per hour per normalised e-mail, as defined in the table of
`2026-11-30-rate-limit-backend-contract.md` (source of truth). Both counters apply; exceeding either returns
429. Count every request, including ones for unknown e-mails, so the limiter does not leak existence. The 429
follows the rate-limit contract exactly (`detail` is `"Too many requests, retry in N s"`, same N in
`retry_after` and in the `Retry-After` header):

```json
HTTP/1.1 429
Retry-After: 1800
{ "detail": "Too many requests, retry in 1800 s", "code": "rate_limited", "retry_after": 1800 }
```

`retry_after` is in seconds.

422 (shape from the auth-validation contract; `detail` is a text string):

```json
{
  "detail": "Invalid email address",
  "code": "validation_error",
  "errors": [ { "field": "email", "message": "Invalid email address" } ]
}
```

## 2. `POST /auth/reset-password`

Auth: none (the `token_hash` is the credential).

Request:

```json
{ "token_hash": "pkce_or_hash_from_email_link", "password": "new-password-1" }
```

- `token_hash`: string, `min_length=1`. Taken from the link query string `?token_hash=...&type=recovery`.
- `password`: string, **8 to 72 characters** (72 = bcrypt limit). 422 otherwise.

Flow:

1. `POST /auth/v1/verify` with `{ "type": "recovery", "token_hash": "<token_hash>" }` (anon key). On success
   Supabase returns a session (`access_token`, `refresh_token`, `user`, ...). The token is consumed here, so a
   second use fails.
2. `PUT /auth/v1/user` with `{ "password": "<password>" }` and `Authorization: Bearer <access_token from step 1>`.
3. Return the session from step 1 as `{ "user", "session" }`. After the PUT the session is still valid, so the
   frontend can sign the user in immediately. If the PUT response carries a newer `user`, use it for `user`.

Success, `200`, same shape as `/auth/login`:

```json
{
  "user": { "id": "…", "email": "user@example.com", "…": "…" },
  "session": {
    "access_token": "…", "refresh_token": "…", "token_type": "bearer",
    "expires_in": 3600, "expires_at": 1764500000,
    "user": { "id": "…", "email": "user@example.com" }
  }
}
```

Errors:

| Status | Body | When |
|---|---|---|
| 400 | `{ "detail": "This reset link is invalid or has expired.", "code": "invalid_or_expired_token" }` | `/verify` returns any 4xx (invalid, expired, already used) |
| 422 | `{ "detail": "<text>", "code": "validation_error", "errors": [...] }` | password length outside 8–72, missing field |
| 422 | same shape, `code: "validation_error"` | Supabase refuses the password at step 2 with 422 (`weak_password`, or "same as old password"). `detail` is Supabase's message, `errors: [{ "field": "password", "message": "..." }]` |
| 429 | `{ "detail": "Too many requests, retry in N s", "code": "rate_limited", "retry_after": N }` + `Retry-After: N` | limit defined in the rate-limit contract table (10/h per IP, stops token-hash guessing) |
| 503 | `{ "detail": "Password service unavailable", "code": "auth_unavailable" }` | Supabase unreachable or 5xx |

Edge cases:

- Reused link: second call returns 400 `invalid_or_expired_token` (the `/verify` step fails, nothing changes).
- If step 1 succeeds and step 2 fails on password rules, the token is already spent. The user must request a
  new link. The frontend handles this: on 422 it shows the message, and a following 400 sends the user back to
  "forgot password". Acceptable for now; do not try to work around it.
- `type` is fixed to `"recovery"` server-side. The client does not send it.
- Do not log `token_hash`, `password` or the tokens.

## 3. `POST /auth/change-password`

Auth: `Authorization: Bearer <access_token>` (`Depends(get_auth_token)`; the user e-mail comes from
`get_current_user` or `GET /auth/v1/user`). 401 `{ "detail": "Missing bearer token" | "Invalid or expired token" }`
as for every protected route.

Request:

```json
{ "current_password": "old-password-1", "new_password": "new-password-1" }
```

- `current_password`: string, `min_length=1` (do not apply the 8–72 rule, old passwords may predate it).
- `new_password`: string, **8 to 72 characters**.

Flow:

1. Resolve the user's e-mail from the bearer token.
2. Verify the current password: `POST /auth/v1/token?grant_type=password` with
   `{ "email": "<user email>", "password": "<current_password>" }`. Discard the resulting session. Any 4xx
   (`invalid_credentials`) means a wrong password.
3. `PUT /auth/v1/user` with `{ "password": "<new_password>" }` and the **caller's** bearer token.

Success, `200`:

```json
{ "success": true }
```

Errors:

| Status | Body | When |
|---|---|---|
| 400 | `{ "detail": "Current password is incorrect.", "code": "invalid_current_password" }` | step 2 refused |
| 401 | `{ "detail": "Invalid or expired token" }` | bad bearer |
| 422 | `{ "detail": "<text>", "code": "validation_error", "errors": [...] }` | `new_password` length, or Supabase `weak_password` / same-password refusal at step 3 |
| 429 | `{ "detail": "Too many requests, retry in N s", "code": "rate_limited", "retry_after": N }` + `Retry-After: N` | limit defined in the rate-limit contract table (5/h per user, counted on failed current-password checks, because this endpoint is a password oracle) |
| 503 | `{ "detail": "Password service unavailable", "code": "auth_unavailable" }` | Supabase unreachable or 5xx |

Edge cases:

- `new_password == current_password`: Supabase rejects it with 422; pass it through as `validation_error`.
- Existing sessions stay valid (Supabase default). The frontend keeps the current token, no re-login.
- The error must never be a 401 for a wrong current password: the frontend treats 401 as session expiry and
  would try to refresh and log the user out.

## Supabase configuration (dashboard, manual)

1. **Authentication > Email Templates > Reset Password**: link must be

   ```
   {{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery
   ```

   This avoids the implicit flow, where the access token lands in the URL fragment. Site URL must be
   `https://sachi.maxence-fromentin.fr`. For local testing, `redirect_to` plus the allow-list below is not enough
   with `{{ .SiteURL }}`; use `{{ .RedirectTo }}` in the template instead if local e-mails must point to
   `localhost:5173`:
   `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`. Prefer this variant everywhere, since the
   backend always sends `redirect_to=<FRONTEND_URL>/reset-password`. (The sign-up confirmation template follows
   the same pattern, see `2026-11-30-auth-validation-backend-contract.md`.)
2. **Authentication > URL Configuration > Redirect URLs**: add
   - `https://sachi.maxence-fromentin.fr/reset-password`
   - `http://localhost:5173/reset-password`
3. **Project Settings > Authentication > SMTP Settings**: custom SMTP via Resend.
   - Host `smtp.resend.com`, port `465` (or `587`), user `resend`, password = Resend API key
   - Sender `noreply@sachi.maxence-fromentin.fr` (domain verified in Resend: SPF, DKIM)
   - The built-in Supabase SMTP (about 2 mails/hour, team members only) is not enough.
   - Raise the Auth e-mail rate limit (Authentication > Rate Limits) above the default once custom SMTP is on,
     so Supabase's own limit is not tighter than ours.
4. Backend env: `FRONTEND_URL`.

## Acceptance criteria

- End to end: request reset, e-mail received, open link, set a new password, `/auth/login` with the new
  password works.
- Reusing the link: 400 `invalid_or_expired_token`.
- `forgot-password` with an unknown e-mail: 200 `{ "success": true }`, identical body.
- `forgot-password` 4th call within an hour from the same IP or for the same e-mail: 429 `rate_limited`, body
  exactly `{ "detail": "Too many requests, retry in N s", "code": "rate_limited", "retry_after": N }` with a
  matching `Retry-After: N` header.
- `change-password` with a wrong current password: 400 `invalid_current_password`.
- `reset-password` / `change-password` with a 7 or 73 character password: 422 `validation_error`.
- Supabase unreachable on any of the three endpoints (except `forgot-password`, which stays 200): 503
  `{ "detail": "Password service unavailable", "code": "auth_unavailable" }`.

## Out of scope

- E-mail change, MFA, "sign out other devices" after a password change.
- Localised e-mail templates (the template text is edited in the dashboard).

## Changelog

- Sibling contracts are referenced by path (they exist at the repo root); removed the "not in the repo yet" remark.
- 429 `detail` aligned with the rate-limit contract (`"Too many requests, retry in N s"`, `code: "rate_limited"`,
  `retry_after: N`, `Retry-After` header). The rate-limit contract is the source of truth for the shape and for
  all limit values; `reset-password` (10/h per IP) and `change-password` (5/h per user) are now defined there.
- 503 now carries a code: `{ "detail": "Password service unavailable", "code": "auth_unavailable" }`, unified
  across all auth contracts (oauth-google previously used `oauth_unavailable`).
