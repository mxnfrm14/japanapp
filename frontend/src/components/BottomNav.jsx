import { useCallback, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { GraduationCapIcon, HouseIcon, NotebookIcon, SparkleIcon, UserIcon } from '@phosphor-icons/react'
import StudySheet from './StudySheet'

const destinations = [
  { to: '/app', label: 'Home', icon: HouseIcon },
  { to: '/diary', label: 'Diary', icon: NotebookIcon },
  { to: '/ai', label: 'AI Tutor', icon: SparkleIcon },
  { to: '/study', label: 'Study', icon: GraduationCapIcon, isStudy: true },
  { to: '/profile', label: 'Profile', icon: UserIcon },
]

const studyPrefixes = ['/vocabulary', '/kana', '/kanji', '/flashcards']

const baseItem = 'flex min-w-11 items-center justify-center justify-self-center rounded-xl transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary'

export default function BottomNav() {
  const { pathname } = useLocation()
  const [studyOpen, setStudyOpen] = useState(false)
  const [prevPathname, setPrevPathname] = useState(pathname)
  const studyButtonRef = useRef(null)
  const closeStudy = useCallback(() => setStudyOpen(false), [])

  if (pathname !== prevPathname) {
    setPrevPathname(pathname)
    setStudyOpen(false)
  }

  const isStudyActive = studyPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))

  return (
    <>
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-[calc(12px+env(safe-area-inset-bottom,0px))] left-1/2 z-40 grid h-14 w-[calc(100%-24px)] max-w-[448px] -translate-x-1/2 grid-cols-5 items-center gap-1 rounded-2xl border border-border/30 bg-surface/95 px-1 shadow-md backdrop-blur-md md:hidden"
      >
        {destinations.map((destination) => {
          const { to, label, icon: Icon, isStudy } = destination

          if (isStudy) {
            return (
              <button
                key={to}
                ref={studyButtonRef}
                type="button"
                title={label}
                aria-haspopup="dialog"
                aria-expanded={studyOpen}
                onClick={() => setStudyOpen((open) => !open)}
                className={`${baseItem} h-11 w-full max-w-16 ${isStudyActive ? 'bg-primary-subtle text-primary-text' : 'text-text-secondary hover:bg-surface-raised hover:text-text-primary'}`}
              >
                <Icon size={22} weight={isStudyActive ? 'fill' : 'bold'} aria-hidden="true" />
                <span className="sr-only">{label}</span>
              </button>
            )
          }

          const isTutor = to === '/ai'

          return (
            <NavLink
              key={to}
              to={to}
              end={to === '/app'}
              title={label}
              className={({ isActive }) => `${baseItem} ${
                isTutor
                  ? `size-14 -translate-y-3 rounded-2xl bg-linear-to-r from-primary to-primary-hover text-on-primary shadow-primary hover:from-primary-hover hover:to-primary-pressed ${isActive ? 'ring-2 ring-primary ring-offset-2 ring-offset-surface' : ''}`
                  : `h-11 w-full max-w-16 ${isActive ? 'bg-primary-subtle text-primary-text' : 'text-text-secondary hover:bg-surface-raised hover:text-text-primary'}`
              }`}
            >
              {({ isActive }) => (
                <>
                  <Icon size={isTutor ? 28 : 22} weight={isActive ? 'fill' : 'bold'} aria-hidden="true" />
                  <span className="sr-only">{label}</span>
                </>
              )}
            </NavLink>
          )
        })}
      </nav>

      {studyOpen ? <StudySheet onClose={closeStudy} returnFocusRef={studyButtonRef} /> : null}
    </>
  )
}
