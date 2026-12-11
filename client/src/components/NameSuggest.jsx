import { useEffect, useState } from 'react'
import api from '../api'
import useDebounce from '../hooks/useDebounce'
import { gbp } from '../format'

// A text box that lists matching products as you type. Picking one hands the whole product back, so the form can copy it.
// ponytail: matches names that already exist in the shop; it is a copy-and-edit shortcut, not an outside product database.
export default function NameSuggest({ id, value, required, url, onType, onPick }) {
  const [rows, setRows] = useState([])
  const [open, setOpen] = useState(false)
  const q = useDebounce(String(value || '').trim())

  useEffect(() => {
    if (!open || q.length < 2) { setRows([]); return undefined }
    let live = true
    api.get(`${url}?all=1&limit=8&q=${encodeURIComponent(q)}`, { quiet: true }).then((r) => { if (live) setRows(r.data) }).catch(() => { if (live) setRows([]) })
    return () => { live = false }
  }, [q, open, url])

  return (
    <div className="position-relative">
      <input id={id} required={required} type="text" autoComplete="off" className="form-control" value={value ?? ''}
        onChange={(e) => { onType(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} />
      {open && rows.length > 0 && (
        <div className="list-group position-absolute w-100 shadow" style={{ zIndex: 5, maxHeight: '16rem', overflowY: 'auto' }}>
          {rows.map((r) => (
            // mousedown, not click: the box loses focus first and would close the list before a click lands
            <button type="button" key={r.id} className="list-group-item list-group-item-action" onMouseDown={(e) => { e.preventDefault(); onPick(r); setOpen(false) }}>
              <span className="d-block">{r.name}</span>
              <span className="small text-secondary">{[r.brand, r.flavour, r.price ? gbp(r.price) : null].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
