import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowDownIcon, ArrowUpIcon, CaretRightIcon } from '@phosphor-icons/react'
import { useInfiniteVocabulary, useFetchVocabularyTags } from '../hooks/useApi'
import { useFavoriteItems } from '../hooks/useFavorites'
import FavoriteButton from '../components/FavoriteButton'
import FavoritesNotice from '../components/FavoritesNotice'
import SegmentedControl from '../components/SegmentedControl'
import PageHeader from '../components/PageHeader'
import SearchField from '../components/SearchField'

const PAGE_SIZE = 50

const VIEW_MODES = [
  { value: 'cards', label: 'Card view' },
  { value: 'list', label: 'List view' },
]

// Keys are the sort direction on `difficulty_level`, where 5 is N5 (easiest).
const LEVEL_ORDERS = [
  { key: 'desc', icon: ArrowDownIcon, label: 'Easiest first (N5 → N1)' },
  { key: 'asc', icon: ArrowUpIcon, label: 'Hardest first (N1 → N5)' },
]

function VocabularyItemCard({ item, favorites }) {
  const navigate = useNavigate()

  return (
    <article className="card flex h-full flex-col">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="font-display text-3xl text-text-primary md:text-4xl">{item.japanese}</div>
          <div className="mt-1 text-sm text-text-secondary">{item.reading || '—'}</div>
        </div>

        <div className="flex items-center gap-2">
          <div className="badge badge-lg badge-primary">N{item.difficulty_level ?? '—'}</div>
          <FavoriteButton {...favorites.forItem(item.id)} />
        </div>
          
      </div>

      <p className="mt-4 flex-1 text-sm leading-6 text-text-primary">{item.meaning || 'No meaning provided.'}</p>

      <div className="mt-4 flex flex-wrap gap-2">
        {(item.tags || []).length > 0 ? (
          item.tags.map((tag) => (
            <span key={tag} className="chip text-xs">
              {tag}
            </span>
          ))
        ) : (
          <span className="chip border border-dashed border-border-strong bg-transparent text-xs text-text-muted">
            No tags
          </span>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between text-xs text-text-muted">
        <span>Rank #{item.frequency_rank ?? '—'}</span>
        <span>{item.reading ? `${item.reading}` : 'Reading unavailable'}</span>
      </div>

      <button
        type="button"
        onClick={() => navigate(`/vocabulary/${item.id}`, { state: { item } })}
        className="btn btn-secondary mt-5"
      >
        See more
      </button>
    </article>
  )
}

function MobileVocabularyCard({ item, favorites }) {
  return (
    <article className="card relative flex h-full min-w-0 flex-col p-3">
      <Link
        to={`/vocabulary/${item.id}`}
        state={{ item }}
        aria-label={`Open ${item.japanese}`}
        className="absolute inset-0 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      />
      <div className="line-clamp-2 font-cjk text-xl leading-snug text-text-primary [overflow-wrap:anywhere]">{item.japanese}</div>
      <div className="mt-1 truncate font-cjk text-xs text-text-secondary">{item.reading || '—'}</div>
      <p className="mt-3 line-clamp-2 text-sm leading-5 text-text-primary [overflow-wrap:anywhere]">
        {item.meaning || 'No meaning provided.'}
      </p>
      <div className="mt-auto flex items-center justify-between gap-1 pt-3">
        <span className="badge badge-primary badge-sm shrink-0">N{item.difficulty_level ?? '—'}</span>
        <div className="relative z-10">
          <FavoriteButton {...favorites.forItem(item.id)} />
        </div>
      </div>
    </article>
  )
}

const VISIBLE_ROW_TAGS = 3

function VocabularyItemRow({ item, favorites }) {
  const navigate = useNavigate()

  const openDetail = () => navigate(`/vocabulary/${item.id}`, { state: { item } })

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openDetail()
    }
  }

  const itemTags = item.tags || []
  const hiddenTagCount = itemTags.length - VISIBLE_ROW_TAGS

  return (
    <tr
      role="button"
      tabIndex={0}
      onClick={openDetail}
      onKeyDown={handleKeyDown}
      aria-label={`Open ${item.japanese}`}
      className="group cursor-pointer transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-none"
    >
      <td className="w-px min-w-[16rem] whitespace-nowrap px-6 py-4 align-middle">
        <div className="flex items-center gap-2">
          <span className="font-display text-2xl leading-tight text-text-primary">{item.japanese}</span>
          <CaretRightIcon
            size={16}
            weight="bold"
            aria-hidden="true"
            className="shrink-0 text-primary-text opacity-0 transition-all duration-200 group-hover:translate-x-1 group-hover:opacity-100 group-focus-visible:translate-x-1 group-focus-visible:opacity-100"
          />
        </div>
        <div className="mt-0.5 text-sm text-text-secondary">{item.reading || '—'}</div>
      </td>

      <td className="px-6 py-4 align-middle text-sm leading-6 text-text-primary">
        {item.meaning || <span className="text-text-muted">No meaning provided.</span>}
      </td>

      <td className="px-6 py-4 align-middle">
        <div className="flex flex-wrap items-center gap-1.5">
          {itemTags.length > 0 ? (
            <>
              {itemTags.slice(0, VISIBLE_ROW_TAGS).map((tag) => (
                <span key={tag} className="chip whitespace-nowrap text-xs">
                  {tag}
                </span>
              ))}
              {hiddenTagCount > 0 ? (
                <span className="text-xs font-medium text-text-muted">+{hiddenTagCount}</span>
              ) : null}
            </>
          ) : (
            <span className="text-xs text-text-muted">—</span>
          )}
        </div>
      </td>

      <td className="px-6 py-4 align-middle">
        <span className="badge badge-primary badge-sm whitespace-nowrap">N{item.difficulty_level ?? '—'}</span>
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

export default function Vocabulary() {
  const [viewMode, setViewMode] = useState('cards')
  const [levelOrder, setLevelOrder] = useState('desc')
  const [activeTag, setActiveTag] = useState('all')

  const tagsQuery = useFetchVocabularyTags()

  // Ordering and tag filtering happen server-side: changing either swaps the query
  // key, which discards loaded pages and refetches from page 1.
  const {
    data,
    error,
    isPending,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteVocabulary({
    limit: PAGE_SIZE,
    order: levelOrder,
    tag: activeTag === 'all' ? undefined : activeTag,
  })

  const loadedItems = useMemo(() => (data?.pages ?? []).flatMap((page) => page?.items ?? []), [data])
  const favorites = useFavoriteItems('vocabulary', loadedItems.map((item) => item.id))

  const tags = useMemo(
    () => (Array.isArray(tagsQuery.data?.tags) ? tagsQuery.data.tags : []),
    [tagsQuery.data],
  )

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
        title="Vocabulary"
        jp="単語"
        description="Browse vocabulary in card or list form, then sort by JLPT-style level or by tags."
        className="mb-4"
      />

      <div className="mb-5 flex min-w-0 flex-col gap-4 md:mb-6">
        <SearchField className="w-full md:hidden" />

        <div className="hidden gap-3 md:flex md:flex-col xl:flex-row xl:items-center xl:justify-between">
          <SegmentedControl
            options={VIEW_MODES}
            value={viewMode}
            onChange={setViewMode}
            ariaLabel="Vocabulary view"
            className="w-64 max-w-full"
          />

          <div className="inline-flex w-fit items-center gap-1 rounded-2xl bg-surface-raised p-1">
            <span className="px-3 text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">Level</span>
            {LEVEL_ORDERS.map((order) => {
              const isActive = levelOrder === order.key
              const Icon = order.icon

              return (
                <button
                  key={order.key}
                  type="button"
                  onClick={() => setLevelOrder(order.key)}
                  title={order.label}
                  aria-label={order.label}
                  aria-pressed={isActive}
                  className={`rounded-xl p-2.5 transition-all ${isActive ? 'bg-primary text-on-primary shadow-sm' : 'text-text-secondary hover:bg-hover hover:text-text-primary'}`}
                >
                  <Icon size={18} weight="bold" />
                </button>
              )
            })}
          </div>
        </div>

        <div className="grid min-w-0 grid-cols-2 gap-3 md:block md:max-w-2xl">
          <div className="flex min-w-0 flex-col gap-2 md:hidden">
            <label htmlFor="level-order" className="text-xs font-semibold uppercase tracking-[0.15em] text-text-muted">Level order</label>
            <button
              id="level-order"
              type="button"
              onClick={() => setLevelOrder((order) => order === 'desc' ? 'asc' : 'desc')}
              aria-label={levelOrder === 'desc' ? 'Sort hardest first (N1 to N5)' : 'Sort easiest first (N5 to N1)'}
              className="btn btn-secondary h-11 w-full min-w-0"
            >
              <span>N5</span>
              <CaretRightIcon
                size={16}
                weight="bold"
                aria-hidden="true"
                className={`shrink-0 transition-transform ${levelOrder === 'asc' ? 'rotate-180' : ''}`}
              />
              <span>N1</span>
            </button>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="tag-filter" className="text-xs font-semibold uppercase tracking-[0.15em] text-text-muted">
              Tag filter
            </label>
            <select
              id="tag-filter"
              value={activeTag}
              onChange={(event) => setActiveTag(event.target.value)}
              className="field min-w-0 truncate"
            >
              <option value="all">All tags</option>
              {tags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <FavoritesNotice favorites={favorites} />
      {isPending ? (
        <div className="state-panel" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>Loading vocabulary...</span>
        </div>
      ) : isError ? (
        <div className="state-panel state-panel-error" role="alert">
          <p className="font-semibold">Couldn&apos;t load vocabulary.</p>
          {error instanceof Error && error.message ? (
            <p className="text-xs text-text-muted">{error.message}</p>
          ) : null}
          <button type="button" onClick={() => refetch()} className="btn btn-secondary btn-sm">
            Try again
          </button>
        </div>
      ) : loadedItems.length === 0 ? (
        <div className="state-panel">No vocabulary matches this filter.</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:hidden">
            {loadedItems.map((item) => (
              <MobileVocabularyCard key={item.id} item={item} favorites={favorites} />
            ))}
          </div>
          {viewMode === 'cards' ? (
            <div className="hidden gap-4 md:grid md:grid-cols-2 xl:grid-cols-3">
              {loadedItems.map((item) => (
                <VocabularyItemCard key={item.id} item={item} favorites={favorites} />
              ))}
            </div>
          ) : (
            <div className="card hidden overflow-hidden p-0 md:block">
              <div className="overflow-x-auto">
                <table className="min-w-full table-auto">
                  <thead className="border-b border-border bg-surface-raised text-left text-xs font-semibold uppercase tracking-[0.15em] text-text-muted">
                    <tr>
                      <th scope="col" className="w-px min-w-[16rem] whitespace-nowrap px-6 py-3.5 font-semibold">Word</th>
                      <th scope="col" className="w-full px-6 py-3.5 font-semibold">Meaning</th>
                      <th scope="col" className="whitespace-nowrap px-6 py-3.5 font-semibold">Tags</th>
                      <th scope="col" className="whitespace-nowrap px-6 py-3.5 font-semibold">Level</th>
                      <th scope="col" className="whitespace-nowrap px-6 py-3.5 text-right font-semibold">Rank</th>
                      <th scope="col" className="px-4 py-3.5 font-semibold">Favorite</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {loadedItems.map((item) => (
                      <VocabularyItemRow key={item.id} item={item} favorites={favorites} />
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
