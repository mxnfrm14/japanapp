/**
 * Phase 6 — Phrases d'exemple Tatoeba (colonne d'essai)
 * =====================================================
 * Source API : https://api.tatoeba.org (GET /v1/sentences, spec : /openapi.json)
 * Licence    : CC BY 2.0 FR — l'auteur (owner) et le lien de la phrase sont stockés
 *              pour pouvoir afficher l'attribution obligatoire.
 *
 * Prérequis : migration supabase/migrations/add_tatoeba_example.sql appliquée.
 *
 * Usage :
 *   node 07_tatoeba_examples.mjs                    # tous les mots pas encore traités
 *   node 07_tatoeba_examples.mjs --limit=50 --jlpt=5 --dry-run   # essai, sans écrire
 *   node 07_tatoeba_examples.mjs --retry-missing    # retente aussi les {"found": false}
 *
 * Remplit uniquement vocabulary_item.tatoeba_example (jsonb). Ne touche jamais
 * example_sentence / example_translation.
 *
 * Idempotent et reprenable : seuls les rows avec tatoeba_example IS NULL sont traités,
 * et un mot sans résultat est marqué {"found": false} pour ne pas être retraité.
 * Rate limit : 1 req/s (Tatoeba ne publie pas de limite mais interdit de surcharger
 * le service). Durée estimée : ~2h30 pour ~9000 mots.
 */

import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
dotenv.config();

const TATOEBA_API = 'https://api.tatoeba.org/v1/sentences';
const SENTENCE_URL = (id) => `https://tatoeba.org/en/sentences/show/${id}`;
const USER_AGENT = 'JapanApp seed script (vocabulary example sentences)';

const RATE_LIMIT_MS = 1000;
const PAGE_SIZE = 200;
const MAX_RETRIES = 3;
const CANDIDATES = 20;         // phrases demandées par mot, parmi lesquelles on choisit
const MAX_SENTENCE_CHARS = 40; // au-delà, trop long pour une carte d'exemple

// --- CLI ---------------------------------------------------------------------
const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, '').split('=');
    return [key, value ?? true];
  })
);
const LIMIT = args.limit ? Number(args.limit) : Infinity;
const JLPT = args.jlpt ? Number(args.jlpt) : null;
const DRY_RUN = Boolean(args['dry-run']);
const RETRY_MISSING = Boolean(args['retry-missing']);

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY // Service role key — bypass RLS
);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- Supabase ----------------------------------------------------------------

// Pagination par clé (id) : les rows mis à jour ou en erreur ne sont pas relus.
async function fetchPage(afterId) {
  let query = supabase
    .from('vocabulary_item')
    .select('id, japanese, reading')
    .order('id', { ascending: true })
    .limit(PAGE_SIZE);

  query = RETRY_MISSING
    ? query.or('tatoeba_example.is.null,tatoeba_example->>found.eq.false')
    : query.is('tatoeba_example', null);
  if (JLPT) query = query.eq('difficulty_level', JLPT);
  if (afterId) query = query.gt('id', afterId);

  const { data, error } = await query;
  if (error) throw new Error(`Supabase fetch error: ${error.message}`);
  return data;
}

async function saveExample(id, tatoebaExample) {
  if (DRY_RUN) return;
  const { error } = await supabase
    .from('vocabulary_item')
    .update({ tatoeba_example: tatoebaExample })
    .eq('id', id);
  if (error) throw new Error(`Supabase update error: ${error.message}`);
}

// --- Tatoeba -----------------------------------------------------------------

// Échappe la syntaxe ManticoreSearch pour chercher le mot comme phrase exacte.
function phraseQuery(word) {
  const escaped = word.replace(/[\\"()|\-!@~/^$=<*?&]/g, '\\$&');
  // @text : ne pas matcher les furigana (transcriptions), seulement le texte.
  return `@text "${escaped}"`;
}

async function searchTatoeba(word, attempt = 1) {
  const url = new URL(TATOEBA_API);
  const params = {
    lang: 'jpn',
    q: phraseQuery(word),
    sort: 'relevance',
    limit: String(CANDIDATES),
    'trans:lang': 'eng',
    'trans:is_direct': 'yes',
    showtrans: 'matching',
    is_orphan: 'no',
    is_unapproved: 'no',
    include: 'transcriptions',
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (res.status === 429 || res.status >= 500) {
      const retryAfter = Number(res.headers.get('retry-after')) * 1000;
      throw Object.assign(new Error(`HTTP ${res.status}`), { retryAfter });
    }
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { fatal: true });
    const body = await res.json();
    return body.data || [];
  } catch (err) {
    if (!err.fatal && attempt < MAX_RETRIES) {
      console.log(`  [RETRY ${attempt}] ${word} — ${err.message}`);
      await sleep(err.retryAfter || RATE_LIMIT_MS * 2 ** attempt);
      return searchTatoeba(word, attempt + 1);
    }
    throw err;
  }
}

// Le tri "relevance" met les phrases les plus courtes en tête ("食べる？"), inutiles
// comme exemple : on prend la première phrase de longueur raisonnable.
function pickSentence(word, sentences) {
  const usable = sentences.filter(
    (s) =>
      s.license !== 'PROBLEM' &&
      s.text?.includes(word) &&
      s.translations?.some((t) => t.license !== 'PROBLEM' && t.text)
  );
  const minChars = Math.max([...word].length + 5, 8);
  const length = (s) => [...s.text].length;
  return (
    usable.find((s) => length(s) >= minChars && length(s) <= MAX_SENTENCE_CHARS) ||
    usable.find((s) => length(s) <= MAX_SENTENCE_CHARS) ||
    usable[0] ||
    null
  );
}

function toExample(sentence) {
  const translation = sentence.translations.find((t) => t.license !== 'PROBLEM' && t.text);
  const furigana = sentence.transcriptions?.find((t) => t.script === 'Hrkt')?.text ?? null;
  return {
    found: true,
    source: 'tatoeba',
    checked_at: new Date().toISOString(),
    sentence: {
      id: sentence.id,
      text: sentence.text,
      furigana, // balisage Tatoeba : "[彼|かれ]は…"
      author: sentence.owner,
      license: sentence.license,
      url: SENTENCE_URL(sentence.id),
    },
    translation: {
      id: translation.id,
      text: translation.text,
      author: translation.owner,
      license: translation.license,
      url: SENTENCE_URL(translation.id),
    },
  };
}

// --- Main --------------------------------------------------------------------

async function main() {
  console.log('='.repeat(50));
  console.log('JapanApp — Phase 6 : Phrases d\'exemple Tatoeba');
  if (DRY_RUN) console.log('  (dry-run : aucune écriture en base)');
  console.log('='.repeat(50));

  let afterId = null;
  let processed = 0;
  let found = 0;
  let missing = 0;
  let errors = 0;

  outer: while (true) {
    const rows = await fetchPage(afterId);
    if (!rows?.length) break;
    afterId = rows[rows.length - 1].id;

    for (const { id, japanese } of rows) {
      if (processed >= LIMIT) break outer;
      process.stdout.write(`  [${++processed}] ${japanese} ... `);

      try {
        await sleep(RATE_LIMIT_MS);
        const sentence = pickSentence(japanese, await searchTatoeba(japanese));

        if (!sentence) {
          await saveExample(id, { found: false, source: 'tatoeba', checked_at: new Date().toISOString() });
          console.log('— aucune phrase');
          missing++;
          continue;
        }

        const example = toExample(sentence);
        await saveExample(id, example);
        console.log(`OK — ${example.sentence.text} → ${example.translation.text}`);
        found++;
      } catch (err) {
        // Laissé à NULL : sera retenté au prochain lancement.
        console.log(`ERROR — ${err.message}`);
        errors++;
        await sleep(RATE_LIMIT_MS * 2);
      }
    }
  }

  console.log('\n' + '='.repeat(50));
  console.log('Phase 6 terminée');
  console.log(`  Trouvées  : ${found}`);
  console.log(`  Sans phrase : ${missing}`);
  console.log(`  Erreurs   : ${errors} (relancer le script pour les retenter)`);
  console.log('\nVérifier :');
  console.log("  SELECT tatoeba_example->>'found' AS found, count(*) FROM vocabulary_item GROUP BY 1;");
  console.log('='.repeat(50));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
