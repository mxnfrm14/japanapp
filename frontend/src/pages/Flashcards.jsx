import { Link } from 'react-router-dom'
import PageHeader from '../components/PageHeader'

export default function Flashcards() {
  return (
    <div className="max-w-4xl mx-auto">
      <PageHeader jp="フラッシュカード" title="Flashcards" />

      <div className="state-panel">
        <h2 className="font-display text-xl font-bold text-text-primary">Coming soon</h2>
        <p className="text-text-secondary">
          Flashcard review is not available yet. In the meantime, you can browse and review words in the vocabulary list.
        </p>
        <Link to="/vocabulary" className="btn btn-secondary">
          Review vocabulary
        </Link>
      </div>
    </div>
  )
}
