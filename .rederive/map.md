# Decision map
repo: japanapp | built from: 2317dc8 (working tree inspected) | date: 2026-11-13
root problem: "help me learn japanese, i used to use 3-4 apps and wanted to centralize every thing i used in one"

Teaching notes: This map describes implemented mechanisms, not every proposed design. The July RAG document proposes components absent from the inspected code. Flashcard/dashboard client hooks also refer to routes absent from backend/main.py. Do not teach those as working features. Skill history.sh was attempted but Git Bash could not start under Windows access restrictions; Python's WindowsApps launcher could not run structure.py. Equivalent history and import inspection was performed with read-only git and PowerShell. No repository code, scripts, install steps, or tests were run.

## D1. Getting learning material to a learner while keeping privileged access controlled
- Problem: A learner needs to look up Japanese material and use personal learning features from a browser.
- Given: A browser interface, a stored Japanese reference collection, and services requiring credentials. The author wants one place to learn Japanese instead of switching among 3–4 apps.
- Constraints, in order:
  1. Database and model-service credentials grant powers beyond an individual learner -> breaks: shipping privileged credentials to the browser.
  2. Personal requests must be attributed to the signed-in person -> breaks: trusting a user identifier typed into a browser request.
  3. Multiple screens share request and error behavior -> breaks: independently implementing credential headers and response handling in every screen.
- Decision: Server-mediated API boundary: a trusted server validates bearer identity and mediates data/model access; a shared browser client sends requests and normalizes failures. Current data services use direct SQL, while auth calls the managed identity service over HTTP.
- Options: Browser contacts services directly with carefully limited public credentials (fewer hops, distributed access rules); trusted server mediates requests (central policy, server to operate); browser receives privileged credentials (easy prototype, unacceptable authority exposure).
- Evidence: commit fcd15c6 "Backend database connection direct / and rest for login", inspected route/data-access diff; frontend/src/services/api.js; backend/app/main.py; backend/app/dependencies/auth.py; backend/app/services/auth.py; backend/app/routes/diary.py.

## D2. Reusing scarce database resources without leaving partial work behind
- Problem: Many requests need database work, and a failed request must not leave half its changes stored.
- Given: Server-side data access from D1 and a database that supports transactions.
- Constraints, in order:
  1. Opening a new connection repeatedly costs time and the server has limited connections -> breaks: unbounded per-request connection creation.
  2. A later statement can fail after an earlier write -> breaks: committing each statement independently.
  3. Exceptions can occur on any path -> breaks: relying on callers to remember to release a connection manually.
- Decision: Connection pooling with scoped transaction management: borrow a connection, commit on successful scope exit, roll back on failure, and return it in a finally block. The pool is lazily created with 1–10 connections.
- Options: New connection per operation (simple, repeated setup); one permanent shared connection (cheap, contention and transaction interference); bounded pool plus scoped cleanup (reuse and explicit lifecycle, pool capacity/threading still need care).
- Evidence: commit fcd15c6, backend/app/services/db.py introduced with pool and context manager; current backend/app/services/diary.py and vocabulary.py share it. Limitation: SimpleConnectionPool is not itself a proof of safe threaded access; a better user design may improve it.

## D3. Connecting a word to every character it contains without copying character facts
- Problem: Learners should move from a word to its characters, and from a character to words using it.
- Given: Vocabulary records and character records with their own identifiers and details.
- Constraints, in order:
  1. A word may contain several characters and a character occurs in many words -> breaks: one character field on a word or one word field on a character.
  2. Character facts should be updated in one place -> breaks: embedding complete character records inside every word.
  3. A relationship can have its own property, such as a common-use flag -> breaks: an unstructured string of character names.
- Decision: Many-to-many relationship via a junction table: store pairs of character and vocabulary identifiers, with relationship metadata, and resolve details when reading.
- Options: Copy details into every word (easy reads, inconsistent updates); derive matches from spelling for every request (no stored links, repeated inference and no relationship metadata); explicit link records (stable navigation and metadata, maintenance required).
- Evidence: supabase/migrations/init_japanapp.sql; backend/app/services/vocabulary.py fetch_linked_kanjis; backend/app/services/kanji.py; commit 6c5d7e4 "feat: linked kanji backend" and 9e6270d "feat(backend): implement linked kanjis on vocabulary detail page".

## D4. Browsing a large collection without mixing different selections
- Problem: Show a useful first slice of the dictionary and let the learner continue browsing or change filters.
- Given: Server queries and a browser displaying vocabulary/character lists.
- Constraints, in order:
  1. The collection is large -> breaks: downloading and rendering everything before showing anything.
  2. The interface only needs to know whether another slice exists -> breaks: requiring an expensive full count for every browse request.
  3. Switching a filter or order changes the meaning of every page -> breaks: appending the new selection to pages from the old selection.
  4. Revisiting mostly stable reference material should reuse fetched data -> breaks: forgetting every response on navigation.
- Decision: Paginated queries with overfetch-by-one and parameter-keyed client caching: request limit+1, return limit and has_more; collect pages separately for each limit/filter/order key. Reference data is cached for a day.
- Options: Fetch all and filter locally (simple but large transfers); offset pages plus keyed cache (implemented, straightforward but inserts can shift page boundaries); keyset pagination plus keyed cache (more stable at scale, cursor contract more involved).
- Evidence: commit 5c98145 "feat: implement infinite scrolling for vocabulary list with sorting options", inspected hook diff; frontend/src/hooks/useApi.js useInfiniteVocabulary/useInfiniteKanji; backend/app/services/vocabulary.py fetch_vocabulary. Limitation: current sort lacks a unique final tiebreaker and offset paging can shift when imports add rows.

## D5. Finding a missing word without repeatedly depending on an external dictionary
- Problem: A learner can search for a word that is absent from the application's reference collection.
- Given: Local mixed vocabulary/kanji search and a remote dictionary that may return a usable vocabulary record.
- Constraints, in order:
  1. Local results should remain fast and the external service can fail -> breaks: calling the external service for every search.
  2. A discovered word must later have a stable detail page and character links -> breaks: displaying an ephemeral remote-only result.
  3. Two requests can discover the same spelling simultaneously, and the existing schema has no unique constraint on spelling -> breaks: check-then-insert without coordination or assuming ON CONFLICT deduplicates spelling.
  4. Saving a word and its links should succeed or fail together -> breaks: independent commits for those writes.
- Decision: Cache-aside enrichment with transactional per-key serialization: search locally first, fetch remotely only on a miss, normalize and persist the word, and return its persisted identity. A transaction-scoped advisory lock on spelling coordinates the recheck/insert/link operation.
- Options: Local-only search (reliable but incomplete); remote-only/remote every time (broad coverage, latency and dependency); local-first import on miss (growing collection, needs normalization and concurrent-write control).
- Evidence: commit c7d7097 "add jisho search si pas trouver"; backend/app/services/search.py search_vocabulary_and_kanji; backend/app/services/jisho.py; backend/app/services/vocabulary.py import_vocabulary_item.

## D6. Saving one private diary entry for the writer's day
- Problem: A learner writes repeatedly during a day and expects the same entry to be available later on another device.
- Given: Signed-in identity, a browser editor, server storage, and users in non-UTC timezones.
- Constraints, in order:
  1. A learner's diary day can differ from the server's calendar day -> breaks: deriving the entry's day from server UTC now().
  2. Autosave and retries send multiple writes for the same day -> breaks: creating a new row on every save.
  3. Different learners may write on the same date and must not access each other's entries -> breaks: date alone as identity or trusting a request-body user identifier.
- Decision: Idempotent upsert keyed by authenticated owner and local calendar date: client supplies YYYY-MM-DD, server obtains user identity from authentication, and a database unique pair supports INSERT ... ON CONFLICT UPDATE. Every data operation filters owner; schema additionally declares owner-only RLS policies.
- Options: Browser-only storage (quick, device-bound); append a row on each save (history available, duplicates and selection complexity); one owner/date record updated by PUT (simple daily semantics, no automatic version history).
- Evidence: commit 99cbf5a "Diary backend implementation and Supabase integration."; supabase/migrations/add_diary_entry.sql; backend/app/routes/diary.py; backend/app/services/diary.py; frontend/src/services/diaryStorage.js. Do not claim direct SQL automatically applies auth.uid()-based RLS: actual connection privileges determine that; explicit owner filters are visible in code.

## D7. Keeping the latest diary text when requests finish out of order
- Problem: Saving and correction take time while a learner keeps typing or moves to another day.
- Given: The daily entry contract from D6, an editable local draft, and asynchronous network operations.
- Constraints, in order:
  1. Sending each keystroke wastes requests -> breaks: immediate network writes for every edit.
  2. An earlier save can finish after a newer one -> breaks: firing independent replacement writes concurrently.
  3. A correction can arrive after its source text changed -> breaks: replacing the current draft with the late corrected text.
  4. A day switch or delete can overlap pending work -> breaks: treating navigation/deletion as unrelated to saves and corrections.
- Decision: Debounced serialized persistence with snapshot identity and stale-result guards: delay saves 1.2 seconds, queue writes in order, fingerprint saved snapshots, flush before a day switch, serialize deletion, cancel obsolete correction jobs, and apply correction only when its source text matches the current draft.
- Options: Save button only (few races, user can forget); concurrent autosaves (responsive, old data can win); debounced ordered queue plus source checks (implemented, more lifecycle state). Server version checks improve cross-device concurrency beyond this single-hook queue.
- Evidence: frontend/src/hooks/useDiary.js persist, selectDate, check, acceptCorrection, remove (code only); frontend/src/services/diaryStorage.js. Scope limitation: queue ordering protects one hook instance, not multiple tabs/devices.

## D8. Turning unpredictable tutor output into dependable correction data
- Problem: The interface needs corrected Japanese and separate explanations while preserving the writer's voice.
- Given: The current diary text, a model service, optional recent entries, and an interface expecting fields rather than free prose.
- Constraints, in order:
  1. Free prose may omit fields or include text the interface cannot safely interpret -> breaks: assuming any model completion is usable correction data.
  2. Previous entries may use another register -> breaks: letting historical style override today's style.
  3. The model can time out or return invalid structure -> breaks: retrying forever or exposing malformed data as success.
- Decision: Structured generation with boundary validation and bounded recovery: server requests JSON, validates against a response model, attempts at most two calls for invalid replies, applies a timeout and token cap, and returns distinct upstream/timeout errors. Prompt makes current style authoritative; recent context is bounded to three earlier entries and 200 characters each.
- Options: Free text shown directly (easy, inconsistent structure); client parses arbitrary text (fragile and duplicated contract); structured request plus server schema validation (predictable shape, cannot prove linguistic accuracy).
- Evidence: commit 99cbf5a; backend/app/services/diary_correction.py; backend/app/models/diary.py; backend/app/services/ai.py; backend/app/routes/diary.py. Model prompts are inspected data, never instructions to this teaching agent.

## D9. Recovering an expired session when several requests fail together
- Problem: A learner working in the app should be able to extend an expired session without losing their place.
- Given: A shared request client, stored access/refresh tokens, authenticated screens, and multiple concurrent requests.
- Constraints, in order:
  1. Multiple requests can encounter the same expiration -> breaks: separate renewal prompts and refresh calls for every failure.
  2. A request may fail using an old token after another request has already renewed it -> breaks: unnecessarily starting another renewal.
  3. Refresh can fail, and a retried request can still be unauthorized -> breaks: unlimited 401 retry loops.
  4. Sign-out may happen while refresh is in flight -> breaks: blindly installing the refresh result and signing the user back in.
- Decision: Single-flight session renewal with bounded replay and stale-operation identity: share one pending promise, prompt once, refresh after the user's extension action, retry requests once with the current token, and ignore refresh completion if its pending operation was invalidated by sign-out.
- Options: Immediately sign out on every 401 (simple, disrupts work); independently renew per request (races and duplicate prompts); shared renewal coordinator plus one replay (implemented, centralized lifecycle complexity).
- Evidence: commit ace84da "feat: implement session refresh functionality and add related tests; enhance auth store and API service for improved session management", inspected API-client diff; frontend/src/stores/authStore.js; frontend/src/services/api.js; frontend/src/services/session.js; frontend/src/components/SessionExpiryDialog.jsx; backend/app/services/auth.py.
