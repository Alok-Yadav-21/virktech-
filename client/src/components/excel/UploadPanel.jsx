import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../api'
import { askPassword } from '../../passwordGate'
import { Pill } from '../ui/primitives'

const COUNTS = [['add', 'New products', 'success'], ['update', 'Updated', 'neutral'], ['unchanged', 'No change', 'neutral'], ['duplicate', 'Duplicates skipped', 'warn'], ['invalid', 'Invalid', 'danger'], ['delete', 'To delete', 'danger']]

// Drop a file, check the preview (nothing is saved yet), fix column mapping if needed, then publish.
export default function UploadPanel({ onDone }) {
  const [batch, setBatch] = useState(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const input = useRef()
  const [map, setMap] = useState(null) // headings -> field, edited by hand
  const [mode, setMode] = useState('new') // new = skip products already in the database

  const send = async (file) => {
    setBusy(true)
    try {
      const form = new FormData(); form.append('file', file); form.append('mode', mode)
      const r = await api.post('/excel/batches', form)
      setBatch(r.data); setMap(r.data.mapping.map)
    } catch { /* toasted by api.js */ } finally { setBusy(false) }
  }
  const drop = (e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files[0]) send(e.dataTransfer.files[0]) }
  const remap = async () => {
    setBusy(true)
    try { const r = await api.put(`/excel/batches/${batch.id}/mapping`, { mapping: map }); setBatch(r.data); toast.success('Preview updated') } catch { /* toasted */ } finally { setBusy(false) }
  }
  const switchMode = async (m) => {
    setMode(m); setBusy(true)
    try { setBatch((await api.put(`/excel/batches/${batch.id}/mapping`, { mode: m })).data) } catch { /* toasted */ } finally { setBusy(false) }
  }
  const apply = async () => {
    const body = {}
    if (batch.summary.delete) {
      toast(`This file deletes ${batch.summary.delete} product(s).`, { icon: '⚠️' })
      body.password = await askPassword()
      if (!body.password) return
    }
    setBusy(true)
    try {
      await api.post(`/excel/batches/${batch.id}/apply`, body)
      toast.success('Published to the website')
      setBatch(null); onDone()
    } catch { /* toasted */ } finally { setBusy(false) }
  }
  const s = batch?.summary
  const heads = batch?.mapping.headers || []
  const fieldOf = (i) => Object.entries(map || {}).find(([, v]) => v === i)?.[0] || ''
  const setField = (i, key) => setMap((m) => {
    const next = Object.fromEntries(Object.entries(m).filter(([, v]) => v !== i))
    if (key) { delete next[key]; next[key] = i }
    return next
  })
  const changed = batch && JSON.stringify(map) !== JSON.stringify(batch.mapping.map)

  if (!batch) {
    return (
      <div
        className={`vt-card p-5 text-center border-2 ${over ? 'border-primary' : ''}`} style={{ borderStyle: 'dashed' }}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}
      >
        <h2 className="h5">Drag an Excel or CSV file here</h2>
        <p className="text-secondary mb-3">.xlsx or .csv. Nothing changes on the website until you check the preview and publish.</p>
        <input ref={input} type="file" hidden accept=".xlsx,.csv" onChange={(e) => e.target.files[0] && send(e.target.files[0])} />
        <button className="btn btn-primary" disabled={busy} onClick={() => input.current.click()}>{busy ? 'Reading file…' : 'Choose a file'}</button>
        <div className="small mt-3"><a href="/api/excel/template">Download the template</a></div>
      </div>
    )
  }
  return (
    <div className="vt-card p-3 p-md-4">
      <div className="d-flex flex-wrap justify-content-between gap-2 mb-3">
        <div><h2 className="h5 mb-0">{batch.fileName}</h2><span className="small text-secondary">Preview: {s.rows.toLocaleString('en-GB')} rows read, nothing saved yet</span></div>
        <button className="btn btn-outline-secondary btn-sm align-self-start" onClick={() => setBatch(null)}>Cancel upload</button>
      </div>
      <div className="row g-2 mb-3">
        {COUNTS.map(([k, label, tone]) => (
          <div key={k} className="col-6 col-md-4 col-lg-2"><div className="border rounded p-2 text-center"><div className="fs-4 fw-semibold">{(s[k] || 0).toLocaleString('en-GB')}</div><Pill tone={tone}>{label}</Pill></div></div>
        ))}
      </div>
      {s.newCategories > 0 && <p className="small">{s.newCategories} new categor{s.newCategories === 1 ? 'y' : 'ies'} will be created: {s.newCategoryNames.join(', ')}{s.newCategories > 20 ? '…' : ''}</p>}
      <div className="mb-3 small">
        <div className="form-check"><input className="form-check-input" type="radio" id="mode-new" checked={mode === 'new'} disabled={busy} onChange={() => switchMode('new')} />
          <label className="form-check-label" htmlFor="mode-new"><strong>Add new products only.</strong> Products already in the database (same barcode or SKU) are skipped and left unchanged.</label></div>
        <div className="form-check"><input className="form-check-input" type="radio" id="mode-update" checked={mode === 'update'} disabled={busy} onChange={() => switchMode('update')} />
          <label className="form-check-label" htmlFor="mode-update"><strong>Add new and update existing.</strong> Products already there get the prices and details from the file.</label></div>
      </div>
      <details className="mb-3" open={!s.add && !s.update && !s.delete}>
        <summary className="fw-semibold">Match columns ({heads.length} found)</summary>
        <div className="row g-2 mt-1">
          {heads.map((h, i) => (
            <div key={i} className="col-12 col-md-6 col-lg-4 d-flex gap-2 align-items-center">
              <span className="text-truncate flex-fill small" title={h}>{h || `Column ${i + 1}`}</span>
              <select className="form-select form-select-sm w-auto" aria-label={`Field for ${h}`} value={fieldOf(i)} onChange={(e) => setField(i, e.target.value)}>
                <option value="">Ignore</option>
                {batch.fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
              </select>
            </div>
          ))}
        </div>
        {changed && <button className="btn btn-sm btn-outline-primary mt-2" disabled={busy} onClick={remap}>Update preview</button>}
      </details>
      {['add', 'update', 'delete'].filter((k) => s.samples[k].length).map((k) => (
        <div key={k} className="mb-2 small"><strong className="text-capitalize">{k === 'add' ? 'New' : k === 'update' ? 'Updated' : 'Deleted'} (first {s.samples[k].length}):</strong>{' '}
          {s.samples[k].map((x) => `${x.name || '(no name)'} [${x.barcode || x.sku}]`).join(', ')}</div>
      ))}
      <div className="d-flex flex-wrap gap-2 mt-3">
        <button className="btn btn-primary" disabled={busy || changed || !(s.add + s.update + s.delete)} onClick={apply}>
          {busy ? 'Working…' : `Publish ${(s.add + s.update + s.delete).toLocaleString('en-GB')} change${s.add + s.update + s.delete === 1 ? '' : 's'}`}
        </button>
        {batch.errorCount > 0 && <a className="btn btn-outline-danger" href={`/api/excel/batches/${batch.id}/errors`}>Download error report ({batch.errorCount})</a>}
      </div>
      {s.invalid + s.duplicate > 0 && <p className="small text-secondary mt-2 mb-0">Rows with problems are skipped; everything else is published.</p>}
    </div>
  )
}
