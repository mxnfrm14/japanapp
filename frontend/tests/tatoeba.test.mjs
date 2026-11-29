import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  furiganaToText,
  getTatoebaState,
  highlightPlainText,
  highlightSegments,
  parseFurigana,
  resolveExample,
  safeTatoebaUrl,
} from '../src/utils/tatoeba.js'

test('getTatoebaState covers the four states', () => {
  assert.equal(getTatoebaState(null), 'unavailable')
  assert.equal(getTatoebaState(undefined), 'unavailable')
  assert.equal(getTatoebaState({ id: 1 }), 'unavailable')
  assert.equal(getTatoebaState({ tatoeba_example: null }), 'pending')
  assert.equal(getTatoebaState({ tatoeba_example: { found: false, source: 'tatoeba' } }), 'not_found')
  assert.equal(getTatoebaState({ tatoeba_example: { found: true, sentence: { text: '彼は行く。' } } }), 'found')
})

test('getTatoebaState treats malformed or empty data as not_found', () => {
  assert.equal(getTatoebaState({ tatoeba_example: {} }), 'not_found')
  assert.equal(getTatoebaState({ tatoeba_example: 'oops' }), 'not_found')
  assert.equal(getTatoebaState({ tatoeba_example: { found: true } }), 'not_found')
  assert.equal(getTatoebaState({ tatoeba_example: { found: true, sentence: { text: '   ' } } }), 'not_found')
  assert.equal(getTatoebaState({ tatoeba_example: { found: true, sentence: { text: '' } } }), 'not_found')
})

test('parseFurigana splits per character when reading count matches', () => {
  assert.deepEqual(parseFurigana('[彼|かれ]は[経済|けい|ざい]の'), [
    { base: '彼', ruby: 'かれ' },
    { base: 'は' },
    { base: '経', ruby: 'けい' },
    { base: '済', ruby: 'ざい' },
    { base: 'の' },
  ])
})

test('parseFurigana joins readings when counts differ', () => {
  assert.deepEqual(parseFurigana('[今日|きょ|う|は]'), [{ base: '今日', ruby: 'きょうは' }])
  assert.deepEqual(parseFurigana('[大人|おとな]'), [{ base: '大人', ruby: 'おとな' }])
})

test('parseFurigana handles okurigana with empty readings', () => {
  assert.deepEqual(parseFurigana('[食|た|]べる'), [{ base: '食', ruby: 'た' }, { base: 'べる' }])
  assert.deepEqual(parseFurigana('[食べ|た|]'), [{ base: '食', ruby: 'た' }, { base: 'べ' }])
})

test('parseFurigana returns plain text without brackets', () => {
  assert.deepEqual(parseFurigana('こんにちは'), [{ base: 'こんにちは' }])
})

test('parseFurigana returns null for invalid input', () => {
  assert.equal(parseFurigana(null), null)
  assert.equal(parseFurigana(42), null)
  assert.equal(parseFurigana(''), null)
  assert.equal(parseFurigana('[彼|かれ'), null)
  assert.equal(parseFurigana('[彼]は'), null)
  assert.equal(parseFurigana('[|かれ]'), null)
})

test('furiganaToText concatenates bases', () => {
  assert.equal(furiganaToText(parseFurigana('[彼|かれ]は[経済|けい|ざい]の')), '彼は経済の')
})

test('parseFurigana handles surrogate pair bases', () => {
  assert.deepEqual(parseFurigana('[𠮷野|よし|の]'), [
    { base: '𠮷', ruby: 'よし' },
    { base: '野', ruby: 'の' },
  ])
  assert.deepEqual(parseFurigana('[𠮷|よし]'), [{ base: '𠮷', ruby: 'よし' }])
  assert.deepEqual(parseFurigana('[𠮷野|よしの]'), [{ base: '𠮷野', ruby: 'よしの' }])
})

test('parseFurigana handles consecutive groups', () => {
  assert.deepEqual(parseFurigana('[彼|かれ][女|じょ]'), [
    { base: '彼', ruby: 'かれ' },
    { base: '女', ruby: 'じょ' },
  ])
  assert.deepEqual(parseFurigana('[日本|に|ほん][語|ご]を'), [
    { base: '日', ruby: 'に' },
    { base: '本', ruby: 'ほん' },
    { base: '語', ruby: 'ご' },
    { base: 'を' },
  ])
})

test('parseFurigana: single joined reading vs one reading per char', () => {
  assert.deepEqual(parseFurigana('[経済|けいざい]'), [{ base: '経済', ruby: 'けいざい' }])
  assert.deepEqual(parseFurigana('[経済|けい|ざい]').length, 2)
})

test('parseFurigana keeps text outside brackets untouched', () => {
  assert.deepEqual(parseFurigana('Hello, world!'), [{ base: 'Hello, world!' }])
  assert.equal(furiganaToText(parseFurigana('abc[字|じ]def')), 'abc字def')
})

test('parseFurigana returns null on orphan or nested brackets', () => {
  assert.equal(parseFurigana('a]b'), null)
  assert.equal(parseFurigana(']'), null)
  assert.equal(parseFurigana('[彼|かれ]]'), null)
  assert.equal(parseFurigana('[[彼|かれ]'), null)
  assert.equal(parseFurigana('['), null)
})

test('furiganaToText tolerates non-arrays', () => {
  assert.equal(furiganaToText(null), '')
  assert.equal(furiganaToText([]), '')
})

const hl = (segs) => segs.filter((s) => s.highlight).map((s) => s.base).join('')

test('highlightPlainText: absent, empty, repeated word', () => {
  assert.deepEqual(highlightPlainText('彼は行く', '猫'), [{ base: '彼は行く', highlight: false }])
  assert.deepEqual(highlightPlainText('彼は行く', ''), [{ base: '彼は行く', highlight: false }])
  assert.deepEqual(highlightPlainText('彼は行く', undefined), [{ base: '彼は行く', highlight: false }])
  assert.deepEqual(highlightPlainText('猫と猫', '猫'), [
    { base: '猫', highlight: true },
    { base: 'と', highlight: false },
    { base: '猫', highlight: true },
  ])
  assert.deepEqual(highlightPlainText(null, '猫'), [{ base: '', highlight: false }])
})

test('highlightSegments: absent and empty word highlight nothing', () => {
  const segs = parseFurigana('[彼|かれ]は[行|い]く')
  assert.equal(hl(highlightSegments(segs, '猫')), '')
  assert.equal(hl(highlightSegments(segs, '')), '')
  assert.equal(hl(highlightSegments(segs, undefined)), '')
})

test('highlightSegments: word repeated', () => {
  assert.equal(hl(highlightSegments(parseFurigana('[猫|ねこ]と[猫|ねこ]'), '猫')), '猫猫')
})

test('highlightSegments: word spanning several segments', () => {
  const segs = parseFurigana('[経済|けい|ざい]の')
  assert.equal(hl(highlightSegments(segs, '経済')), '経済')
  assert.equal(hl(highlightSegments(segs, '済の')), '済の')
  assert.equal(hl(highlightSegments(parseFurigana('[食|た]べる'), '食べる')), '食べる')
})

test('highlightSegments: surrogate pairs keep correct offsets', () => {
  const segs = parseFurigana('[𠮷野|よし|の]家')
  assert.equal(hl(highlightSegments(segs, '野')), '野')
  assert.equal(hl(highlightSegments(segs, '𠮷野')), '𠮷野')
  assert.equal(hl(highlightSegments(parseFurigana('𠮷a𠮷'), '𠮷')), '𠮷𠮷')
})

test('highlightSegments: plain segments are split at exact bounds', () => {
  assert.deepEqual(highlightSegments(parseFurigana('[食|た]べるのが[好|す]き'), '食べる'), [
    { base: '食', ruby: 'た', highlight: true },
    { base: 'べる', highlight: true },
    { base: 'のが', highlight: false },
    { base: '好', ruby: 'す', highlight: false },
    { base: 'き', highlight: false },
  ])
  assert.deepEqual(highlightSegments(parseFurigana('[彼|かれ]はするのが好き。'), 'する'), [
    { base: '彼', ruby: 'かれ', highlight: false },
    { base: 'は', highlight: false },
    { base: 'する', highlight: true },
    { base: 'のが好き。', highlight: false },
  ])
})

test('highlightSegments: real Tatoeba example (富豪)', () => {
  const segs = parseFurigana('[彼女|かの|じょ]は[富豪|ふ|ごう]と[結婚|けっ|こん]する。')
  assert.equal(furiganaToText(segs), '彼女は富豪と結婚する。')
  const out = highlightSegments(segs, '富豪')
  assert.equal(hl(out), '富豪')
  assert.ok(out.filter((s) => s.highlight).every((s) => s.ruby))
})

test('highlightSegments: word overlapping end of ruby and start of plain text', () => {
  assert.deepEqual(highlightSegments(parseFurigana('[食|た]べる'), '食べ'), [
    { base: '食', ruby: 'た', highlight: true },
    { base: 'べ', highlight: true },
    { base: 'る', highlight: false },
  ])
})

test('highlightSegments: ruby highlighted entirely when intersecting the word', () => {
  const out = highlightSegments(parseFurigana('[経済|けいざい]の'), '済')
  assert.deepEqual(out, [
    { base: '経済', ruby: 'けいざい', highlight: true },
    { base: 'の', highlight: false },
  ])
})

test('highlight invariant: concatenated bases equal the input text', () => {
  const furis = [
    '[彼女|かの|じょ]は[富豪|ふ|ごう]と[結婚|けっ|こん]する。',
    '[食|た]べるのが[好|す]き',
    '[𠮷野|よし|の]家',
    'こんにちは',
    '[猫|ねこ]と[猫|ねこ]',
  ]
  const words = ['', '猫', '食べ', '富豪', 'する', '野', '𠮷', 'べる', 'zzz', '家']
  for (const f of furis) {
    const segs = parseFurigana(f)
    const text = furiganaToText(segs)
    for (const w of words) {
      assert.equal(furiganaToText(highlightSegments(segs, w)), text, `${f} / ${w}`)
      assert.equal(highlightPlainText(text, w).map((s) => s.base).join(''), text, `plain ${f} / ${w}`)
    }
  }
})

test('real example: furiganaToText(parseFurigana(f)) === text', () => {
  const text = '彼女は富豪と結婚する。'
  const f = '[彼女|かの|じょ]は[富豪|ふ|ごう]と[結婚|けっ|こん]する。'
  assert.equal(furiganaToText(parseFurigana(f)), text)
  assert.equal(highlightPlainText(text, '富豪').filter((s) => s.highlight).map((s) => s.base).join(''), '富豪')
})

test('safeTatoebaUrl', () => {
  assert.equal(safeTatoebaUrl('https://tatoeba.org/en/sentences/show/1'), 'https://tatoeba.org/en/sentences/show/1')
  assert.equal(safeTatoebaUrl('javascript:alert(1)'), null)
  assert.equal(safeTatoebaUrl('https://evil.example/https://tatoeba.org/'), null)
  assert.equal(safeTatoebaUrl('http://tatoeba.org/x'), null)
  assert.equal(safeTatoebaUrl(null), null)
  assert.equal(safeTatoebaUrl(undefined), null)
})

test('daily word card gating: resolveExample on loading/partial words', () => {
  // DailyWordCard only calls it with a loaded word, but it must never throw.
  for (const w of [null, undefined, {}, { japanese: '猫' }, 'str', 42]) {
    assert.deepEqual(resolveExample(w), { source: 'none' })
  }
  assert.deepEqual(resolveExample({ japanese: '猫', tatoeba_example: null }), { source: 'empty', state: 'pending' })
  assert.deepEqual(resolveExample({ tatoeba_example: { found: false } }), { source: 'empty', state: 'not_found' })
  // found without a Jisho example_sentence: Tatoeba is shown.
  const ex = { found: true, sentence: { text: '猫がいる。' } }
  assert.deepEqual(resolveExample({ japanese: '猫', tatoeba_example: ex }), { source: 'tatoeba', example: ex })
})

test('resolveExample matrix: state x Jisho', () => {
  const found = { found: true, sentence: { text: '猫がいる。' } }
  const states = {
    found: { tatoeba_example: found },
    not_found: { tatoeba_example: { found: false } },
    pending: { tatoeba_example: null },
    unavailable: {},
  }
  const jishos = {
    present: { example_sentence: '  猫がいる。 ', example_translation: ' There is a cat. ' },
    presentNoTranslation: { example_sentence: 'x', example_translation: null },
    absent: {},
    nullSentence: { example_sentence: null },
    emptyString: { example_sentence: '', example_translation: 'ignored' },
    spaces: { example_sentence: '   ', example_translation: 'ignored' },
  }
  const expectedNoJisho = {
    found: { source: 'tatoeba', example: found },
    not_found: { source: 'empty', state: 'not_found' },
    pending: { source: 'empty', state: 'pending' },
    unavailable: { source: 'none' },
  }
  for (const [s, base] of Object.entries(states)) {
    for (const [j, extra] of Object.entries(jishos)) {
      const got = resolveExample({ ...base, ...extra })
      const hasJisho = j === 'present' || j === 'presentNoTranslation'
      let want = expectedNoJisho[s]
      if (s !== 'found' && hasJisho) {
        want =
          j === 'present'
            ? { source: 'jisho', sentence: '猫がいる。', translation: 'There is a cat.' }
            : { source: 'jisho', sentence: 'x', translation: null }
      }
      assert.deepEqual(got, want, `${s} / ${j}`)
    }
  }
  assert.deepEqual(resolveExample(null), { source: 'none' })
  assert.deepEqual(resolveExample(undefined), { source: 'none' })
  assert.deepEqual(resolveExample('str'), { source: 'none' })
  assert.deepEqual(resolveExample({ example_sentence: 'a', example_translation: '  ' }), {
    source: 'jisho',
    sentence: 'a',
    translation: null,
  })
})

test('highlightPlainText: falls back to reading when word is absent', () => {
  const text = 'ねこがいる。ねこ'
  const out = highlightPlainText(text, '猫', 'ねこ')
  assert.deepEqual(out, [
    { base: 'ねこ', highlight: true },
    { base: 'がいる。', highlight: false },
    { base: 'ねこ', highlight: true },
  ])
  // word wins when both are present
  const both = highlightPlainText('猫とねこ', '猫', 'ねこ')
  assert.equal(hl(both), '猫')
  // neither present
  assert.deepEqual(highlightPlainText('犬', '猫', 'ねこ'), [{ base: '犬', highlight: false }])
  // empty / missing reading
  assert.deepEqual(highlightPlainText('ねこ', '猫', ''), [{ base: 'ねこ', highlight: false }])
  assert.deepEqual(highlightPlainText('ねこ', '猫', null), [{ base: 'ねこ', highlight: false }])
  for (const [w, r] of [['猫', 'ねこ'], ['猫', ''], ['', 'ねこ'], ['zzz', 'qqq']]) {
    for (const t of [text, '猫とねこ', '犬']) {
      assert.equal(highlightPlainText(t, w, r).map((s) => s.base).join(''), t, `${t} / ${w} / ${r}`)
    }
  }
})
