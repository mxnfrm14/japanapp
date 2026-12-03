import {
  ArrowRightIcon,
  BookOpenIcon,
  CaretDownIcon,
  CardsIcon,
  MagnifyingGlassIcon,
  NotebookIcon,
  SparkleIcon,
  TranslateIcon,
} from '@phosphor-icons/react'
import { Link } from 'react-router-dom'

const features = [
  {
    title: 'Kana',
    japanese: 'かな',
    description: 'Learn hiragana and katakana with clear, beginner-friendly charts.',
    icon: <span lang="ja" className="font-cjk text-xl font-bold">あ</span>,
  },
  {
    title: 'Kanji',
    japanese: '漢字',
    description: 'Explore readings, meanings and the vocabulary behind each character.',
    icon: <span lang="ja" className="font-cjk text-xl font-bold">字</span>,
  },
  {
    title: 'Vocabulary',
    japanese: '単語',
    description: 'Discover useful Japanese words, examples and related kanji.',
    icon: <BookOpenIcon size={22} weight="bold" />,
  },
  {
    title: 'Daily diary',
    japanese: '日記',
    description: 'Write in Japanese and get thoughtful AI corrections and explanations.',
    icon: <NotebookIcon size={22} weight="bold" />,
  },
  {
    title: 'AI tutor',
    japanese: '会話',
    description: 'Practice conversations, ask grammar questions and try out new phrases.',
    icon: <SparkleIcon size={22} weight="bold" />,
  },
  {
    title: 'Search & save',
    japanese: '検索',
    description: 'Look up words and kanji, then keep the ones you want to revisit.',
    icon: <MagnifyingGlassIcon size={22} weight="bold" />,
  },
]

const steps = [
  { number: '一', title: 'Create your account', description: 'Sign up in just a few moments.' },
  { number: '二', title: 'Choose what to explore', description: 'Start with kana, kanji or vocabulary.' },
  { number: '三', title: 'Make it a daily habit', description: 'Write, ask questions and keep discovering.' },
]

const faqs = [
  {
    question: 'Do I need to know Japanese already?',
    answer: 'No. You can start with hiragana and katakana, then explore more as you learn.',
  },
  {
    question: 'What can I practice with Sachi?',
    answer: 'Explore kana, kanji and vocabulary, write diary entries, and practice with the AI tutor.',
  },
  {
    question: 'Can I use Sachi on my phone?',
    answer: 'Yes. Sachi works in modern mobile and desktop browsers.',
  },
  {
    question: 'Are flashcards available?',
    answer: 'Flashcard review is coming soon. For now, you can browse and revisit vocabulary.',
  },
]

function Brand({ small = false }) {
  return (
    <span className="flex items-center gap-2.5">
      <img
        src="/android-chrome-192x192.png"
        alt=""
        width={small ? 30 : 36}
        height={small ? 30 : 36}
        className="rounded-lg"
      />
      <span className="font-display text-xl font-bold tracking-tight">Sachi</span>
    </span>
  )
}

function SignUpLink({ children, prominent = false, className = '' }) {
  return (
    <Link
      to="/login?mode=signup"
      className={`${prominent ? 'btn btn-primary btn-lg shadow-primary' : 'btn btn-primary'} ${className}`}
    >
      {children}
    </Link>
  )
}

export default function LandingPage() {
  return (
    <div className="min-h-screen overflow-hidden bg-bg text-text-primary">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3">
          <a href="#top" aria-label="Sachi home"><Brand /></a>
          <nav aria-label="Page navigation" className="hidden items-center gap-8 text-sm font-medium text-text-secondary md:flex">
            <a href="#features" className="transition-colors hover:text-text-primary">Features</a>
            <a href="#how-it-works" className="transition-colors hover:text-text-primary">How it works</a>
            <a href="#faq" className="transition-colors hover:text-text-primary">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/login" className="hidden min-h-11 items-center px-3 text-sm font-semibold text-text-secondary transition-colors hover:text-text-primary sm:inline-flex">
              Sign in
            </Link>
            <SignUpLink>Create an account</SignUpLink>
          </div>
        </div>
      </header>

      <main id="top">
        <section className="relative isolate">
          <span aria-hidden="true" className="pointer-events-none absolute -right-20 top-1/2 -z-10 -translate-y-1/2 select-none font-cjk text-[24rem] font-bold leading-none text-primary/5 md:text-[34rem]">
            幸
          </span>
          <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 py-20 md:grid-cols-[1.1fr_0.9fr] md:py-28">
            <div>
              <p className="mb-5 inline-flex items-center gap-2 rounded-full bg-primary-subtle px-3 py-1 text-sm font-medium text-primary-text">
                <TranslateIcon size={16} weight="bold" aria-hidden="true" />
                日本語を学ぼう · Let's learn Japanese
              </p>
              <h1 className="max-w-2xl text-5xl font-extrabold leading-[1.08] tracking-tight sm:text-6xl">
                A little Japanese,<br />
                <span className="text-primary-text">every day.</span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-text-secondary">
                Learn kana, kanji and vocabulary, practice writing with an AI tutor, and build a Japanese habit that feels like yours.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <SignUpLink prominent>
                  Get started <ArrowRightIcon size={18} weight="bold" aria-hidden="true" />
                </SignUpLink>
                <a href="#features" className="btn btn-secondary btn-lg">
                  Explore the app <CaretDownIcon size={16} weight="bold" aria-hidden="true" />
                </a>
              </div>
              <p className="mt-4 text-sm text-text-muted">New to Japanese? Start right from the basics.</p>
            </div>

            <div className="relative mx-auto w-full max-w-md">
              <div aria-hidden="true" className="absolute -bottom-4 -right-4 h-full w-full rounded-3xl border border-border bg-surface-raised/60" />
              <article className="relative rounded-3xl border border-border bg-surface p-7 shadow-lg sm:p-9">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">
                  <span>Kanji spotlight</span>
                  <span lang="ja" className="font-cjk text-primary-text">漢字</span>
                </div>
                <p lang="ja" className="mt-7 text-center font-cjk text-8xl font-bold leading-none text-text-primary">幸</p>
                <p lang="ja" className="mt-4 text-center font-cjk text-lg text-primary-text">こう · さち</p>
                <p className="mt-1 text-center font-display text-lg font-semibold">happiness · good fortune</p>
                <div className="mt-7 rounded-2xl bg-bg p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">In a word</p>
                  <p lang="ja" className="mt-2 font-cjk text-lg font-semibold">幸せ <span className="text-sm font-normal text-text-secondary">しあわせ</span></p>
                  <p className="text-sm text-text-secondary">happiness · good fortune</p>
                </div>
                <div className="mt-5 flex items-center justify-between border-t border-border pt-4 text-sm">
                  <span className="text-text-muted">Learn at your own pace</span>
                  <BookOpenIcon size={20} className="text-primary-text" aria-hidden="true" />
                </div>
              </article>
            </div>
          </div>
        </section>

        <section id="features" className="scroll-mt-20 border-y border-border bg-surface py-20 sm:py-24">
          <div className="mx-auto max-w-7xl px-5">
            <SectionHeading japanese="機能" title="Your Japanese learning space" />
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <article key={feature.title} className="rounded-2xl border border-border bg-bg p-6 transition-shadow hover:shadow-md">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-primary-subtle text-primary-text">
                    {feature.icon}
                  </div>
                  <h3 className="mt-5 text-lg font-bold">{feature.title}</h3>
                  <p lang="ja" className="font-cjk text-sm text-text-muted">{feature.japanese}</p>
                  <p className="mt-3 text-sm leading-relaxed text-text-secondary">{feature.description}</p>
                </article>
              ))}
              <article className="flex flex-col justify-between rounded-2xl border border-dashed border-border-strong bg-surface p-6">
                <div>
                  <div className="flex size-11 items-center justify-center rounded-xl bg-surface-raised text-text-secondary">
                    <CardsIcon size={22} weight="bold" aria-hidden="true" />
                  </div>
                  <div className="mt-5 flex items-center gap-2">
                    <h3 className="text-lg font-bold">Flashcards</h3>
                    <span className="badge badge-sm badge-neutral">Coming soon</span>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-text-secondary">
                    Spaced review is on the way. Explore vocabulary in the meantime.
                  </p>
                </div>
                <Link to="/login?mode=signup" className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary-text hover:underline">
                  Start exploring <ArrowRightIcon size={16} aria-hidden="true" />
                </Link>
              </article>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-20 py-20 sm:py-24">
          <div className="mx-auto max-w-7xl px-5">
            <SectionHeading japanese="使い方" title="A simple way to get started" />
            <ol className="mt-12 grid gap-4 md:grid-cols-3">
              {steps.map((step) => (
                <li key={step.number} className="rounded-2xl border border-border bg-surface p-7">
                  <span lang="ja" className="font-cjk text-5xl font-bold text-primary-text">{step.number}</span>
                  <h3 className="mt-5 text-xl font-bold">{step.title}</h3>
                  <p className="mt-2 text-text-secondary">{step.description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="border-y border-border bg-surface py-20 sm:py-24">
          <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 md:grid-cols-2">
            <div>
              <p className="font-cjk text-sm font-semibold text-primary-text">日記 · Your diary</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Write a little. Learn a lot.</h2>
              <p className="mt-5 text-lg leading-relaxed text-text-secondary">
                Put your Japanese into your own words. Get corrections and explanations that help you understand how to make your writing sound more natural.
              </p>
            </div>
            <article className="rounded-2xl border border-border bg-bg p-6 shadow-md sm:p-8">
              <div className="flex items-center gap-2 text-sm font-medium text-text-muted">
                <NotebookIcon size={18} aria-hidden="true" /> A diary entry
              </div>
              <p lang="ja" className="mt-5 font-cjk text-xl leading-[2]">
                きのう、ともだちと
                <del className="rounded bg-error-subtle px-1 text-error no-underline line-through">すし</del>
                <ins className="rounded bg-success-subtle px-1 text-success no-underline">すしを</ins>
                たべました。
              </p>
              <div className="mt-5 rounded-xl bg-primary-subtle p-4 text-sm leading-relaxed text-text-secondary">
                <span className="font-semibold text-primary-text">A helpful note:</span>
                {' '}Use を to mark the thing being eaten.
              </div>
            </article>
          </div>
        </section>

        <section id="faq" className="scroll-mt-20 py-20 sm:py-24">
          <div className="mx-auto max-w-3xl px-5">
            <SectionHeading japanese="よくある質問" title="Frequently asked questions" />
            <div className="mt-10 divide-y divide-border rounded-2xl border border-border bg-surface">
              {faqs.map((item) => (
                <details key={item.question} className="group p-5 sm:p-6">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 font-semibold marker:content-none">
                    {item.question}
                    <CaretDownIcon size={18} className="shrink-0 text-text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="mt-3 leading-relaxed text-text-secondary">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="px-5 pb-20 sm:pb-24">
          <div className="relative mx-auto max-w-7xl overflow-hidden rounded-3xl bg-primary px-6 py-14 text-center text-on-primary sm:px-10 sm:py-16">
            <span aria-hidden="true" className="pointer-events-none absolute -left-8 -top-20 select-none font-cjk text-[16rem] font-bold leading-none opacity-10">幸</span>
            <div className="relative">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Make Japanese part of your day.</h2>
              <p className="mt-4 text-lg opacity-90">始めましょう · Your next step starts here.</p>
              <SignUpLink className="mt-8 border-surface bg-surface text-primary-text hover:bg-surface-raised">
                Create your account <ArrowRightIcon size={18} weight="bold" aria-hidden="true" />
              </SignUpLink>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-5 py-7 text-sm text-text-muted sm:flex-row">
          <Brand small />
          <p>© {new Date().getFullYear()} Sachi · 幸</p>
          <Link to="/login" className="inline-flex min-h-11 items-center font-medium hover:text-text-primary">Sign in</Link>
        </div>
      </footer>
    </div>
  )
}

function SectionHeading({ japanese, title }) {
  return (
    <div className="text-center">
      <p lang="ja" className="font-cjk text-sm font-semibold text-primary-text">{japanese}</p>
      <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{title}</h2>
    </div>
  )
}
