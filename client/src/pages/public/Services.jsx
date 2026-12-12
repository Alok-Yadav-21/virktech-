import { useState } from 'react'
import { Link } from 'react-router-dom'
import useFetch from '../../hooks/useFetch'
import Icon from '../../components/ui/Icon'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/primitives'
import { gbp } from '../../format'

// Service icons come from the database as names; map them to the app's own icon set.
const ICONS = { smartphone: 'phone', laptop: 'laptop', tablet: 'tablet', headphones: 'audio', watch: 'watch', wrench: 'wrench' }

export default function Services() {
  const { data, loading, error, reload } = useFetch('/services')
  const [q, setQ] = useState('')
  // Hundreds of model-by-model repairs: show the first screenful (the general ones come first) and let people search the rest.
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const found = (data || []).filter((s) => words.every((w) => `${s.title} ${s.description || ''}`.toLowerCase().includes(w)))
  const shown = found.slice(0, 30)
  return (
    <>
      <h1 className="h3 mb-1">Repairs</h1>
      <p className="text-secondary mb-4">Choose what needs fixing and book it in. You approve the price before any work starts.</p>
      <input type="search" className="form-control form-control-lg mb-3" placeholder="Search your model or repair, e.g. iPhone 14 screen" aria-label="Search repairs" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <ErrorState onRetry={reload}>We could not load the services.</ErrorState>}
      {loading && !data && <div className="d-grid gap-2">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h="5rem" />)}</div>}
      {data && !data.length && <EmptyState icon="wrench" title="No services listed yet" action={<Link to="/app/book" className="btn btn-primary">Book a repair anyway</Link>}>Tell us what is wrong when you book.</EmptyState>}
      <div className="row g-2 g-md-3">
        {shown.map((s) => (
          <div className="col-md-6" key={s.id}>
            <Link to={`/app/book?problem=${encodeURIComponent(s.title)}`} className="vt-card d-flex align-items-center gap-3 p-3 h-100">
              <span className="d-grid flex-none rounded-circle" style={{ placeItems: 'center', width: 52, height: 52, background: 'var(--vt-brand-100)', color: 'var(--vt-brand-700)' }}><Icon name={ICONS[s.icon] || 'wrench'} size={26} /></span>
              <span className="me-auto">
                <strong className="d-block">{s.title}</strong>
                <span className="text-secondary small">{s.description}</span>
                {s.basePrice > 0 && <span className="d-block small fw-semibold mt-1">From {gbp(s.basePrice)}</span>}
              </span>
              <Icon name="right" size={20} className="flex-none text-secondary" />
            </Link>
          </div>
        ))}
      </div>
      {data && !!q && !found.length && <p className="text-secondary mt-3">Nothing matches. <Link to="/app/book">Book a repair and describe it</Link>.</p>}
      {found.length > shown.length && <p className="text-secondary mt-3">Showing {shown.length} of {found.length}. Search to narrow it down.</p>}
    </>
  )
}
