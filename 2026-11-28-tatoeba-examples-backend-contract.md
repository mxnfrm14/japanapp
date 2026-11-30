# Backend change request — Tatoeba example sentences (`tatoeba_example`)

**Requested by:** frontend (`VocabularyDetail.jsx`, `DailyWordCard.jsx`)
**Date:** 2026-11-28
**Scope:** `backend/app/models/vocabulary.py`, `backend/app/services/vocabulary.py`,
`backend/app/services/jisho.py` (or a new `backend/app/services/tatoeba.py`). Schema: one new nullable column.

## Why

Example sentences currently come from Jisho: the first sentence on the word's `#sentences` page, scraped
once by the seed and again by the search fallback in `jisho.py`. We want to try [Tatoeba](https://tatoeba.org)
as the source instead, through its official API. It gives stable sentence ids, furigana, and an explicit
license and author for each sentence.

This is a **trial**. Tatoeba data goes in a separate column so it can be compared with the Jisho examples
before anything is switched over. `example_sentence` / `example_translation` stay as they are.

## Schema (already written, to apply)

`supabase/migrations/add_tatoeba_example.sql`:

```sql
alter table public.vocabulary_item add column if not exists tatoeba_example jsonb;
```

It is filled for existing rows by `scripts/seed/07_tatoeba_examples.mjs`. Column shape:

```jsonc
null                                    // not looked up yet
{ "found": false, "source": "tatoeba", "checked_at": "2026-11-28T10:00:00Z" }
{
  "found": true, "source": "tatoeba", "checked_at": "2026-11-28T10:00:00Z",
  "sentence":    { "id": 107977, "text": "彼は経済の専門家だ。", "furigana": "[彼|かれ]は[経済|けいざい]の…",
                   "author": "bunbuku", "license": "CC BY 2.0 FR",
                   "url": "https://tatoeba.org/en/sentences/show/107977" },
  "translation": { "id": 1234, "text": "He is an expert in economics.", "author": "CK",
                   "license": "CC BY 2.0 FR", "url": "https://tatoeba.org/en/sentences/show/1234" }
}
```

`furigana` may be `null`. `author` may be `null` for orphan sentences, although the seed excludes those.

## 1. Expose it on `GET /vocabulary/{id}`

- `fetch_vocabulary_item` in `services/vocabulary.py`: add `tatoeba_example` to the `SELECT`.
- `VocabularyDetailItem` in `models/vocabulary.py`: add `tatoeba_example: dict[str, Any] | None = None`.

Pass the jsonb through as is; the frontend reads `found` itself. No change to `/vocabulary/list`: the
home page's daily word already refetches the detail endpoint.

## 2. Fill it for words imported by the search fallback

`search_vocabulary_and_kanji` imports a word from Jisho when nothing matches locally. Those new rows should
get a `tatoeba_example` too, otherwise they would be the only rows without one. In `fetch_jisho_vocabulary`
(or right after it, before `import_vocabulary_item`), keep the Jisho example and also:

```
GET https://api.tatoeba.org/v1/sentences
  ?lang=jpn
  &q=@text "<japanese>"        # exact phrase on sentence text only; escape \ " ( ) | - ! @ ~ / ^ $ = < * ? &
  &sort=relevance
  &limit=20
  &trans:lang=eng
  &trans:is_direct=yes
  &showtrans=matching
  &is_orphan=no
  &is_unapproved=no
  &include=transcriptions
```

Response: `data[]` of `{ id, text, lang, license, owner, transcriptions[], translations[] }`. Each
translation has `{ id, text, license, owner, is_direct }`, and the furigana is the `transcriptions` entry
with `script == "Hrkt"` (`text` field).

Selection rule (same as the seed, so both paths agree). Among sentences where `license != "PROBLEM"`,
`japanese in text`, and at least one translation has `license != "PROBLEM"`:
1. take the first whose length (in characters) is between `max(len(word) + 5, 8)` and `40`;
2. otherwise the first that is at most 40 characters;
3. otherwise the first one.

Store the object shape above, or `{"found": false, ...}` when nothing qualifies. Leave the column `NULL`
on a network or HTTP error, so the seed's next run can retry it. Like the Jisho example, this is
**optional**: a Tatoeba failure must never fail the search. Use the same short timeouts as the Jisho
client (`5s`, connect `2s`) and a descriptive `User-Agent`.

`import_vocabulary_item` then needs `tatoeba_example` in its `INSERT` column list. Pass it as
`psycopg2.extras.Json(...)`.

## Licensing note

Tatoeba sentences are CC BY 2.0 FR: the author must be credited. That's why `author` and `url` are stored.
The frontend will display them. Nothing else is needed on the backend side.

## Out of scope

- Replacing `example_sentence` / `example_translation`: that decision comes after the trial.
- Several examples per word, and audio.
