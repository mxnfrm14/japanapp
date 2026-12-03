import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CaretRightIcon } from '@phosphor-icons/react'
import { useInfiniteKanji } from '../hooks/useApi'
import { useFavoriteItems } from '../hooks/useFavorites'
import FavoriteButton from '../components/FavoriteButton'
import FavoritesNotice from '../components/FavoritesNotice'
import SegmentedControl from '../components/SegmentedControl'
import PageHeader from '../components/PageHeader'

const VIEW_MODES = [
  { value: 'cards', label: 'Card view' },
  { value: 'list', label: 'List view' },
]

const JLPT_LEVELS = [
  { value: 'all', label: <><span className="md:hidden">All</span><span className="hidden md:inline">All levels</span></> },
  { value: '5', label: 'N5' },
  { value: '4', label: 'N4' },
  { value: '3', label: 'N3' },
  { value: '2', label: 'N2' },
  { value: '1', label: 'N1' },
]

const PAGE_SIZE = 50

const formatReadings = (readings = []) => {
  if (!Array.isArray(readings) || readings.length === 0) {
    return '—'
  }

  return readings.join(' · ')
}

function KanjiCard({ item, favorites }) {
  const navigate = useNavigate()

  return (
    <article className="card flex h-full flex-col">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="font-cjk text-5xl leading-none text-text-primary md:text-6xl">{item.kanji}</div>
        </div>

        <div className="flex items-center gap-2">
          <div className="badge badge-lg badge-primary">N{item.jlpt_level ?? '—'}</div>
          <FavoriteButton {...favorites.forItem(item.id)} />
        </div>
      </div>

      <div className="mt-4 space-y-3 text-sm text-text-secondary">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">Onyomi</div>
          <p className="mt-1 text-text-primary">{formatReadings(item.onyomi)}</p>
        </div>

        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">Kunyomi</div>
          <p className="mt-1 text-text-primary">{formatReadings(item.kunyomi)}</p>
        </div>
      </div>

      <p className="mt-4 flex-1 text-sm leading-6 text-text-primary">{item.meaning || 'No meaning provided.'}</p>

      <button
        type="button"
        onClick={() => navigate(`/kanji/${item.id}`, { state: { item } })}
        className="btn btn-secondary mt-5"
      >
        See more
      </button>
    </article>
  )
}

function MobileKanjiCard({ item, favorites }) {
  return (
    <article className="card relative flex h-full min-w-0 flex-col p-3">
      <Link
        to={`/kanji/${item.id}`}
        state={{ item }}
        aria-label={`Open ${item.kanji}`}
        className="absolute inset-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      />
      <div className="font-cjk text-5xl leading-tight text-text-primary">{item.kanji}</div>
      <p className="mt-3 line-clamp-2 text-sm leading-5 text-text-primary [overflow-wrap:anywhere]">
        {item.meaning || 'No meaning provided.'}
      </p>
      <div className="mt-auto flex items-center justify-between gap-1 pt-3">
        <span className="badge badge-primary badge-sm shrink-0">N{item.jlpt_level ?? '—'}</span>
        <div className="relative z-10">
          <FavoriteButton {...favorites.forItem(item.id)} />
        </div>
      </div>
    </article>
  )
}

const VISIBLE_ROW_READINGS = 4

/** One reading group (on'yomi or kun'yomi) rendered as pills, like the vocabulary tag column. */
function ReadingPills({ label, readings }) {
  const values = Array.isArray(readings) ? readings : []

  if (values.length === 0) {
    return null
  }

  const hiddenCount = values.length - VISIBLE_ROW_READINGS

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-9 shrink-0 text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">{label}</span>
      {values.slice(0, VISIBLE_ROW_READINGS).map((reading) => (
        <span key={`${label}-${reading}`} className="chip whitespace-nowrap font-cjk text-xs">
          {reading}
        </span>
      ))}
      {hiddenCount > 0 ? <span className="text-xs font-medium text-text-muted">+{hiddenCount}</span> : null}
    </div>
  )
}

function KanjiRow({ item, favorites }) {
  const navigate = useNavigate()

  const openDetail = () => navigate(`/kanji/${item.id}`, { state: { item } })

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openDetail()
    }
  }

  const hasReadings = (item.onyomi || []).length > 0 || (item.kunyomi || []).length > 0

  return (
    <tr
      role="button"
      tabIndex={0}
      onClick={openDetail}
      onKeyDown={handleKeyDown}
      aria-label={`Open ${item.kanji}`}
      className="group cursor-pointer transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-none"
    >
      <td className="w-px whitespace-nowrap px-6 py-4 align-middle">
        <div className="flex items-center gap-2">
          <span className="font-cjk text-3xl leading-tight text-text-primary">{item.kanji}</span>
          <CaretRightIcon
            size={16}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 text-primary-text opacity-0 transition-all duration-200 group-hover:translate-x-1 group-hover:opacity-100 group-focus-visible:translate-x-1 group-focus-visible:opacity-100"
          />
        </div>
      </td>

      <td className="px-6 py-4 align-middle text-sm leading-6 text-text-primary">
        {item.meaning || <span className="text-text-muted">No meaning provided.</span>}
      </td>

      <td className="min-w-[22rem] px-6 py-4 align-middle">
        {hasReadings ? (
          <div className="flex flex-col gap-1.5">
            <ReadingPills label="On" readings={item.onyomi} />
            <ReadingPills label="Kun" readings={item.kunyomi} />
          </div>
        ) : (
          <span className="text-xs text-text-muted">—</span>
        )}
      </td>

      <td className="px-6 py-4 align-middle">
        <span className="badge badge-primary badge-sm whitespace-nowrap">N{item.jlpt_level ?? '—'}</span>
      </td>

      <td className="px-6 py-4 text-right align-middle text-sm tabular-nums text-text-muted">
        {item.frequency_rank ? `#${item.frequency_rank}` : '—'}
      </td>
      <td className="px-4 py-4 align-middle">
        <FavoriteButton {...favorites.forItem(item.id)} />
      </td>
    </tr>
  )
}

export default function Kanji() {
  const [viewMode, setViewMode] = useState('cards')
  const [activeLevel, setActiveLevel] = useState('all')

  // Level filtering happens server-side: changing it swaps the query key, which
  // discards loaded pages and refetches from page 1. The backend orders by
  // frequency rank, so there is nothing to re-sort on the client.
  const {
    data,
    error,
    isPending,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteKanji({
    limit: PAGE_SIZE,
    jlptLevel: activeLevel === 'all' ? undefined : activeLevel,
  })

  const loadedItems = useMemo(() => (data?.pages ?? []).flatMap((page) => page?.items ?? []), [data])
  const favorites = useFavoriteItems('kanji', loadedItems.map((item) => item.id))

  const sentinelRef = useRef(null)

  // Start the next page while the sentinel is still below the fold so the list
  // keeps growing before the user actually reaches the end.
  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || !hasNextPage) {
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchNextPage()
        }
      },
      { rootMargin: '800px 0px' },
    )

    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasNextPage, fetchNextPage, viewMode])

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Kanji"
        jp="漢字"
        description="Browse kanji in card or list form and sort them by JLPT level from N5 to N1."
        className="mb-4"
      />

      <div className="mb-5 flex min-w-0 flex-col gap-4 md:mb-6">
        <div className="flex min-w-0 flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <SegmentedControl
            options={VIEW_MODES}
            value={viewMode}
            onChange={setViewMode}
            ariaLabel="Kanji view"
            className="hidden md:block md:w-64"
          />
          <SegmentedControl
            options={JLPT_LEVELS}
            value={activeLevel}
            onChange={setActiveLevel}
            ariaLabel="JLPT level"
            className="w-full md:max-w-5xl"
          />
        </div>
      </div>

      <FavoritesNotice favorites={favorites} />
      {isPending ? (
        <div className="state-panel" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>Loading kanji...</span>
        </div>
      ) : isError ? (
        <div className="state-panel state-panel-error" role="alert">
          <p className="font-semibold">Couldn&apos;t load kanji.</p>
          {error instanceof Error && error.message ? (
            <p className="text-xs text-text-muted">{error.message}</p>
          ) : null}
          <button type="button" onClick={() => refetch()} className="btn btn-secondary btn-sm">
            Try again
          </button>
        </div>
      ) : loadedItems.length === 0 ? (
        <div className="state-panel">No kanji found for the selected level.</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:hidden">
            {loadedItems.map((item) => (
              <MobileKanjiCard key={item.id} item={item} favorites={favorites} />
            ))}
          </div>
          {viewMode === 'cards' ? (
            <div className="hidden gap-4 md:grid md:grid-cols-2 xl:grid-cols-3">
              {loadedItems.map((item) => (
                <KanjiCard key={item.id} item={item} favorites={favorites} />
              ))}
            </div>
          ) : (
            <div className="card hidden overflow-hidden p-0 md:block">
              <div className="overflow-x-auto">
                <table className="min-w-full table-auto">
                  <thead className="border-b border-border bg-surface-raised text-left text-xs font-semibold uppercase tracking-[0.15em] text-text-muted">
                    <tr>
                      <th scope="col" className="w-px whitespace-nowrap px-6 py-3.5 font-semibold">Kanji</th>
                      <th scope="col" className="w-full px-6 py-3.5 font-semibold">Meaning</th>
                      <th scope="col" className="min-w-[22rem] whitespace-nowrap px-6 py-3.5 font-semibold">Readings</th>
                      <th scope="col" className="whitespace-nowrap px-6 py-3.5 font-semibold">Level</th>
                      <th scope="col" className="whitespace-nowrap px-6 py-3.5 text-right font-semibold">Rank</th>
                      <th scope="col" className="px-4 py-3.5 font-semibold">Favorite</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {loadedItems.map((item) => (
                      <KanjiRow key={item.id} item={item} favorites={favorites} />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {!isPending && !isError ? (
        <div ref={sentinelRef} className="py-8 text-center text-sm text-text-muted">
          {isFetchingNextPage
            ? 'Loading more...'
            : hasNextPage
              ? 'Scroll for more'
              : loadedItems.length > 0
                ? `End of list, ${loadedItems.length} items`
                : null}
        </div>
      ) : null}
    </div>
  )
}
