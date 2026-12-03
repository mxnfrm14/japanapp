import { useEffect, useRef } from 'react'
import { NavLink } from 'react-router-dom'

const tiles = [
  { to: '/vocabulary', label: 'Vocabulary', glyph: '単語' },
  { to: '/kana', label: 'Kana', glyph: 'あ' },
  { to: '/kanji', label: 'Kanji', glyph: '学' },
  { to: '/flashcards', label: 'Flashcards', glyph: '札', soon: true },
]

const FOCUSABLE = 'a[href], button:not([disabled])'

export default function StudySheet({ onClose, returnFocusRef }) {
  const panelRef = useRef(null)

  // Initial focus inside the sheet; restore focus to the trigger on unmount.
  useEffect(() => {
    const trigger = returnFocusRef?.current
    panelRef.current?.querySelector(FOCUSABLE)?.focus()
    return () => trigger?.focus()
  }, [returnFocusRef])

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab' || !panelRef.current) return
      const items = Array.from(panelRef.current.querySelectorAll(FOCUSABLE))
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      } else if (!panelRef.current.contains(document.activeElement)) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 md:hidden">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close study menu"
        onClick={onClose}
        className="absolute inset-0 bg-black/40 transition-opacity duration-300 starting:opacity-0 motion-reduce:transition-none"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="study-sheet-title"
        className="absolute inset-x-0 bottom-0 translate-y-0 rounded-t-3xl border-t border-border bg-surface px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] shadow-xl transition-transform duration-300 ease-out starting:translate-y-full motion-reduce:transition-none"
      >
        <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-border-strong" />
        <h2 id="study-sheet-title" className="mb-4 font-display text-xl font-bold text-text-primary">Study</h2>
        <div className="grid grid-cols-2 gap-3">
          {tiles.map(({ to, label, glyph, soon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onClose}
              className={({ isActive }) => `relative flex min-h-28 flex-col items-center justify-center gap-1 rounded-2xl border p-4 transition-colors duration-150 motion-reduce:transition-none ${
                isActive
                  ? 'border-primary bg-primary-subtle text-primary-text'
                  : 'border-border bg-surface-raised text-text-primary hover:bg-hover'
              }`}
            >
              {soon ? (
                <span className="absolute top-2 right-2 rounded-full bg-primary-subtle px-2 py-0.5 text-xs font-medium text-primary-text">Soon</span>
              ) : null}
              <span aria-hidden="true" className="font-cjk text-4xl leading-none">{glyph}</span>
              <span className="text-sm font-medium">{label}</span>
            </NavLink>
          ))}
        </div>
      </div>
    </div>
  )
}
