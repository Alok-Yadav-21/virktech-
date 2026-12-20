import { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../api'
import useFetch from '../../hooks/useFetch'
import CategoryPicker from '../CategoryPicker'
import NameSuggest from '../NameSuggest'
import SubGrid from './SubGrid'
import useDebounce from '../../hooks/useDebounce'

const BLANK = { name: '', categoryId: '', price: '', costPrice: '', brand: '', condition: 'New', wasPrice: '', image: '', description: '', branch: '', stock: '1' }

// Quick add: describe the product once, then give each item's barcode. Every barcode becomes its own product with the same name,
// category and prices. Scan or type a barcode and press Enter, or paste a whole list.
export default function ManualAdd({ onDone }) {
  const [v, setV] = useState(BLANK)
  const [code, setCode] = useState('')
  const [many, setMany] = useState('')
  const [log, setLog] = useState([]) // newest first: { barcode, ok, reason }
  const [busy, setBusy] = useState(false)
  const codeBox = useRef()
  const [q, setQ] = useState('')
  const [codes, setCodes] = useState({}) // sub-category id -> barcodes typed
  const [prices, setPrices] = useState({}) // sub-category id -> its own price, when different
  const { data: cats } = useFetch('/categories?all=1')
  const { data: branches } = useFetch('/branches?all=1')
  const options = (cats || []).map((c) => ({ value: c.id, label: c.label }))
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const search = useDebounce(q.trim())
  const { data: leafData } = useFetch(v.categoryId ? `/excel/leaves?categoryId=${v.categoryId}${search ? `&q=${encodeURIComponent(search)}` : ''}` : null)
  const leaves = leafData?.rows || []
  const grid = v.categoryId && leafData && (leafData.total > 1 || search) // a category with sub-categories: one row each
  const base = options.find((o) => o.value === v.categoryId)?.label || ''
  // Fetch the price already used in that category so nobody types it again.
  useEffect(() => {
    const known = leaves.find((l) => l.price != null)
    if (known) setV((x) => (x.price === '' && x.costPrice === '' ? { ...x, price: known.price, costPrice: known.costPrice ?? '' } : x))
  }, [leafData]) // eslint-disable-line react-hooks/exhaustive-deps
  const ready = v.name.trim() && v.categoryId && v.price !== '' && v.costPrice !== ''

  const template = () => {
    const { categoryId, stock, branch, ...rest } = v
    return { ...rest, category: options.find((o) => o.value === categoryId)?.label || '', ...(branch ? { branch, stock } : {}) }
  }
  const send = async (barcodes) => {
    setBusy(true)
    try {
      const { data } = await api.post('/excel/products/bulk', { template: template(), barcodes })
      setLog((l) => [...data.skipped.map((s) => ({ barcode: s.barcode, ok: false, reason: s.reason })), ...data.added.map((a) => ({ barcode: a.barcode, ok: true })), ...l].slice(0, 200))
      if (data.added.length) { toast.success(`${data.added.length} added`); onDone() }
      if (data.skipped.length) toast.error(`${data.skipped.length} skipped (${data.skipped[0].reason})`)
      return true
    } catch { return false /* toasted by api.js */ } finally { setBusy(false) }
  }
  const addOne = async (e) => {
    e.preventDefault()
    if (!code.trim() || !ready) return
    if (await send([code.trim()])) { setCode(''); codeBox.current?.focus() }
  }
  const addGrid = async () => {
    const rows = leaves.map((l) => ({ categoryId: l.id, barcodes: (codes[l.id] || '').split(/[\s,;]+/).filter(Boolean), price: prices[l.id] ?? '' })).filter((r) => r.barcodes.length)
    setBusy(true)
    try {
      const { categoryId, stock, branch, ...rest } = v
      const { data } = await api.post('/excel/products/grid', { template: { ...rest, ...(branch ? { branch, stock } : {}) }, rows })
      setLog((l) => [...data.skipped.map((s) => ({ barcode: s.barcode, ok: false, reason: s.reason })), ...data.added.map((a) => ({ barcode: a.barcode, ok: true })), ...l].slice(0, 200))
      if (data.added.length) { toast.success(`${data.added.length} added`); onDone() }
      if (data.skipped.length) toast.error(`${data.skipped.length} skipped (${data.skipped[0].reason})`)
      setCodes({}); setPrices({})
    } catch { /* toasted by api.js */ } finally { setBusy(false) }
  }
  const addMany = async () => {
    const list = many.split(/[\s,;]+/).filter(Boolean)
    if (list.length && await send(list)) setMany('')
  }
  const pick = (p) => setV({ ...v, name: p.name, categoryId: p.categoryId, price: p.price ?? '', costPrice: p.costPrice ?? '', brand: p.brand ?? '', condition: p.condition || 'New', wasPrice: p.wasPrice ?? '', image: p.image ?? '', description: p.description ?? '' })
  const num = (k, label) => (
    <div className="col-6 col-md-3"><label className="form-label small mb-1" htmlFor={`qa-${k}`}>{label}</label>
      <input id={`qa-${k}`} className="form-control" type="number" min="0" step="0.01" value={v[k]} onChange={set(k)} /></div>
  )
  const added = log.filter((x) => x.ok).length

  return (
    <div className="vt-card p-3 p-md-4 d-grid gap-3">
      <div>
        <h2 className="h5 mb-1">Quick add</h2>
        <p className="text-secondary small mb-0">Step 1: choose the category and give the product name and price once. Step 2: type only the barcodes. If the category has sub-categories you get one row for each, already filled in. Every barcode becomes its own product. Barcodes already in the shop are skipped.</p>
      </div>

      <div className="row g-3">
        <div className="col-12 col-md-6">
          <label className="form-label small mb-1" htmlFor="qa-name">1. Product name <span className="text-secondary">(pick a suggestion to copy its details)</span></label>
          <NameSuggest id="qa-name" url="/products" value={v.name} onType={(name) => setV({ ...v, name })} onPick={pick} />
        </div>
        <div className="col-12 col-md-6"><label className="form-label small mb-1" htmlFor="qa-cat">Category</label>
          <CategoryPicker id="qa-cat" options={options} value={v.categoryId} onChange={(id) => setV({ ...v, categoryId: id })} /></div>
        {num('price', 'Selling price (£)')}{num('costPrice', 'Bought-for price (£)')}
        <div className="col-6 col-md-3"><label className="form-label small mb-1" htmlFor="qa-branch">Branch (optional)</label>
          <select id="qa-branch" className="form-select" value={v.branch} onChange={set('branch')}>
            <option value="">No stock count</option>{(branches || []).map((b) => <option key={b.id} value={b.area}>{b.area}</option>)}
          </select></div>
        <div className="col-6 col-md-3"><label className="form-label small mb-1" htmlFor="qa-stock">Stock for each item</label>
          <input id="qa-stock" className="form-control" type="number" min="0" disabled={!v.branch} value={v.stock} onChange={set('stock')} /></div>
      </div>

      <details><summary className="small fw-semibold">More details (brand, condition, photo, description)</summary>
        <div className="row g-3 mt-0">
          <div className="col-6 col-md-3"><label className="form-label small mb-1" htmlFor="qa-brand">Brand</label><input id="qa-brand" className="form-control" value={v.brand} onChange={set('brand')} /></div>
          <div className="col-6 col-md-3"><label className="form-label small mb-1" htmlFor="qa-cond">Condition</label>
            <select id="qa-cond" className="form-select" value={v.condition} onChange={set('condition')}>{['New', 'Used', 'Refurbished'].map((c) => <option key={c}>{c}</option>)}</select></div>
          {num('wasPrice', 'Was price (£)')}
          <div className="col-12 col-md-6"><label className="form-label small mb-1" htmlFor="qa-img">Photo web address</label><input id="qa-img" className="form-control" type="url" value={v.image} onChange={set('image')} /></div>
          <div className="col-12 col-md-6"><label className="form-label small mb-1" htmlFor="qa-desc">Description</label><input id="qa-desc" className="form-control" value={v.description} onChange={set('description')} /></div>
        </div>
      </details>

      {grid ? (
        <SubGrid leaves={leaves} total={leafData.total} base={base} q={q} setQ={setQ} codes={codes} setCodes={setCodes} prices={prices} setPrices={setPrices}
          topPrice={v.price} busy={busy} ready={ready} onAdd={addGrid} />
      ) : (
      <form onSubmit={addOne} className="border rounded p-3 bg-body-tertiary">
          <label className="form-label fw-semibold" htmlFor="qa-code">2. Barcode of the next item</label>
          <div className="d-flex gap-2">
            <input id="qa-code" ref={codeBox} className="form-control form-control-lg font-monospace" autoComplete="off" inputMode="numeric" placeholder={ready ? 'Scan or type, then press Enter' : 'Fill in step 1 first'}
              disabled={!ready || busy} value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn btn-primary btn-lg" disabled={!ready || busy || !code.trim()}>Add</button>
          </div>
        </form>
      )}

      {!grid && (
      <details><summary className="small fw-semibold">Have a whole list of barcodes? Paste them here</summary>
        <textarea className="form-control font-monospace mt-2" rows="4" aria-label="Barcodes, one per line" placeholder="One barcode per line (or separated by commas)" value={many} onChange={(e) => setMany(e.target.value)} />
        <button className="btn btn-outline-primary btn-sm mt-2" disabled={!ready || busy || !many.trim()} onClick={addMany}>Add all of these</button>
      </details>
      )}

      {log.length > 0 && (
        <div>
          <div className="d-flex justify-content-between small mb-1"><strong>{added} added this time</strong>
            <button className="btn btn-link btn-sm p-0" onClick={() => { setV(BLANK); setLog([]); setCode(''); setCodes({}); setPrices({}); setQ('') }}>Start a different product</button></div>
          <ul className="list-unstyled small mb-0" style={{ maxHeight: '12rem', overflowY: 'auto' }}>
            {log.map((x, i) => <li key={i} className={x.ok ? 'text-success' : 'text-danger'}>{x.ok ? '✓ Added' : '✗ Skipped'} <span className="font-monospace">{x.barcode}</span>{x.reason ? ` — ${x.reason}` : ''}</li>)}
          </ul>
        </div>
      )}
    </div>
  )
}
