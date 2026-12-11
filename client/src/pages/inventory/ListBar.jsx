import { useState } from 'react'
import api from '../../api'
import Icon from '../../components/ui/Icon'
import { plural } from '../../format'

// One row of "your list": name and how many. Big buttons so it is easy to tap.
function Row({ line, patch, remove }) {
  const set = (qty) => patch(line.id, { qty: Math.max(1, Math.min(100000, qty)) })
  return (
    <div className="py-3 border-bottom">
      <div className="d-flex align-items-center gap-2">
        <strong className="me-auto lh-sm">{line.name}{line.detail && <span className="d-block small text-secondary fw-normal">{line.detail}</span>}</strong>
        <button type="button" className="btn btn-outline-secondary btn-lg px-3" aria-label="One fewer" onClick={() => set(line.qty - 1)}><Icon name="minus" size={20} /></button>
        <input className="form-control form-control-lg text-center px-1" style={{ width: '4.5rem' }} type="number" inputMode="numeric" min="1" aria-label={`How many ${line.name}`}
          value={line.qty} onChange={(e) => set(parseInt(e.target.value, 10) || 1)} />
        <button type="button" className="btn btn-outline-secondary btn-lg px-3" aria-label="One more" onClick={() => set(line.qty + 1)}><Icon name="plus" size={20} /></button>
        <button type="button" className="btn btn-outline-danger btn-lg px-3" aria-label={`Remove ${line.name}`} onClick={() => remove(line.id)}><Icon name="trash" size={20} /></button>
      </div>
    </div>
  )
}

// The list being built plus the one big button that adds the pieces to this branch's stock.
export default function ListBar({ kind, lines, patch, remove, onSaved }) {
  const [busy, setBusy] = useState(false)
  if (!lines.length) return null
  const units = lines.reduce((n, l) => n + l.qty, 0)

  const save = async () => {
    setBusy(true)
    try {
      await api.post('/branch/stock/add', { kind, items: lines.map((l) => ({ productId: l.id, qty: l.qty })) })
      onSaved(`${plural(units, 'piece')} added to your stock`)
    } catch { /* api.js already toasted why; the list stays so nothing is lost */ } finally { setBusy(false) }
  }

  return (
    <div className="vt-card p-3 mt-4 border border-success border-2">
      <h2 className="h5 mb-0">Your list</h2>
      {lines.map((l) => <Row key={l.id} line={l} patch={patch} remove={remove} />)}
      <p className="mt-3 mb-2 fs-5">{plural(units, 'piece')}</p>
      <div className="d-grid"><button type="button" className="btn btn-success btn-lg py-3 fs-5" disabled={busy} onClick={save}>Add to stock</button></div>
    </div>
  )
}
