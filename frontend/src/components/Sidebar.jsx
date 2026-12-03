import React, { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useTheme } from "../contexts/useTheme";
import { HouseIcon, CardsIcon, BookBookmarkIcon, GearIcon, SparkleIcon, UserIcon, SunIcon, MoonIcon, NotebookIcon } from '@phosphor-icons/react'

const links = [
  { to: '/',           label: 'Home',       icon: <HouseIcon size={20} weight="bold" />,       jptext: 'ホーム' },
  { to: '/flashcards', label: 'Flashcards', icon: <CardsIcon size={20} weight="bold" />,        jptext: 'フラッシュカード', soon: true },
  { to: '/vocabulary', label: 'Vocabulary', icon: <BookBookmarkIcon size={20} weight="bold" />, jptext: '単語' },
  { to: '/kana',       label: 'Kana',       icon: 'あ',                                         jptext: '仮名' },
  { to: '/kanji',      label: 'Kanji',      icon: '学',                                         jptext: '漢字' },
  { to: '/diary',      label: 'Diary',      icon: <NotebookIcon size={20} weight="bold" />,     jptext: '日記' },
]

function NavLabelSwap({ jptext, label, hovered }) {
  return (
    <span className="relative block h-5 overflow-hidden leading-5">
      {/* Sizer — holds the width of the longest label so container never shifts */}
      <span className="invisible block whitespace-nowrap" aria-hidden="true">
        {jptext.length >= label.length ? jptext : label}
      </span>

      {/* JP text — slides out upward on hover */}
      <span
        className={`absolute inset-0 flex items-center whitespace-nowrap transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${
          hovered ? '-translate-y-full opacity-0' : 'translate-y-0 opacity-100'
        }`}
      >
        {jptext}
      </span>

      {/* EN label — slides in from below on hover */}
      <span
        className={`absolute inset-0 flex items-center whitespace-nowrap text-primary-text transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${
          hovered ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0'
        }`}
      >
        {label}
      </span>
    </span>
  )
}

export default function Sidebar({ isExpanded = true, toggleSidebar = () => {} }) {
  const { dark, setDark } = useTheme()
  const [hoveredLink, setHoveredLink] = useState(null)

  const itemLayout = isExpanded ? 'justify-center lg:justify-start' : 'justify-center'
  const labelVisibility = isExpanded ? 'hidden lg:block' : 'hidden'
  const itemBase = 'flex items-center gap-3 rounded-lg py-2 px-3 transition-colors duration-150 motion-reduce:transition-none'
  const activeClass = 'shadow-sm bg-surface text-primary-text font-semibold'
  const idleClass = 'bg-transparent text-text-primary hover:bg-hover'

  return (
    <nav
      aria-label="Main navigation"
      className={`hidden md:flex fixed left-3 top-3 bottom-3 w-(--sidebar-w) flex-col gap-6 z-40 bg-secondary rounded-lg shadow-md transition-[width] duration-300 ease-in-out motion-reduce:transition-none p-4 ${
        isExpanded ? 'lg:p-5' : ''
      }`}
    >
      <button
        type="button"
        onClick={toggleSidebar}
        aria-label={isExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
        aria-expanded={isExpanded}
        title={isExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
        className="flex w-full flex-col items-center pt-3 pb-4 cursor-pointer select-none rounded-lg hover:opacity-80 transition-opacity motion-reduce:transition-none"
      >
        <span className="block text-center font-display text-2xl font-bold text-primary-text whitespace-nowrap overflow-hidden">
          {isExpanded ? (
            <>
              <span className="lg:hidden">幸</span>
              <span className="hidden lg:inline">幸 日本語</span>
            </>
          ) : (
            <span>幸</span>
          )}
        </span>
      </button>

      <div className="flex flex-col justify-between flex-1 overflow-y-auto overflow-x-hidden">
        <div className="flex flex-col gap-2">
          {links.map((l) => {
            const isHovered = hoveredLink === l.to

            return (
              <NavLink
                key={l.to}
                to={l.to}
                end
                title={l.label}
                onMouseEnter={() => setHoveredLink(l.to)}
                onMouseLeave={() => setHoveredLink(null)}
                className={({ isActive }) => `${itemBase} ${itemLayout} ${isActive ? activeClass : idleClass}`}
              >
                {/* Icon — nudges right on hover, spring easing */}
                <span
                  aria-hidden="true"
                  className={`flex items-center justify-center w-5 h-5 shrink-0 text-[1.1rem] font-semibold transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none motion-reduce:transform-none ${
                    isHovered ? 'translate-x-0.5 scale-120' : ''
                  }`}
                >
                  {l.icon}
                </span>

                <span className="sr-only">{l.label}{l.soon ? ' (coming soon)' : ''}</span>

                {/* Label swap — only visible when sidebar is expanded */}
                <span aria-hidden="true" className={`flex-1 min-w-0 items-center gap-2 text-sm font-medium ${isExpanded ? 'hidden lg:flex' : 'hidden'}`}>
                  <span className="min-w-0 flex-1">
                    <NavLabelSwap jptext={l.jptext} label={l.label} hovered={isHovered} />
                  </span>
                  {l.soon ? (
                    <span className="shrink-0 rounded-full bg-primary-subtle px-2 py-0.5 text-xs font-medium text-primary-text">Soon</span>
                  ) : null}
                </span>
              </NavLink>
            )
          })}

          {/* AI Chat */}
          <div className="pt-3 border-t border-border">
            <NavLink
              to="/ai"
                            title="AI Chat"
              className={({ isActive }) =>
                `relative ${itemBase} ${itemLayout} ${
                  isActive
                    ? 'shadow-lg bg-primary text-on-primary'
                    : 'bg-primary-subtle text-primary-text hover:bg-primary-hover hover:text-on-primary'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span aria-hidden="true" className="flex items-center justify-center w-5 h-5 shrink-0">
                    <SparkleIcon size={20} weight={isActive ? 'fill' : 'bold'} />
                  </span>
                  <span className="sr-only">AI Chat</span>
                  <span aria-hidden="true" className={`items-center flex-1 min-w-0 text-sm font-semibold ${isExpanded ? 'hidden lg:flex' : 'hidden'}`}>
                    AI Chat
                  </span>
                </>
              )}
            </NavLink>
          </div>
        </div>

        {/* Bottom — theme toggle + settings + profile */}
        <div className="pt-3 border-t border-border flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setDark(!dark)}
            aria-label={dark ? 'Light Mode' : 'Dark Mode'}
            title={dark ? 'Light Mode' : 'Dark Mode'}
            className={`${itemBase} ${itemLayout} ${idleClass} w-full`}
          >
            <span aria-hidden="true" className="flex items-center justify-center w-5 h-5 shrink-0">
              {dark ? <SunIcon size={20} weight="bold" /> : <MoonIcon size={20} weight="bold" />}
            </span>
            <span className={`truncate ${labelVisibility}`}>
              {dark ? 'Light Mode' : 'Dark Mode'}
            </span>
          </button>

          <NavLink
            to="/settings"
                        title="Settings"
            className={({ isActive }) => `${itemBase} ${itemLayout} ${isActive ? activeClass : idleClass}`}
          >
            <span aria-hidden="true" className="flex items-center justify-center w-5 h-5 shrink-0">
              <GearIcon size={20} weight="bold" />
            </span>
            <span className="sr-only">Settings</span>
            <span aria-hidden="true" className={`truncate ${labelVisibility}`}>Settings</span>
          </NavLink>

          <NavLink
            to="/profile"
                        title="Profile"
            className={({ isActive }) => `${itemBase} ${itemLayout} ${isActive ? activeClass : idleClass}`}
          >
            <span aria-hidden="true" className="flex items-center justify-center w-5 h-5 shrink-0">
              <UserIcon size={20} weight="bold" />
            </span>
            <span className="sr-only">Profile</span>
            <span aria-hidden="true" className={`truncate ${labelVisibility}`}>Profile</span>
          </NavLink>
        </div>
      </div>
    </nav>
  )
}
