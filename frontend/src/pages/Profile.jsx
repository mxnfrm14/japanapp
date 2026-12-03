import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BookmarkSimpleIcon, GearIcon, UserIcon } from '@phosphor-icons/react'
import { useAuthStore } from '../stores/authStore'
import { useFavoriteMutation, useFavoritesList } from '../hooks/useFavorites'
import FavoriteButton from '../components/FavoriteButton'
import FavoritesNotice from '../components/FavoritesNotice'
import SegmentedControl from '../components/SegmentedControl'

const FILTERS = [
  { value: 'all', label: 'All favorites' },
  { value: 'vocabulary', label: 'Vocabulary' },
  { value: 'kanji', label: 'Kanji' },
]

export default function Profile() {
  const user = useAuthStore((state) => state.user)
  const [filter, setFilter] = useState('all')
  const favorites = useFavoritesList(filter === 'all' ? undefined : filter)
  const mutation = useFavoriteMutation()
  const items = (favorites.data?.pages ?? []).flatMap((page) => page.items)
  const displayName = user?.display_name || user?.user_metadata?.display_name || 'Your profile'

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="flex flex-wrap items-center gap-4 card md:p-8">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-raised text-primary-text">
          <UserIcon size={32} weight="bold" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl font-bold text-text-primary md:text-3xl">{displayName}</h1>
          <p className="mt-1 break-all text-sm text-text-secondary">{user?.email}</p>
        </div>
        <Link to="/settings" className="btn btn-secondary w-full sm:w-auto">
          <GearIcon size={20} /> Settings
        </Link>
      </section>

      <section className="card md:p-6">
        <div className="flex items-center gap-3">
          <BookmarkSimpleIcon size={24} weight="fill" className="text-primary-text" />
          <h2 className="font-display text-xl font-bold text-text-primary md:text-2xl">Favorites</h2>
        </div>
        <p className="mt-2 text-sm text-text-secondary">Your saved words and kanji, ready to revisit.</p>
        <SegmentedControl
          options={FILTERS.map(({ value, label }) => ({ value, label }))}
          value={filter}
          onChange={setFilter}
          ariaLabel="Filter favorites"
          className="my-5 w-full md:max-w-xl"
        />

        <FavoritesNotice favorites={favorites} />
        <FavoritesNotice favorites={mutation} />
        {favorites.error && !items.length ? null : favorites.isPending ? (
          <p role="status" className="py-8 text-center text-text-secondary">Loading favorites...</p>
        ) : items.length === 0 ? (
          <div className="state-panel">
            <BookmarkSimpleIcon size={36} className="mx-auto text-text-muted" />
            <p className="font-semibold text-text-primary">No favorites yet</p>
            <p className="text-sm text-text-secondary">Tap the bookmark on a word or kanji to save it here.</p>
            <div className="flex flex-wrap justify-center gap-4 text-sm font-semibold text-primary-text">
              <Link to="/vocabulary">Browse vocabulary</Link>
              <Link to="/kanji">Browse kanji</Link>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((item) => (
              <li key={`${item.item_type}:${item.item_id}`} className="flex items-center gap-3 py-4">
                <Link to={`/${item.item_type}/${item.item_id}`} className="min-w-0 flex-1 rounded-xl p-2 transition-colors hover:bg-hover">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-cjk text-3xl text-text-primary">{item.japanese}</span>
                    <span className="text-xs text-text-muted">{item.item_type === 'kanji' ? 'Kanji' : 'Vocabulary'}</span>
                    {item.jlpt_level && <span className="badge badge-primary badge-sm">N{item.jlpt_level}</span>}
                  </div>
                  {item.reading && <p className="mt-1 text-sm text-text-secondary">{item.reading}</p>}
                  <p className="mt-2 text-sm text-text-primary">{item.meaning || 'No meaning provided.'}</p>
                </Link>
                <FavoriteButton {...mutation.forItem(item.item_type, item.item_id, true)} />
              </li>
            ))}
          </ul>
        )}
        {favorites.hasNextPage && (
          <button
            type="button"
            onClick={() => favorites.fetchNextPage()}
            disabled={favorites.isFetchingNextPage}
            className="btn btn-secondary mt-5 w-full"
          >
            {favorites.isFetchingNextPage ? 'Loading...' : 'Load more favorites'}
          </button>
        )}
      </section>
    </div>
  )
}
