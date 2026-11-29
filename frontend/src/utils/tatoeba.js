export function getTatoebaState(item) {
  if (item == null || typeof item !== 'object' || !('tatoeba_example' in item)) return 'unavailable'
  const value = item.tatoeba_example
  if (value === null) return 'pending'
  if (value && value.found === true) {
    const text = value.sentence?.text
    if (typeof text === 'string' && text.trim() !== '') return 'found'
  }
  return 'not_found'
}

export function parseFurigana(str) {
  if (typeof str !== 'string' || str === '') return null

  const segments = []
  let i = 0
  let plain = ''

  const flushPlain = () => {
    if (plain) segments.push({ base: plain })
    plain = ''
  }

  while (i < str.length) {
    const ch = str[i]
    if (ch === ']') return null
    if (ch !== '[') {
      plain += ch
      i += 1
      continue
    }

    const end = str.indexOf(']', i + 1)
    if (end === -1) return null
    const inner = str.slice(i + 1, end)
    if (inner.includes('[')) return null

    const parts = inner.split('|')
    if (parts.length < 2) return null
    const [base, ...readings] = parts
    if (!base) return null

    flushPlain()
    const chars = Array.from(base)
    if (readings.length > 1 && readings.length === chars.length) {
      chars.forEach((c, idx) => {
        segments.push(readings[idx] ? { base: c, ruby: readings[idx] } : { base: c })
      })
    } else {
      const ruby = readings.join('')
      segments.push(ruby ? { base, ruby } : { base })
    }
    i = end + 1
  }

  flushPlain()
  return segments.length > 0 ? segments : null
}

export function furiganaToText(segments) {
  if (!Array.isArray(segments)) return ''
  return segments.map((segment) => segment.base).join('')
}

// UTF-16 [start, end) ranges of every non-overlapping occurrence of `word` in `text`.
function findRanges(text, word) {
  const ranges = []
  if (typeof word !== 'string' || word === '' || typeof text !== 'string') return ranges
  for (let index = text.indexOf(word); index !== -1; index = text.indexOf(word, index + word.length)) {
    ranges.push([index, index + word.length])
  }
  return ranges
}

// Returns [{ base, ruby?, highlight }]. Plain segments are split at exact occurrence
// bounds; ruby segments are indivisible and highlighted if they intersect an occurrence.
export function highlightSegments(segments, word) {
  if (!Array.isArray(segments)) return []
  const ranges = findRanges(furiganaToText(segments), word)
  const out = []
  let position = 0
  for (const segment of segments) {
    const start = position
    const end = start + segment.base.length
    position = end

    if (segment.ruby) {
      const highlight = ranges.some(([from, to]) => start < to && end > from)
      out.push({ ...segment, highlight })
      continue
    }

    let cursor = start
    for (const [from, to] of ranges) {
      if (to <= cursor || from >= end) continue
      const a = Math.max(from, cursor)
      const b = Math.min(to, end)
      if (a > cursor) out.push({ base: segment.base.slice(cursor - start, a - start), highlight: false })
      out.push({ base: segment.base.slice(a - start, b - start), highlight: true })
      cursor = b
    }
    if (cursor < end) out.push({ base: segment.base.slice(cursor - start), highlight: false })
  }
  return out
}

export function highlightPlainText(text, word, reading) {
  const source = typeof text === 'string' ? text : ''
  let ranges = findRanges(source, word)
  if (ranges.length === 0) ranges = findRanges(source, reading)
  if (ranges.length === 0) return [{ base: source, highlight: false }]
  const out = []
  let cursor = 0
  for (const [from, to] of ranges) {
    if (from > cursor) out.push({ base: source.slice(cursor, from), highlight: false })
    out.push({ base: source.slice(from, to), highlight: true })
    cursor = to
  }
  if (cursor < source.length) out.push({ base: source.slice(cursor), highlight: false })
  return out
}

// Tatoeba first, Jisho as fallback.
export function resolveExample(item) {
  const state = getTatoebaState(item)
  if (state === 'found') return { source: 'tatoeba', example: item.tatoeba_example }
  if (item != null && typeof item === 'object') {
    const raw = item.example_sentence
    if (typeof raw === 'string' && raw.trim() !== '') {
      const t = item.example_translation
      const translation = typeof t === 'string' && t.trim() !== '' ? t.trim() : null
      return { source: 'jisho', sentence: raw.trim(), translation }
    }
  }
  if (state === 'pending' || state === 'not_found') return { source: 'empty', state }
  return { source: 'none' }
}

export function safeTatoebaUrl(url) {
  return typeof url === 'string' && url.startsWith('https://tatoeba.org/') ? url : null
}
