# 幸 日本語 - Design System Guidelines

This document defines the design system for our Japanese language learning application. These guidelines ensure consistency across all features and provide a cohesive, elegant user experience.

---

## Color System

All tokens are defined in `src/index.css` (`@theme static`); dark mode redefines the same variables under
`.dark`, so token classes switch on their own. Never use raw hex, `gray-*`, `red-*` or `text-white`.

- **Surfaces**: `bg-bg` (app background), `bg-surface` (cards), `bg-surface-raised` (elevated), `bg-hover`
- **Text**: `text-text-primary`, `text-text-secondary`, `text-text-muted`, `text-text-disabled`, `text-text-inverse`
- **Borders**: `border-border`, `border-border-strong`
- **Primary (deep Japanese red, #8f0020)**: `bg-primary` (+ `-hover`, `-pressed`, `-subtle`). Use
  `text-primary-text` for red *text/icons* and `text-on-primary` for text on a primary fill.
- **Status**: `success`, `warning`, `error`, `info`, each with a `-subtle` background
- **Shadows**: `shadow-xs` to `shadow-xl`, `shadow-primary`

Use red for: active navigation, primary actions, important highlights, brand elements (logo, AI Tutor),
mastered/completed states. Use it sparingly. Gradients: `bg-linear-to-r from-primary to-primary-hover`.
Subtle hints: `bg-primary-subtle`.

---

## Typography

### Font Families
Tokens: `font-display` (Plus Jakarta Sans, headings), `font-ui` (Work Sans, body/labels), `font-cjk`
(Noto Sans JP, Japanese text), `font-mono`.

- **CRITICAL**: Japanese characters (hiragana, katakana, kanji) always use `font-cjk` or `font-display`.
- `h1`-`h6` and `p` have no default size/margin/color: always set explicit classes.

### Font Size Scale (Responsive)
- **Mobile**: text-2xl (h1), text-xl (h2), text-base (body)
- **Tablet**: text-3xl (h1), text-2xl (h2), text-lg (body)
- **Desktop**: text-4xl (h1), text-2xl+ (h2), text-lg (body)

**Typography Rules**:
- Mixed text: `font-ui` already falls back to Noto Sans JP
- Japanese text should be larger than Latin text for readability
- Use font-bold (700) for primary Japanese characters
- Romaji (romanized Japanese) should be smaller and secondary in color

---

## Layout & Spacing

### Responsive Breakpoints
- **Mobile**: < 768px (md)
- **Tablet**: 768px - 1024px (md - lg)
- **Desktop**: ≥ 1024px (lg+)

### Navigation Structure

#### Desktop (lg+)
- **Sidebar**: Fixed left, 5rem collapsed to 16rem expanded; width is the CSS variable `--sidebar-w` set in `Layout`
- **Top Bar**: Fixed, contains search, notifications, profile
- **Main Content**: Left margin of sidebar width, top margin for header

#### Mobile (< md)
- **Top Bar**: Logo center, essential controls (notifications, profile)
- **Bottom Navigation**: Fixed, 5 items: Home, Diary, AI Tutor (emphasized), Study, Profile
  - "Study" opens `StudySheet` (Vocabulary, Kana, Kanji, Flashcards)
  - AI Tutor is elevated with a primary gradient and larger icon
- **Main Content**: Full width with bottom padding for nav bar

### Container & Content Spacing
- **Page Container**: `space-y-6 md:space-y-8` (vertical spacing between sections)
- **Card Padding**: `p-4 md:p-6 lg:p-8` (responsive padding)
- **Section Gaps**: `gap-4 md:gap-6` (spacing between items)
- **Component Gaps**: `gap-2 md:gap-3` (tight spacing)

**Layout Rules**:
- Mobile-first responsive design
- Content should breathe - avoid cramped layouts
- Cards and sections need clear separation
- Use `max-w-4xl` or `max-w-7xl` for wide content centering

---

## Border Radius

### Standard Radii
- **Small elements**: `rounded-lg` (8px) - badges, small buttons
- **Medium elements**: `rounded-xl` (12px) - buttons, inputs, cards
- **Large containers**: `rounded-2xl` (16px) - major sections, modals

**Radius Rules**:
- Consistency is key - use the same radius for similar elements
- Larger containers get larger radii
- Never use sharp corners (rounded-none) unless intentional (borders, dividers)

---

## Components

Component styles are in-house classes defined in `index.css` (`@layer components`); daisyUI is not used.

- **Buttons**: `.btn` + `.btn-primary` (main action), `.btn-secondary` (supporting/cancel), `.btn-ghost`;
  sizes `.btn-sm` / `.btn-lg`; round `.btn-circle`. Disabled styling is automatic.
- **Icon button**: `.icon-btn` (44px minimum target)
- **Cards**: `.card`; add `.card-interactive` for hover feedback on clickable cards
- **Chips / badges**: `.chip` / `.chip-active` for filters; `.badge` with `-neutral|primary|success|warning|error|info`
  (sizes `-sm`, `-lg`) for status
- **Inputs**: `.field` on `input`, `select`, `textarea`
- **State panels**: `.state-panel` for loading/empty, `.state-panel-error` for errors (with a "Try again"
  `.btn`); `.spinner` / `.spinner-sm` for loading
- **Page header**: `<PageHeader title jp description actions />`

```jsx
<button className="btn btn-primary">Action</button>
<div className="card card-interactive">{/* Content */}</div>
<input className="field" placeholder="Search anything" />
<Link className={`flex items-center gap-2 rounded-xl px-3 py-2 ${isActive ? 'bg-surface text-primary-text shadow-sm' : 'text-text-primary'}`}>
  <Icon className="size-5" /> Label
</Link>
```

---

## Interaction & Animation

### Transitions
- **Standard**: `transition-colors` or `transition-all` (200-300ms)
- **Hover states**: Always provide visual feedback
- **Shadows**: `hover:shadow-md` or `hover:shadow-lg`
- Focus rings and reduced-motion are handled globally; do not re-implement them
- **Scale**: Subtle scale on click for buttons

### Interactive States
1. **Default**: Base styles applied
2. **Hover**: Lighter/darker background, shadow increase
3. **Active**: Accent red color, filled background, bold text
4. **Disabled**: Reduced opacity, cursor-not-allowed

**Animation Rules**:
- Keep animations subtle and smooth
- Use `animate-pulse` sparingly for important indicators (AI badge)
- Transitions should feel instant but polished
- Never animate layout shifts

---

## Responsive Design Patterns

### Grid Layouts
```jsx
// 1 column mobile, 2 tablet, 4 desktop
<div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-6">

// 1 column mobile, 3 desktop
<div className="grid grid-cols-1 md:grid-cols-3 gap-6">

// 2 columns mobile, expand on desktop
<div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
  <div className="lg:col-span-2">{/* Main content */}</div>
  <div>{/* Sidebar */}</div>
</div>
```

### Text Sizing
```jsx
// Responsive headings
<h1 className="text-2xl md:text-3xl lg:text-4xl">

// Responsive body text
<p className="text-sm md:text-base lg:text-lg">

// Responsive spacing
<div className="p-4 md:p-6 lg:p-8 space-y-4 md:space-y-6 lg:space-y-8">
```

### Visibility Control
```jsx
// Hide on mobile, show on desktop
<div className="hidden lg:block">

// Show on mobile, hide on desktop
<div className="lg:hidden">

// Different layouts per breakpoint
<div className="flex-col lg:flex-row">
```

---

## Japanese Learning-Specific Guidelines

### Character Display
- **Large Display (Detail Pages)**: text-7xl to text-8xl for main character
- **Grid Items**: text-2xl for characters in lists/grids
- **Reading (Furigana)**: text-xs to text-sm, secondary color
- **Romaji**: text-xs, lowest hierarchy

### Japanese Charts (Kana/Kanji)
- **Mobile**: Horizontal rows, left to right, compact (w-20 h-20)
- **Desktop**: Can use traditional vertical columns (right to left) with more space (w-24 h-24)
- **Spacing**: gap-2 mobile, gap-4 tablet, gap-6 desktop
- Allow breathing room for study materials

### Status Indicators
- **Mastered**: Accent red fill with checkmark
- **In Progress**: Outlined in accent red
- **Not Started**: Neutral background

### Audio/Pronunciation Buttons
- Always include volume icon
- Use accent red for icon color
- Place prominently near character displays

---

## Special Components

### AI Chat Emphasis
The AI Chat feature is highlighted throughout the app:
- **Gradient background**: Uses both accent colors
- **Filled Sparkles icon**: With animated pulse indicator
- **Elevated position**: Center in bottom nav on mobile
- **Larger touch target**: More prominent than other nav items

### Bottom Navigation (Mobile)
- **5 items**: Home, Flashcards, AI (center), Alphabet (dropdown), User
- **Center emphasis**: AI Chat is raised and colorful
- **Safe area support**: `env(safe-area-inset-bottom)` offset for notches
- **Backdrop blur**: `backdrop-blur-xl` with semi-transparent background

### Search Bar
- **Desktop**: Always visible in top navigation
- **Mobile/Tablet**: Shown on home screen below welcome section
- Includes keyboard shortcut indicator (⌘K)

---

## Accessibility & Best Practices

### Touch Targets
- **Minimum size**: 44x44px (w-11 h-11) for all interactive elements
- **Mobile buttons**: Larger padding than desktop
- **Bottom nav icons**: size-7 for center (AI), size-5 for others

### Safe Areas
- Bottom navigation offsets itself with `env(safe-area-inset-bottom)`
- Account for notches and home indicators on mobile devices

### Color Contrast
- All text meets WCAG AA standards
- Use `text-primary-text` (not `text-primary`) for red text; tokens are tuned for contrast in both modes
- Accent red used intentionally for visibility

### Loading & Empty States
- Use consistent placeholder patterns
- Provide clear feedback for async actions
- Empty states should guide users to take action

---

## Code Organization

Pages in `src/pages/*.jsx`, shared components in `src/components/*.jsx` (default-exported function
components), contexts in `src/contexts/`, and all global styling in `src/index.css`.

- Extract repeated components into `/components`
- Style with token classes; no inline `style={{}}` for colors
- No `!important` or `!` modifier; no element selectors outside `@layer base`
- Keep responsive breakpoints consistent (md, lg)

---

## Don'ts

❌ **Never**:
- Hardcode colors or use `gray-*`/`red-*`/`text-white` - always use token classes
- Mix font families incorrectly (missing Japanese fonts)
- Forget responsive breakpoints for layout changes
- Use inconsistent border radii
- Skip hover states on interactive elements
- Override accent red with arbitrary colors
- Create layouts without mobile consideration first
- Use absolute positioning without responsive fallbacks
- Ignore dark mode color variants
- Apply animations without user benefit

---

## Summary Checklist

When creating new features, ensure:
- ✅ Colors use CSS variables from globals.css
- ✅ Typography includes Japanese font support
- ✅ Layout is mobile-first responsive (sm, md, lg breakpoints)
- ✅ Border radius follows standard scale (lg, xl, 2xl)
- ✅ Buttons have appropriate hover/active states
- ✅ Interactive elements meet 44px minimum touch target
- ✅ Spacing is consistent with existing patterns
- ✅ Accent red used purposefully for emphasis
- ✅ Dark mode variants considered
- ✅ Component matches existing design system style

---

*Last Updated: Built through iterative design sessions focusing on Japanese language learning, responsive mobile-first design, and elegant user experience.*
