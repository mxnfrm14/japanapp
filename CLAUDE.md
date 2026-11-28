# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Working agreement (read first)

**In this repository, only `frontend/` is edited.** The backend runs on a separate server and is maintained there by a different agent. `backend/` is present here as a **read-only contract reference**: read routes, models, and services to learn the exact API shape, but do not modify them. Same for `supabase/` and `scripts/seed/` unless explicitly asked.

Each major directory has its own `CLAUDE.md` with rules for that part of the app:
- `frontend/CLAUDE.md` — the part you actually change
- `backend/CLAUDE.md` — read-only reference + backend conventions (also see `backend/AGENTS.md`)
- `scripts/seed/CLAUDE.md` — one-off data seeding pipeline

## Repository layout

```
frontend/   React 19 + Vite 8 + Tailwind v4 + daisyUI (the app UI)
backend/    FastAPI, deployed elsewhere — reference only
supabase/   migrations/init_japanapp.sql — full DB schema
scripts/    seed/ — one-time data ingestion from JLPT lists + Jisho
pp.md       Product requirements document (PRD) + full data model + architecture rationale
```

`pp.md` is the authoritative product/data spec. When a question is about *why* something is modeled a
way (daily word carry-over, deck deletion rules, mastery source of truth, RLS), the answer is in `pp.md`,
not in the code.

Root `YYYY-MM-DD-*-contract.md` / `*-endpoint.md` files are frontend→backend API requests. When the frontend
needs a backend change, write a new one in that style instead of editing `backend/`.

## Commands

```bash
# Frontend (from frontend/)
pnpm install
pnpm dev        # Vite dev server on :5173
pnpm lint       # ESLint flat config — CI gate
pnpm build      # CI gate
pnpm test       # node --test tests/*.test.mjs (built-in Node runner, not vitest) — not run in CI

# Backend (from backend/, only relevant when reproducing CI locally)
uv sync
uv run python -m compileall app     # the "test" CI runs today
./start.sh                          # uvicorn on :8000
```

CI (`.github/workflows/ci.yml`) runs frontend `pnpm lint` + `pnpm build` and backend `compileall`
(pytest is commented out; frontend tests aren't run). `deploy.yml` builds a backend Docker image to GHCR;
its deploy step is an unfinished TODO.

Frontend env: `VITE_API_BASE_URL` (see `frontend/.env.example`; defaults to `http://localhost:8000`).

Branches: work happens on `dev`; `master` is the default/deploy branch (`front`/`back` also exist).
Gotcha: both workflows still trigger on `main`, which doesn't exist — so CI only fires on `dev` and
`deploy.yml` never fires.

## Architecture

Strict three-hop flow — **the frontend never talks to Supabase or Ollama directly**:

```
React (Vite) --HTTP--> FastAPI --> Postgres (Supabase) via psycopg2 pool
                              \--> Supabase Auth REST (token validation)
                              \--> Ollama / Mistral (AI)
```

Auth is a Supabase-issued JWT held in `localStorage.authToken` (refresh token in `authRefreshToken`).
`frontend/src/services/api.js` attaches it as `Bearer`. On a 401 it calls `onUnauthorized`, which asks
`authStore` to extend the session via `POST /auth/refresh`, and retries once. A second 401 calls
`clearAuth`. There is no hard redirect; `ProtectedRoute` handles routing. The handlers are wired with
`configureAuthHandlers` in `stores/authStore.js`. On the backend, `get_auth_token`
re-validates the token against Supabase `/auth/v1/user` on every request.

RLS exists in Postgres as defense-in-depth, but the FastAPI layer is the real access-control boundary.

### API surface (as deployed today)

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login`, `/auth/signup`, `/auth/logout` | returns `{ user, session }` |
| POST | `/auth/refresh` | `{ refresh_token }` |
| GET | `/auth/me` | used by `initializeAuth` |
| GET | `/vocabulary/list` | `page`, `limit` (max **100**), `jlpt`, `tag` → `{ items, page, limit, has_more }` |
| GET | `/vocabulary/tags` | `{ tags: string[] }` |
| GET | `/vocabulary/{id}` | detail + `linked_kanjis` |
| GET | `/kanji/list`, `/kanji/{id}` | list takes `jlpt_level`, `order=asc\|desc` (default `desc`) |
| GET/PUT/DELETE | `/diary/list`, `/diary/{entry_date}` | |
| POST | `/diary/correct` | AI correction of a diary entry |
| GET | `/favorites` | paginated |
| POST | `/favorites/status`, `/favorites/import` | |
| PUT/DELETE | `/favorites/{item_type}/{item_id}` | |
| GET | `/kana`, `/kana/hiragana`, `/kana/katakana` | |
| GET | `/search?q=&limit=` | |
| POST | `/ai/chat`, `/ai/chat/stream` | |
| GET | `/health` | |

Endpoints referenced in `frontend/src/utils/constants.js` and `hooks/useApi.js` that do **not** exist yet:
`/dashboard/summary`, `/flashcards/due`, `/flashcards/submit`, `/ai/inline`. Don't assume
a hook works just because it's defined — check the route list above.

Pagination is mandatory on list endpoints (`has_more` is computed by over-fetching one row), so the
frontend must paginate rather than pulling whole tables.
