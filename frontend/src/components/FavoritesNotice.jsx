export default function FavoritesNotice({ favorites }) {
  if (!favorites.error) return null
  return (
    <div role="alert" className="state-panel state-panel-error my-4 flex-row flex-wrap justify-start text-left text-sm">
      <span>Could not load or update favorites.</span>
      <button type="button" onClick={favorites.retry} className="btn btn-secondary btn-sm">Try again</button>
    </div>
  )
}
