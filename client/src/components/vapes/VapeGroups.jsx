import Icon from '../ui/Icon'
import useFetch from '../../hooks/useFetch'

// Is a product's group at, or inside, the place being looked at?
export const inGroup = (path, at) => !at || (path || 'Other') === at || (path || '').startsWith(`${at} > `)

// The vape catalogue as tiles, one level per tap: E-Liquids > 5mg > Bar Juice. `at` is where we are ('' = the top).
export default function VapeGroups({ at, onAt }) {
  const { data, loading } = useFetch('/vapes/products/groups')
  const parts = at ? at.split(' > ') : []
  const next = new Map() // child name -> products inside, in catalogue order
  for (const g of data || []) {
    if (!inGroup(g.path, at) || g.path === at) continue
    const name = g.path.split(' > ')[parts.length]
    next.set(name, (next.get(name) || 0) + g.count)
  }
  return (
    <div className="mb-3">
      {at && (
        <div className="d-flex align-items-center flex-wrap gap-2 mb-2">
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => onAt(parts.slice(0, -1).join(' > '))}><Icon name="left" size={16} /> Back</button>
          <button type="button" className="btn btn-sm btn-link px-1" onClick={() => onAt('')}>All vapes</button>
          <strong>{parts.join(' › ')}</strong>
        </div>
      )}
      {loading && !data && <div className="spinner-border" />}
      <div className="row g-2 g-md-3">
        {[...next].map(([name, count]) => (
          <div key={name} className="col-6 col-md-4 col-lg-3">
            <button type="button" className="vt-card w-100 h-100 p-3 border text-center" onClick={() => onAt([...parts, name].join(' > '))}>
              <span className="d-block mb-1"><Icon name="drop" size={28} /></span>
              <strong className="d-block lh-sm">{name}</strong>
              <span className="small text-secondary">{count} item{count === 1 ? '' : 's'}</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
