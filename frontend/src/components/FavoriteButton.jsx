import { BookmarkSimpleIcon } from '@phosphor-icons/react'

export default function FavoriteButton({ saved = false, disabled = false, onToggle }) {
  const label = saved ? 'Remove from favorites' : 'Add to favorites'
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={saved}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      onKeyDown={(event) => event.stopPropagation()}
      className={`icon-btn bg-surface shadow-sm hover:bg-hover ${saved ? 'text-primary-text' : ''}`}
    >
      <BookmarkSimpleIcon size={20} weight={saved ? 'fill' : 'regular'} aria-hidden="true" />
    </button>
  )
}
