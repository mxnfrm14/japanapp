# Backend change request — Auth validation, error shape, e-mail verification (ticket C2)

**Requested by:** frontend (`Login` / `Signup` pages, `services/api.js` error handling)
**Date:** 2026-11-30
**Scope:** `backend/app/models/auth.py`, `backend/app/services/auth.py`, `backend/app/routes/auth.py`,
`backend/app/main.py` (exception handlers), `backend/app/config.py` (`frontend_url`, defined in
`2026-11-30-password-reset-backend-contract.md`). Supabase dashboard settings (no schema change).

**Prerequisite of `2026-11-30-oauth-google-backend-contract.md`.** Do not enable Google OAuth before this
contract is deployed (see "Security" below).

Rate limit values live in `2026-11-30-rate-limit-backend-contract.md` (section 2), which is the source of truth.

## Why

1. **No password policy.** `SignUpRequest.password` is a bare `str`. Only Supabase's own minimum applies
   (6 by default).
2. **Unreadable validation errors.** A Pydantic failure returns FastAPI's default 422, where `detail` is an
   **array** of objects. Every other error in the API has `detail` as a string. The frontend shows
   `"[object Object]"`.
3. **Security: signup skips e-mail verification.** `signup_with_email` calls the admin API with the service
   key and forces `email_confirm: True`. As a result:
   - no confirmation e-mail is ever sent, and Supabase's per-address/IP rate limits don't apply;
   - anyone can create a confirmed account on a third party's address (squatting);
   - once Google OAuth is on, Supabase can automatically link a Google identity with the same verified
     e-mail to that pre-created account, which lets an attacker who pre-registered a victim's address keep
     a known password on the account the victim later signs into (account takeover).

## Current code (for reference)

`backend/app/models/auth.py`:

```python
class LoginRequest(BaseModel):
    email: EmailStr
    password: str

class SignUpRequest(BaseModel):
    email: EmailStr
    password: str
```

`backend/app/services/auth.py`:

```python
def _get_error_detail(response) -> str:
    ...
    return body.get("error_description") or body.get("msg") or body.get("error") or "Request failed"

def signup_with_email(email: str, password: str) -> dict[str, Any]:
    response = supabase_admin_request(
        "POST",
        "/auth/v1/admin/users",
        payload={"email": email.strip().lower(), "password": password, "email_confirm": True},
    )
    if response.status_code >= 400:
        raise HTTPException(status_code=response.status_code, detail=_get_error_detail(response))
    data = response.json()
    return {"session": None, "user": data.get("user") or data}
```

`login_with_email` raises `HTTPException(status_code=response.status_code, detail=_get_error_detail(response))`
on any Supabase error, so the `error_code` Supabase sends (e.g. `email_not_confirmed`) is dropped.

## 1. Request models

```python
class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)          # existing accounts may have 6-char passwords

class SignUpRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)   # 72 = bcrypt byte limit

class VerifyEmailRequest(BaseModel):
    token_hash: str = Field(min_length=1)
```

Login must NOT enforce 8: accounts created under the old policy must still sign in.
`max_length=72` counts characters; bcrypt truncates at 72 **bytes**, so also reject with the same 422 shape
when `len(password.encode("utf-8")) > 72` (a `field_validator` is fine).

Supabase dashboard: **Auth > Providers > Email > Minimum password length = 8** (keeps the two layers
consistent; the API check is the one the user sees).

## 2. Normalized error shape

Every error produced by the auth routes (and ideally the whole API) must be:

```json
{ "detail": "<human-readable text>", "code": "<machine_code>", "errors": [ ... ] }
```

- `detail`: always a **string**. This is what the frontend displays.
- `code`: stable machine code (see table). Always present on errors from the handlers below.
- `errors`: only on `validation_error`; the raw per-field list.

### 2a. 422 handler

Register in `app/main.py`:

```python
@app.exception_handler(RequestValidationError)
async def validation_handler(request, exc):
    errors = [
        {"field": ".".join(str(p) for p in e["loc"] if p not in ("body", "query", "path")),
         "message": e["msg"], "type": e["type"]}
        for e in exc.errors()
    ]
    detail = "; ".join(f'{x["field"]}: {x["message"]}' if x["field"] else x["message"] for x in errors)
    return JSONResponse(status_code=422, content={"detail": detail, "code": "validation_error", "errors": errors})
```

Do not echo the submitted values (`input`, `ctx`) in `errors`: they may contain the password.
Preferred: map the common cases to friendly French-neutral/English text, e.g. password too short ->
`"Password must be at least 8 characters"`, bad e-mail -> `"Enter a valid email address"`; fall back to
Pydantic's `msg`.

Example, `POST /auth/signup` with `{"email": "a@example.com", "password": "1234567"}`:

```http
HTTP/1.1 422
{
  "detail": "Password must be at least 8 characters",
  "code": "validation_error",
  "errors": [
    { "field": "password", "message": "Password must be at least 8 characters", "type": "string_too_short" }
  ]
}
```

Example, `{"email": "a@b", "password": "longenough1"}`:

```http
HTTP/1.1 422
{
  "detail": "Enter a valid email address",
  "code": "validation_error",
  "errors": [
    { "field": "email", "message": "Enter a valid email address", "type": "value_error" }
  ]
}
```

### 2b. `HTTPException` keeps `detail` as a string, adds `code`

Auth errors forwarded from Supabase must carry its `error_code` as `code`. Update `_get_error_detail` into a
helper returning both, and raise with a body of `{ "detail": ..., "code": ... }` (via a small custom
exception or `JSONResponse` handler for `HTTPException` with dict detail). Codes the frontend relies on:

| HTTP | `code` | Meaning |
|---|---|---|
| 422 | `validation_error` | Request body/query invalid |
| 400 or 403 | `email_not_confirmed` | Login before the confirmation link was clicked |
| 400 | `invalid_credentials` | Wrong e-mail/password (Supabase `invalid_credentials`) |
| 400 | `invalid_or_expired_token` | `POST /auth/verify-email` with a bad, expired or already used `token_hash` |
| 429 | `rate_limited` | Our limiter or a normalized Supabase 429 (see `2026-11-30-rate-limit-backend-contract.md`) |
| 4xx | `weak_password` | Supabase rejected the password policy |
| 503 | `auth_unavailable` | Supabase unreachable or 5xx (same code on every auth endpoint) |
| any other | Supabase `error_code`, else `request_failed` | |

Supabase's own `over_email_send_rate_limit` / `over_request_rate_limit` are NOT passed through any more: they
are normalized to the `rate_limited` 429 shape defined in the rate-limit contract.

Existing endpoints that raise plain `HTTPException(detail="...")` keep working: the frontend only needs
`detail` to be a string. `code` is additive.

## 3. Signup through the public flow (recommended)

Replace the admin call with the public endpoint, which sends the confirmation e-mail and applies Supabase's
rate limits and CAPTCHA settings:

```python
response = supabase_auth_request(
    "POST",
    "/auth/v1/signup",
    payload={"email": email.strip().lower(), "password": password},
    params={"redirect_to": f"{settings.frontend_url}/verify-email"},
)
```

(`supabase_auth_request` uses the anon key; no service key is involved.) `redirect_to` is a **query
parameter** of the REST API, not a body field (`email_redirect_to` is the name of the same option in
supabase-js; it maps to `?redirect_to=` on the wire). Its value is `<FRONTEND_URL>/verify-email`
(`https://sachi.maxence-fromentin.fr/verify-email` in production, `http://localhost:5173/verify-email` locally)
and it must be in the Redirect URLs allow-list (section 5).

**Do not rely on `{{ .ConfirmationURL }}`.** With a public signup that has no PKCE, GoTrue's confirmation link
goes through `/auth/v1/verify` and then redirects to the Site URL / `redirect_to` with
`#access_token=...&refresh_token=...` in the fragment (implicit flow). Tokens would land in the URL, the browser
history and possibly logs and extensions. The confirmation e-mail therefore uses the `token_hash` template
(section 5), and the frontend sends the hash to `POST /auth/verify-email` (section 3b), which keeps tokens out of
the URL.

Supabase response shapes to handle:

- **Confirmation required** (project setting "Confirm email" ON; this is the target state): HTTP 200 with a
  flat user object (`id`, `email`, `confirmed_at: null`, ...), no `access_token`.
- **Confirmation disabled**: HTTP 200 with a session (`access_token`, `refresh_token`, `user`, ...). Return
  it as a session (`confirmation_required: false`).
- **E-mail already registered**: Supabase deliberately returns HTTP 200 with an obfuscated user (to prevent
  account enumeration). Return the same `confirmation_required: true` body; do NOT reveal that the account
  exists. (Some versions return 422 `user_already_exists`; if so, map it to the same 200 response.)
- Errors (>= 400): raise through the normalized helper (`weak_password`, rate limits, ...).

Keep "Confirm email" **ON** in Auth > Providers > Email.

### Response: confirmation required (HTTP 200)

```json
{
  "user": { "id": "7b1c...-uuid", "email": "a@example.com", "confirmed_at": null },
  "session": null,
  "confirmation_required": true
}
```

The frontend then displays "check your e-mails". `user` may be trimmed to `{ id, email }`; the frontend does
not rely on other fields here.

### Response: confirmation not required (HTTP 200, only if the setting is turned OFF)

```json
{
  "user": { "id": "...", "email": "a@example.com" },
  "session": { "access_token": "...", "refresh_token": "...", "expires_in": 3600, "token_type": "bearer", "user": { } },
  "confirmation_required": false
}
```

(Same `{ user, session }` shape as `/auth/login`, plus the flag.)

### Profile row

Check that the `profile` row creation (trigger on `auth.users` or code in `services/profile.py`) works for
unconfirmed users created by the public flow. The admin path previously guaranteed the user existed before
any profile code ran; the public flow creates the `auth.users` row at signup too, so a trigger is fine, but
code that assumes a confirmed user must be checked.

## 3b. `POST /auth/verify-email`

Auth: none (public; the `token_hash` is the credential). Rate limit: see the table in
`2026-11-30-rate-limit-backend-contract.md` (10/hour per IP).

The confirmation e-mail links to `<FRONTEND_URL>/verify-email?token_hash=...&type=signup`. The frontend page
reads `token_hash` from the query string and calls this endpoint.

Request:

```json
{ "token_hash": "pkce_or_hash_from_email_link" }
```

- `token_hash`: string, `min_length=1`. `type` is fixed server-side and is not sent by the client.

Flow: `POST /auth/v1/verify` (anon key) with `{ "type": "signup", "token_hash": "<token_hash>" }`. Use
`"type": "email"` instead if the project's GoTrue version rejects `signup` (newer versions accept both; the
e-mail template's `type=signup` query value is only informational for the frontend). On success Supabase
confirms the user and returns a session. The token is consumed, so a second use fails.

Success, `200`, same shape as `/auth/login` (`session` is the Supabase token payload, `user` is `session["user"]`):

```json
{
  "user": { "id": "7b1c...-uuid", "email": "a@example.com", "email_confirmed_at": "2026-11-30T10:00:00Z" },
  "session": {
    "access_token": "...", "refresh_token": "...", "token_type": "bearer",
    "expires_in": 3600, "expires_at": 1764500000,
    "user": { "id": "7b1c...-uuid", "email": "a@example.com" }
  }
}
```

The frontend stores the tokens exactly as after a login. They travel only in this JSON body, never in a URL.

Errors:

| Status | Body | When |
|---|---|---|
| 400 | `{ "detail": "This confirmation link is invalid or has expired.", "code": "invalid_or_expired_token" }` | `/verify` returns any 4xx (invalid, expired, already used) |
| 422 | `{ "detail": "<text>", "code": "validation_error", "errors": [...] }` | missing or empty `token_hash` |
| 429 | rate-limit shape from `2026-11-30-rate-limit-backend-contract.md` | limiter or Supabase 429 |
| 503 | `{ "detail": "Verification service unavailable", "code": "auth_unavailable" }` | Supabase unreachable or 5xx |

Edge cases:

- Reused or expired link: 400 `invalid_or_expired_token`. If the user already confirmed through an earlier
  click, the frontend sends them to the login page.
- Do not log `token_hash` or the tokens.
- Unknown `token_hash` and expired `token_hash` are indistinguishable on purpose.

## 4. Login before confirmation

Supabase answers `POST /auth/v1/token?grant_type=password` for an unconfirmed user with HTTP 400 and body
`{ "code": 400, "error_code": "email_not_confirmed", "msg": "Email not confirmed" }`. Forward it as:

```http
HTTP/1.1 400
{
  "detail": "Email not confirmed. Check your inbox for the confirmation link.",
  "code": "email_not_confirmed"
}
```

(400 or 403 are both acceptable to the frontend, which keys off `code`, not the status.) Wrong password
stays 400 with `"code": "invalid_credentials"` and `"detail": "Invalid login credentials"`.

Existing accounts created by the old admin flow have `email_confirmed_at` set and are unaffected.

## 5. Supabase configuration (dashboard, done by whoever has access)

**Auth > URL Configuration**
- Site URL: `https://sachi.maxence-fromentin.fr`
- Redirect URLs: `https://sachi.maxence-fromentin.fr/*` and `http://localhost:5173/*`, and in any case
  explicitly these exact entries, required by the e-mail flows:
  - `https://sachi.maxence-fromentin.fr/verify-email` and `http://localhost:5173/verify-email`
  - (`/reset-password` and `/auth/callback` are listed in their own contracts)

**Auth > Providers > Email**: Confirm email = ON; Minimum password length = 8.

**Auth > Emails > SMTP Settings** (custom SMTP via Resend; the built-in Supabase mailer is rate limited
to a few e-mails per hour and not meant for production):

| Field | Value |
|---|---|
| Host | `smtp.resend.com` |
| Port | `465` (SSL) or `587` (STARTTLS) |
| Username | `resend` |
| Password | a Resend API key (sending access only) |
| Sender e-mail | `noreply@sachi.maxence-fromentin.fr` |
| Sender name | e.g. `Sachi` |

**Auth > Emails > Templates > Confirm signup**: adapt subject and body (app name, short text). The link MUST be:

```
{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=signup
```

and **not** `{{ .ConfirmationURL }}` (that one ends in the implicit flow, with `#access_token=...` in the URL).
`{{ .RedirectTo }}` is the `redirect_to` the backend sends at signup (`<FRONTEND_URL>/verify-email`). Never
send a signup without `redirect_to`: the template would then fall back to the Site URL root.

Frontend note (for information, the backend must not depend on it): the frontend has a safeguard that erases
any `#access_token` from the URL hash at boot. That is only a last line of defense. The backend and the
templates must be configured so that tokens never appear in a URL in the first place.

**Resend domain `sachi.maxence-fromentin.fr`** (DNS zone at OVH). Add the records Resend displays for the
subdomain; typically:
- `resend._domainkey.sachi` TXT: DKIM public key (value given by Resend);
- `send.sachi` MX: feedback/bounce host given by Resend (priority 10);
- `send.sachi` TXT: SPF `v=spf1 include:amazonses.com ~all` (use the exact value Resend shows).

Rules:
- Do **not** modify the MX or SPF TXT records of the root domain `maxence-fromentin.fr`: an OVH mailbox
  already uses them. All Resend records live under the `sachi` / `send.sachi` labels.
- Check the root domain's DMARC record (`_dmarc.maxence-fromentin.fr` TXT). Subdomains inherit its policy
  (`sp=` tag). With DKIM-aligned sending from `sachi.…` it should pass; if the policy is `p=reject`,
  verify with a test message first. Add `_dmarc.sachi` only if a distinct subdomain policy is wanted.
- Wait for the domain to show "Verified" in Resend before switching Supabase to the custom SMTP.

## Acceptance criteria

1. `POST /auth/signup` with a 7-character password -> 422, `detail` is a string, `code: "validation_error"`.
2. `POST /auth/signup` with `email: "a@b"` -> 422, `detail` is a string, `code: "validation_error"`.
3. `POST /auth/signup` with a 73-byte password -> same 422 shape.
4. New valid signup -> 200 `{ user, session: null, confirmation_required: true }`; the e-mail arrives from
   `noreply@sachi.maxence-fromentin.fr`; the user stays unconfirmed (`email_confirmed_at` null) until the
   link is clicked.
5. `POST /auth/login` before clicking the link -> 400/403 with `code: "email_not_confirmed"`.
6. The confirmation e-mail link has the form `<FRONTEND_URL>/verify-email?token_hash=...&type=signup`, with no
   `access_token`, `refresh_token` or `#` fragment anywhere in the e-mail.
7. `POST /auth/verify-email { token_hash }` with the token from that e-mail -> 200 `{ user, session }`, same
   shape as `/auth/login`; the user is now confirmed and `session.access_token` is accepted by `GET /auth/me`.
8. Calling `POST /auth/verify-email` a second time with the same `token_hash`, or with garbage -> 400 with
   `code: "invalid_or_expired_token"`.
9. After confirmation, login succeeds with the usual `{ session, user }`.
10. Login with an existing 6-character password still works (no 422).
11. No call to `/auth/v1/admin/users` with `email_confirm: True` remains in the signup path.
12. No 422 response anywhere in the API has an array `detail`.
13. Following the confirmation link in a browser never puts a token in the address bar, at any step (check
    the redirect chain and the final URL).
14. 11th `POST /auth/verify-email` in an hour from one IP -> 429 `rate_limited`.
15. Supabase unreachable on `/auth/verify-email` -> 503 with `code: "auth_unavailable"`.

## Out of scope

- Google OAuth (separate contract `2026-11-30-oauth-google-backend-contract.md`; it depends on this one).
- Password reset flow and e-mail change.
- Forcing existing users to raise their password to 8 characters.

## Changelog

- Confirmation e-mail: replaced `{{ .ConfirmationURL }}` (implicit flow, tokens in the URL fragment) with
  `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=signup`; signup now sends `redirect_to=<FRONTEND_URL>/verify-email`.
- New endpoint `POST /auth/verify-email { token_hash }` (200 `{ user, session }` | 400 `invalid_or_expired_token`
  | 422 | 429 | 503 `auth_unavailable`), section 3b.
- `/verify-email` added to the Redirect URLs; frontend hash-clearing safeguard documented as not to be relied on.
- Error code table: added `invalid_or_expired_token`, `rate_limited`, `auth_unavailable`; Supabase rate-limit
  codes are normalized to `rate_limited` (rate-limit contract is the source of truth for values).
- Acceptance criteria 6 to 8 and 13 to 15 added (verification flow, no token in URL, rate limit, 503).
