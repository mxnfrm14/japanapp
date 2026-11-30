# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Scope: `frontend/` — the React app. This is the only part of the repo edited from this machine; the
backend lives on a separate server (see the root `CLAUDE.md`).

## Commands

```bash
pnpm install
pnpm dev      # Vite on :5173
pnpm lint     # must pass — CI gate
pnpm build    # must pass — CI gate
pnpm test     # node --test tests/*.test.mjs (Node built-in runner; not run in CI)
pnpm preview
```

`VITE_API_BASE_URL` selects the backend (defaults to `http://localhost:8000`). Since the real backend runs
on a server, point this at that host rather than expecting a local FastAPI process.

Lint note: `no-unused-vars` is an **error**, with `varsIgnorePattern: '^[A-Z_]'`. An unused lowercase
import or variable fails CI.

## Data access

`src/services/api.js` is a hand-rolled `fetch` wrapper — **not axios**, despite what the root README says.
It exposes `apiClient.get(path, { params })`, `post(path, body)`, `put(path, body)` and `delete(path)`.
There is no `patch`; add missing verbs to this module rather than calling `fetch` from a component.

It handles three things centrally: JSON headers, `Authorization: Bearer <localStorage.authToken>`, and 401s.
On a 401 it calls `onUnauthorized` (→ `authStore.requestSessionExtension()`, which POSTs `/auth/refresh`)
and retries once. A second 401 calls `onSessionExpired` → `clearAuth`. There is no `window.location`
redirect. The handlers are registered with `configureAuthHandlers` at the bottom of `stores/authStore.js`,
and token helpers live in `services/session.js`. Thrown errors carry `error.response = { status, data }`.

Two fetching patterns coexist:
- **React Query** (`QueryClientProvider` is wired in `main.jsx`) via hooks in `src/hooks/useApi.js`.
  Currently only `useSearch` is actually consumed (by `components/Search.jsx`).
- **Direct `apiClient` calls inside `useEffect`** with a local `isActive` cancellation flag — this is what
  the pages do today (`Vocabulary.jsx`, `KanjiDetail.jsx`, …).

Prefer React Query for new data fetching, and check `src/hooks/useApi.js` before writing a new hook —
several vocabulary/tag hooks already exist there unused.

Several hooks in `useApi.js` target endpoints the backend doesn't implement yet (dashboard, flashcards).
Verify against the endpoint table in the root `CLAUDE.md` before building UI on top of one.

## Routing & layout

`src/App.jsx` declares every route explicitly, each manually wrapped in `<ProtectedRoute><Layout>`. Adding
a page means adding that full wrapper — there is no shared layout route.

`ProtectedRoute` reads `useAuthStore()`; auth state is bootstrapped once by `initializeAuth()` in `App`.

`components/Layout.jsx` does more than layout:
- It **clones its child element and injects an `aiPrompt` prop**. Pages that want the "Ask AI about
  selection" text must accept `aiPrompt` in their props signature.
- It tracks text selection globally and renders a floating "Ask AI about selection" button.
- On desktop, non-home/settings/ai pages get a side AI chat panel that shrinks content to `w-3/4`. Wide page
  layouts must survive that.
- Mobile (`<768px`) swaps the sidebar for `BottomNav`; its "Study" tab opens `StudySheet` (Vocabulary, Kana,
  Kanji, Flashcards). On desktop the sidebar width is driven by the CSS variable `--sidebar-w`, set in `Layout`
  (`TopNavBar` and content padding read it).

## Styling

Tailwind **v4, CSS-first**: there is no `tailwind.config.js` and **daisyUI is gone**. Everything lives in
`src/index.css`, the source of truth:
- Tokens in `@theme static` (light values). Dark mode redefines the same `--color-*` variables under `.dark`
  in `@layer base`; `.dark` sits on `<html>` (set by `contexts/ThemeContext.jsx`, persisted in
  `localStorage.theme`) and `@custom-variant dark` follows it. Tokens switch on their own, so a `dark:`
  variant is only needed for non-token differences.
- Component classes (in-house, `@layer components`): `.btn` (`-primary`, `-secondary`, `-ghost`, `-danger`, `-danger-outline`, `-sm`, `-lg`,
  `-circle`), `.badge` (`-sm`, `-lg`, `-neutral|primary|success|warning|error|info`), `.card` /
  `.card-interactive`, `.chip` / `.chip-active`, `.icon-btn`, `.field` (input/select/textarea),
  `.state-panel` / `.state-panel-error`, `.spinner` / `.spinner-sm`.

Tokens (use as `bg-*`, `text-*`, `border-*`, `shadow-*`, `font-*`):

| Group | Names |
|---|---|
| Surfaces | `bg`, `surface`, `surface-raised`, `hover` |
| Text | `text-primary`, `text-secondary`, `text-muted`, `text-disabled`, `text-inverse` |
| Borders | `border`, `border-strong` |
| Primary | `primary`, `primary-hover`, `primary-pressed`, `primary-subtle`; `primary-text` = red used as **text/icon**; `on-primary` = text on a primary fill |
| Secondary | `secondary`, `secondary-hover` |
| Status | `success`, `warning`, `error`, `info`, each with `-subtle` |
| Shadows | `shadow-xs` … `shadow-xl`, `shadow-primary` |
| Fonts | `font-display` (headings), `font-ui`, `font-cjk` (Japanese), `font-mono` |

Forbidden: `bg-bg-card`, `gray-*` / `red-*` / `text-white`, raw hex or arbitrary colors.

Rules:
- No element selectors outside `@layer base`. `h1`–`h6` and `p` have no default margin/size/color: always set
  explicit classes.
- Never `!important` (only the global reduced-motion block) and never the `!` modifier.
- Page CSS files (`Home.css`, `Diary.css`, `Search.css`) must not declare local variables that redefine tokens.
- `:focus-visible` and `prefers-reduced-motion` are handled globally; don't re-implement them per component.
- Page headers use `components/PageHeader.jsx` (`{ title, jp, description, actions, className }`).

`Guidelines.md` is the design-intent document (color meaning, Japanese typography, touch targets 44px,
mobile-first). Where it and the code differ, match `index.css` and the existing `.jsx` pages.

Japanese text should be visually larger than Latin text and use `font-cjk` or `font-display` (both include
Noto Sans JP).

## Conventions in existing pages

- Components are default-exported function components; small presentational subcomponents (cards, rows) live
  in the same file as the page that uses them.
- Navigation to a detail page passes the already-loaded record through router state as a render hint:
  `navigate(\`/vocabulary/${item.id}\`, { state: { item } })` — the detail page still refetches.
- Loading / error / empty are rendered as three explicit branches in the page body, not via a shared component.
  Use `.state-panel` (and `.state-panel-error` with a "Try again" `.btn`) for the panels, `.spinner` for loading.
- Icons come from `@phosphor-icons/react`.
