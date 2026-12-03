# Backend change request — API rate limiting (auth first) and a normalized 429

**Requested by:** frontend (`services/api.js`, `stores/authStore.js`, login/signup/forgot-password pages)
**Date:** 2026-11-30
**Scope:** `backend/pyproject.toml` (new dependency), `backend/app/main.py`, a new
`backend/app/middleware/rate_limit.py` (the existing `middleware/middleware.py` is empty), `backend/app/routes/auth.py`,
`backend/app/routes/ai.py`, `backend/app/routes/diary.py`, `backend/app/services/auth.py`, start command
(`backend/start.sh` / Docker `CMD`). No schema change.

**This contract is the single source of truth for every rate limit value and for the 429 shape.** The sibling
contracts (`2026-11-30-auth-validation-backend-contract.md`, `2026-11-30-password-reset-backend-contract.md`,
`2026-11-30-oauth-google-backend-contract.md`) refer to the table in section 2 instead of defining their own
numbers. If they ever disagree, this file wins.

## Why

There is no rate limiting today: `slowapi` is not in `pyproject.toml`, `middleware/middleware.py` is empty, and
`main.py` mounts only `CORSMiddleware`.

Worse, every Supabase Auth call (`/auth/v1/token`, `/auth/v1/admin/users`, `/auth/v1/user`) leaves from the
**server's IP**. Supabase's own IP-based limits on `/token` are therefore shared by all users. One attacker
hammering `POST /auth/login` can exhaust that budget and block login for everybody. Limits must be enforced
on our side, per real client, before the call reaches Supabase. Credential stuffing and AI-cost abuse
(`/ai/*`, `/diary/correct` hit Ollama) are covered by the same work.

## 1. Library and client key

- Add `slowapi` (or an equivalent) to `pyproject.toml`.
- Default key = the **real client IP**. Behind the reverse proxy, run uvicorn with
  `--proxy-headers --forwarded-allow-ips=<proxy ip(s)>` (do not use `*` if the app port is reachable directly,
  otherwise `X-Forwarded-For` can be spoofed to dodge the limits). The key function reads `request.client.host`
  after uvicorn has rewritten it. Do not parse `X-Forwarded-For` by hand.
- Storage: in-memory is fine with **1 worker**. With several workers or replicas use Redis
  (`storage_uri="redis://..."`, setting `RATE_LIMIT_STORAGE_URI`), otherwise each worker counts separately.
- Mount `SlowAPIMiddleware` (or the decorators plus an exception handler) in `main.py`.

## 2. Limits

| Endpoint | Limit | Key |
|---|---|---|
| `POST /auth/login` | 5/minute and 20/hour | client IP |
| `POST /auth/login` | 10/hour | normalized email (`strip().lower()` of the body `email`, same as `login_with_email`) |
| `POST /auth/signup` | 3/hour | client IP |
| `POST /auth/refresh` | 30/minute | client IP |
| `POST /auth/forgot-password` | 3/hour | client IP **and** 3/hour per normalized email (endpoint defined in `2026-11-30-password-reset-backend-contract.md`) |
| `POST /auth/reset-password` | 10/hour | client IP (stops `token_hash` guessing) |
| `POST /auth/verify-email` | 10/hour | client IP (endpoint defined in `2026-11-30-auth-validation-backend-contract.md`) |
| `POST /auth/change-password` | 5/hour | authenticated user id, counted on **failed current-password checks only** (it is a password oracle; successful changes do not count) |
| `GET /auth/oauth/{provider}` and `POST /auth/oauth/exchange` | 10/minute | client IP, one shared "auth" bucket for both routes (endpoints defined in `2026-11-30-oauth-google-backend-contract.md`) |
| `/ai/*` (`/ai/chat`, `/ai/chat/stream`) and `POST /diary/correct` | 20/minute | authenticated user id (not IP) |
| everything else | 120/minute (default) | client IP |

Notes:

- Per-email limits need the body, so apply them inside the route (after parsing the Pydantic model), for example
  with `limiter.hit(...)` or a small dependency, not with a plain decorator. Count the email even if the account
  does not exist, and answer exactly the same way, so the limit leaks nothing about which emails are registered.
- Both IP limits and the email limit apply to login. The first one exceeded wins. `Retry-After` is the longest
  wait among the limits that were exceeded.
- Per-user limits (`/ai/*`, `/diary/correct`, `/auth/change-password`) need the user id: resolve it from the
  Bearer token via the existing auth dependency (`get_auth_token`) and use `user["id"]` as key. If the token is
  missing or invalid, fall back to the IP key and let the normal 401 happen. `/ai/*` and `/diary/correct` share
  **one** bucket per user. `/auth/change-password` has its own bucket.
- `change-password` is the exception to "failed and successful attempts both count": only failed
  current-password verifications increment its counter. Once 5 failures are recorded in the hour, the next
  request returns 429 before any Supabase call, whatever the password sent.
- `GET /health` and `OPTIONS` (CORS preflight) are exempt from limits.
- Otherwise failed and successful attempts both count. No reset on success.

## 3. The 429 response (contract consumed by the frontend)

Every 429 produced by us, and every 429 coming from Supabase, has this exact shape.

Status `429`, header `Retry-After: N` (integer seconds, N >= 1), body:

```json
{
  "detail": "Too many requests, retry in 42 s",
  "code": "rate_limited",
  "retry_after": 42
}
```

- `detail`: string, English, always `"Too many requests, retry in N s"` with the same N.
- `code`: constant `"rate_limited"`. This is what the frontend tests.
- `retry_after`: integer seconds, equal to the header value. Compute it from the limiter's reset time
  (`ceil(reset_at - now)`), never 0.
- Keep `detail` a **string**, like every other error in the API (`{ "detail": "..." }`), so existing error handling
  keeps working. `code` and `retry_after` are additions only.
- Register an `exception_handler(RateLimitExceeded)` returning `JSONResponse(status_code=429, content=..., headers={"Retry-After": str(n)})`.
  Do not use slowapi's default handler (its body is `{"error": "Rate limit exceeded: ..."}`), and do not rely on
  `headers_enabled`.
- The 429 must be produced **inside** the CORS middleware (so it carries the `Access-Control-Allow-Origin` header),
  otherwise the browser reports an opaque network error instead of a 429. Add `CORSMiddleware` last in `main.py`
  (outermost), as it is today, and check that the handler's response goes through it.

### CORS: make `Retry-After` readable

In `main.py`:

```python
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Retry-After"],
)
```

`settings.cors_origins` must contain both `http://localhost:5173` and `https://sachi.maxence-fromentin.fr`.

### Supabase 429 normalization

In `services/auth.py`, `login_with_email`, `signup_with_email` and `refresh_session` currently forward
`response.status_code` as is, and `refresh_session` turns anything not in (400, 401, 403) into a 503. Change this
(and apply the same rule to the new auth services: `verify-email`, `forgot-password` is the exception, see
section 5, `reset-password`, `change-password`, `oauth/exchange`):

- If Supabase answers `429` (or `over_request_rate_limit` / `over_email_send_rate_limit` in the error code, which
  Supabase sometimes returns with 429 and sometimes 400/422), raise the same 429 as above.
- `retry_after`: use Supabase's `Retry-After` header if present, otherwise `60`.
- `refresh_session` must return 429 (not 503, not 401) in that case. The frontend must not treat it as an expired
  session.
- Log a warning when it happens: it means our own limits are too loose or Supabase's shared limits were hit.

A shared helper (e.g. `raise_rate_limited(retry_after: int)`) used by both the limiter handler and these service
functions keeps the shape in one place.

## 4. Examples

Sixth login within a minute from the same IP:

```http
POST /auth/login
Content-Type: application/json

{ "email": "a@b.com", "password": "wrong" }
```

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 38
Access-Control-Allow-Origin: https://sachi.maxence-fromentin.fr
Access-Control-Expose-Headers: Retry-After
Content-Type: application/json

{ "detail": "Too many requests, retry in 38 s", "code": "rate_limited", "retry_after": 38 }
```

Below the threshold nothing changes: login 200 / 401, signup, etc. keep their current status and body.
Other errors keep their current shape (`{ "detail": "..." }`).

## 5. Edge cases

- Several users behind the same NAT share the IP limits. The numbers above are deliberately generous for that
  reason, except login, which is intended to be strict.
- `forgot-password`: same 429 for an unknown email and a known one, same response time class. A Supabase 429 on
  `/recover` is still swallowed (the endpoint always answers 200, see the password-reset contract); only our own
  limiter returns 429 there.
- Streaming (`/ai/chat/stream`): the limit is checked **before** the stream starts, so a rejected request returns
  the normal JSON 429, never a half-open stream.
- If the storage (Redis) is down: fail **open** (log an error, let the request through) rather than returning 500.
- Window: fixed or moving window both acceptable; `retry_after` must still reflect when the next request would pass.

## 6. Acceptance criteria

1. Six `POST /auth/login` in less than a minute from one IP: the 6th returns 429 with exactly the body and
   `Retry-After` header above. The 7th too, with `retry_after` decreasing.
2. From a page on `http://localhost:5173` and `https://sachi.maxence-fromentin.fr`, `response.headers.get("Retry-After")`
   is readable in JS (check `Access-Control-Expose-Headers`).
3. 11 logins/hour for the same email from different IPs: the 11th is 429.
4. 4th `POST /auth/signup` in an hour from one IP is 429. 31st `POST /auth/refresh` in a minute is 429.
5. 21st `/ai/chat` or `/diary/correct` in a minute by the same user is 429; another user on the same IP is not
   affected.
6. A Supabase 429 on `/token` reaches the client in the same body shape, with status 429.
7. Non-auth endpoints (`/vocabulary/list`, `/kanji/list`, ...) behave as before under 120 requests/minute/IP.
8. The real client IP (not the proxy's) is used as the key in production.
9. 11th `POST /auth/reset-password` and 11th `POST /auth/verify-email` in an hour from one IP: 429.
10. 6 failed current-password checks on `POST /auth/change-password` in an hour by the same user: the 6th
    attempt is 429 (even with the right password); successful changes did not consume the budget.
11. 11th request in a minute from one IP across `GET /auth/oauth/google` and `POST /auth/oauth/exchange`: 429.

## 7. Expected frontend behavior (for reference, nothing to do on the backend)

- On a 429, `api.js` reads `body.retry_after`, then the `Retry-After` header, and defaults to **60 s**.
- It does **not** call `/auth/refresh` and does **not** retry on a 429. It never treats it as a session expiry
  and never clears auth.
- The error surfaced to the UI carries `code: "rate_limited"` and the wait, so forms disable their submit button
  and show a countdown.

## Out of scope

- CAPTCHA, account lockout, IP banning.
- Limits on the other endpoints beyond the 120/minute default.
- Implementation of `/auth/forgot-password` itself (separate contract).

## Changelog

- Section 2 completed to be the single source of all limits: added `/auth/reset-password` (10/h IP),
  `/auth/verify-email` (10/h IP), `/auth/change-password` (5/h per user, failed current-password checks only),
  `/auth/oauth/{provider}` + `/auth/oauth/exchange` (10/min IP, shared bucket).
- Supabase 429 normalization extended to the new auth services; acceptance criteria 9 to 11 added.
- Other contracts now point here instead of restating values.
