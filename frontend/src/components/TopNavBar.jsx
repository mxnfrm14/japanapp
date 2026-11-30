import SearchField from './SearchField'

// Offset = sidebar width (--sidebar-w, set in Layout) + 12px sidebar inset + 12px gap.
export default function TopNavBar() {
  return (
    <div
      className="fixed top-0 right-0 z-50 hidden bg-transparent transition-[left] duration-300 ease-in-out motion-reduce:transition-none md:left-[calc(var(--sidebar-w)+1.5rem)] md:block"
    >
      {/* Keep the fade on the background so it cannot clip the search results. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 backdrop-blur-sm [mask-image:linear-gradient(to_bottom,black_50%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_bottom,black_80%,transparent_100%)]"
      />
      <div className="relative mx-auto flex max-w-7xl justify-center px-8 py-4 lg:px-12">
        <SearchField className="w-full max-w-[640px]" shortcut />
      </div>
    </div>
  )
}
