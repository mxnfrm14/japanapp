begin;

-- Trial column for Tatoeba example sentences, kept separate from example_sentence /
-- example_translation (Jisho) so both sources can be compared before switching.
-- Filled by scripts/seed/07_tatoeba_examples.mjs.
--
--   null                               → not looked up yet
--   {"found": false, ...}              → looked up, no usable sentence
--   {"found": true, "sentence": {...}, "translation": {...}, ...}
--
-- Rollback once the trial is over: alter table public.vocabulary_item drop column tatoeba_example;
alter table public.vocabulary_item
  add column if not exists tatoeba_example jsonb;

commit;
