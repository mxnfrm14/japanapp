import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'src')
const read = (p) => readFileSync(p, 'utf8')

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })

const codeFiles = walk(src).filter((p) => /\.(jsx|js)$/.test(p))
const jsxFiles = codeFiles.filter((p) => p.endsWith('.jsx'))
const css = read(join(src, 'index.css'))

const lineOf = (text, idx) => text.slice(0, idx).split('\n').length

const forbidden = [
  /\bbg-bg-card\b/,
  /bg-\(--bg-card\)/,
  /--bg-hover/,
  /\btext-text-error\b/,
  /\btext-text-success\b/,
  /font-\(--font-cjk\)/,
  /(?<![\w-])gray-\d/,
  /(?<![\w-])red-\d/,
  /(?<![\w-])text-white(?![\w-])/,
]

test('no forbidden classes in src js/jsx', () => {
  const hits = []
  for (const file of codeFiles) {
    const text = read(file)
    for (const re of forbidden) {
      const m = re.exec(text)
      if (m) hits.push(`${file}:${lineOf(text, m.index)} ${re} -> ${m[0]}`)
    }
  }
  assert.deepEqual(hits, [])
})

test('no window.open( in src', () => {
  const hits = codeFiles.filter((f) => read(f).includes('window.open('))
  assert.deepEqual(hits, [])
})

test('index.css: !important only inside prefers-reduced-motion', () => {
  const start = css.indexOf('@media (prefers-reduced-motion')
  assert.notEqual(start, -1)
  // find matching closing brace
  let depth = 0
  let end = -1
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}' && --depth === 0) {
      end = i
      break
    }
  }
  assert.notEqual(end, -1)
  const outside = (css.slice(0, start) + css.slice(end)).replace(/\/\*[\s\S]*?\*\//g, '')
  assert.ok(!outside.includes('!important'), '!important outside reduced-motion block')
})

test('index.css: no daisyui plugin, no self-referential variables', () => {
  assert.ok(!/@plugin\s+["']daisyui/.test(css))
  const bad = []
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*var\(\s*(--[\w-]+)/g)) {
    if (m[1] === m[2]) bad.push(`${lineOf(css, m.index)} ${m[0]}`)
  }
  assert.deepEqual(bad, [])
})

test('legacy page css has no namespaced vars, !important or color: white', () => {
  const files = [
    ['pages/Home.css', /--home-/],
    ['pages/Diary.css', /--diary-/],
    ['components/Search.css', /--search-/],
  ]
  const hits = []
  for (const [f, prefix] of files) {
    // Allow-list: runtime layout variables set from JS (not token redefinitions).
    // --search-available-height is written by Search.jsx via style.setProperty.
    const allowed = ['--search-available-height']
    let text = read(join(src, f))
    for (const a of allowed) text = text.split(a).join('--allowed-runtime')
    for (const [label, re] of [
      ['prefix', prefix],
      ['!important', /!important/],
      ['color: white', /(^|[^-\w])color\s*:\s*white\b/],
    ]) {
      const m = re.exec(text)
      if (m) hits.push(`${f}:${lineOf(text, m.index)} ${label}: ${m[0].trim()}`)
    }
  }
  assert.deepEqual(hits, [])
})

test('component classes used in JSX are defined in index.css', () => {
  const names = [
    'btn', 'btn-primary', 'btn-secondary', 'btn-ghost', 'btn-sm', 'btn-lg', 'btn-circle',
    'badge', 'badge-primary', 'badge-sm', 'badge-lg', 'card', 'card-interactive',
    'chip', 'chip-active', 'icon-btn', 'field', 'state-panel', 'state-panel-error',
    'spinner', 'spinner-sm',
  ]
  const jsx = jsxFiles.map(read).join('\n')
  const missing = []
  for (const n of names) {
    const used = new RegExp(`(?<![\\w-])${n}(?![\\w-])`).test(
      [...jsx.matchAll(/(?:className|class)\s*=\s*(?:"([^"]*)"|\{([^}]*)\}|'([^']*)')|`([^`]*)`|"([^"]*)"/g)]
        .map((m) => m[0])
        .join('\n'),
    )
    if (!used) continue
    if (!new RegExp(`\\.${n}(?![\\w-])`).test(css)) missing.push(n)
  }
  assert.deepEqual(missing, [])
})

test('Flashcards.jsx makes no network calls', () => {
  const text = read(join(src, 'pages', 'Flashcards.jsx'))
  assert.ok(!/apiClient/.test(text))
  assert.ok(!/useApi/.test(text))
})

test('daisyui/autoprefixer removed; legacy files gone', () => {
  const pkg = JSON.parse(read(join(root, 'package.json')))
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  assert.ok(!('daisyui' in deps))
  assert.ok(!('autoprefixer' in deps))
  assert.ok(!existsSync(join(root, 'tailwind.config.js')))
  assert.ok(!existsSync(join(src, 'App.css')))
})

test('built css (dist) has container-md, max-w-md and spin keyframes', (t) => {
  const dir = join(root, 'dist', 'assets')
  if (!existsSync(dir)) return t.skip('dist not built')
  const built = readdirSync(dir)
    .filter((f) => f.endsWith('.css'))
    .map((f) => read(join(dir, f)))
    .join('\n')
  assert.ok(built.includes('--container-md:28rem'))
  assert.ok(/\.max-w-md\b/.test(built))
  assert.ok(/@keyframes spin\b/.test(built))
})
