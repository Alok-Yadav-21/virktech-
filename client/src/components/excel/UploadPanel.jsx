import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../api'
import { askPassword } from '../../passwordGate'

const n = (x) => (x ?? 0).toLocaleString('en-GB')

// A plain-words next step for each kind of problem.
function adviceFor(message) {
  if (/already in the database|already used|already exists/i.test(message)) return { ok: true, text: 'These products are already in the shop, so they were skipped on purpose.' }
  if (/^Missing:|is missing/i.test(message)) return { ok: false, text: 'Fill in the missing columns for these rows in your file, then upload it again. Every product needs a barcode or SKU, a category, a selling price and a bought-for price.' }
  if (/must be a number|whole number/i.test(message)) return { ok: false, text: 'Put only numbers (like 9.99) in that column. If the numbers are fine, the wrong column may be matched: open More options and check which column is which.' }
  if (/Branch/i.test(message)) return { ok: false, text: 'Write the branch exactly as it is named in the shop (for example Belvedere), or leave the stock and branch columns empty.' }
  if (/Active or Hidden|Condition/i.test(message)) return { ok: false, text: 'Use the allowed words only (Status: Active or Hidden, Condition: New, Used or Refurbished), or leave the column empty.' }
  return { ok: false, text: 'Correct these rows in your file and upload it again, or open More options to check the column matching.' }
}

// Drop a file, read the plain-English result (nothing is saved yet), then publish.
// Column matching and "update existing" live under More options, so the normal path is: upload, check, publish.
export default function UploadPanel({ onDone }) {
  const [batch, setBatch] = useState(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const input = useRef()
  const [map, setMap] = useState(null)
  const [mode, setMode] = useState('new') // new = skip products already in the database

  const guard = async (fn) => { setBusy(true); try { return await fn() } catch { /* toasted by api.js */ } finally { setBusy(false) } }
  const show = (r) => { setBatch(r.data); setMap(r.data.mapping.map) }
  const send = (file) => guard(async () => {
    const form = new FormData(); form.append('file', file); form.append('mode', mode)
    show(await api.post('/excel/batches', form))
  })
  const change = (body) => guard(async () => show(await api.put(`/excel/batches/${batch.id}/mapping`, body)))
  const drop = (e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files[0]) send(e.dataTransfer.files[0]) }
  const apply = async () => {
    const body = {}
    if (batch.summary.delete) {
      toast(`This file deletes ${batch.summary.delete} product(s).`, { icon: '⚠️' })
      body.password = await askPassword()
      if (!body.password) return
    }
    await guard(async () => {
      await api.post(`/excel/batches/${batch.id}/apply`, body)
      toast.success('Done. The products are on the website now.')
      setBatch(null); onDone()
    })
  }

  if (!batch) {
    return (
      <div className={`vt-card p-4 p-md-5 text-center ${over ? 'border-primary' : ''}`} style={{ borderStyle: 'dashed', borderWidth: 2 }}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <h2 className="h5">Drop your Excel or CSV file here</h2>
        <p className="mb-2">Each row is one product. Your file needs these columns:</p>
        <p className="fw-semibold mb-3">Product Name · Barcode (or SKU) · Category · Selling Price · Cost Price</p>
        <input ref={input} type="file" hidden accept=".xlsx,.csv" onChange={(e) => e.target.files[0] && send(e.target.files[0])} />
        <button className="btn btn-primary btn-lg" disabled={busy} onClick={() => input.current.click()}>{busy ? 'Reading file…' : 'Choose a file'}</button>
        <div className="mt-3"><a href="/api/excel/template">Download the example file</a></div>
        <p className="small text-secondary mt-3 mb-0">You see what will happen first. Nothing changes on the website until you press Publish.</p>
      </div>
    )
  }

  const s = batch.summary
  const go = s.add + s.update + s.delete
  const problems = s.invalid + s.duplicate
  const sheets = batch.mapping.sheets || []
  const heads = batch.mapping.headers || []
  const fieldOf = (i) => Object.entries(map || {}).find(([, v]) => v === i)?.[0] || ''
  const setField = (i, key) => setMap((m) => {
    const next = Object.fromEntries(Object.entries(m).filter(([, v]) => v !== i))
    if (key) next[key] = i
    return next
  })
  const mapChanged = JSON.stringify(map) !== JSON.stringify(batch.mapping.map)

  return (
    <div className="vt-card p-3 p-md-4 d-grid gap-3">
      <div className="d-flex flex-wrap justify-content-between gap-2">
        <div><h2 className="h5 mb-0">{batch.fileName}</h2><span className="small text-secondary">{n(s.rows)} rows read. Nothing is saved yet.</span></div>
        <button className="btn btn-outline-secondary btn-sm align-self-start" onClick={() => setBatch(null)}>Choose another file</button>
      </div>

      {sheets.length > 1 && (
        <div className="d-flex flex-wrap gap-2 align-items-center">
          <label htmlFor="sheet" className="small fw-semibold">This file has {sheets.length} sheets. Reading:</label>
          <select id="sheet" className="form-select form-select-sm w-auto" value={batch.mapping.sheet} disabled={busy} onChange={(e) => change({ sheet: e.target.value })}>
            {sheets.map((x) => <option key={x}>{x}</option>)}
          </select>
        </div>
      )}

      {go > 0 ? (
        <div className="alert alert-success mb-0">
          <strong>Ready.</strong> {s.add > 0 && <>{n(s.add)} new product{s.add === 1 ? '' : 's'} will be added. </>}
          {s.update > 0 && <>{n(s.update)} will be updated. </>}{s.delete > 0 && <>{n(s.delete)} will be deleted. </>}
          {s.duplicate > 0 && <>{n(s.duplicate)} already in the shop or repeated, so skipped. </>}
          {s.invalid > 0 && <>{n(s.invalid)} rows have a problem and are skipped. </>}
          {s.newCategories > 0 && <>{n(s.newCategories)} new categor{s.newCategories === 1 ? 'y' : 'ies'} will be created. </>}
        </div>
      ) : (
        <div className="alert alert-danger mb-0"><strong>Nothing can be added from this file.</strong> {problems > 0 ? `All ${n(problems)} rows were skipped.` : 'It has no product rows.'}</div>
      )}

      {s.reasons?.length > 0 && (
        <div className="d-grid gap-2">
          <div className="fw-semibold">What needs fixing</div>
          {s.reasons.map((r) => {
            const tip = adviceFor(r.message)
            return (
              <div key={r.message} className={`border rounded p-2 ${tip.ok ? '' : 'border-danger-subtle'}`}>
                <div><strong>{n(r.count)} row{r.count === 1 ? '' : 's'}:</strong> {r.message}</div>
                <div className="small text-secondary">Example: row {r.example.row} in your file{r.example.name ? ` (${r.example.name.slice(0, 50)})` : ''}</div>
                <div className="small mt-1"><strong>{tip.ok ? 'Nothing to do:' : 'How to fix:'}</strong> {tip.text}</div>
              </div>
            )
          })}
          {batch.errorCount > 0 && <div className="small text-secondary">Download the list of problems to see every row. That list is only for reading. Do not upload it again.</div>}
        </div>
      )}

      <div className="d-flex flex-wrap gap-2">
        <button className="btn btn-primary btn-lg" disabled={busy || mapChanged || !go} onClick={apply}>{busy ? 'Working…' : go ? `Publish ${n(go)} product${go === 1 ? '' : 's'}` : 'Nothing to publish'}</button>
        {batch.errorCount > 0 && <a className="btn btn-outline-secondary" href={`/api/excel/batches/${batch.id}/errors`}>Download the list of problems</a>}
      </div>

      <details open={mapChanged}>
        <summary className="fw-semibold">More options</summary>
        <div className="mt-2 small">
          <div className="form-check"><input className="form-check-input" type="radio" id="mode-new" checked={mode === 'new'} disabled={busy} onChange={() => { setMode('new'); change({ mode: 'new' }) }} />
            <label className="form-check-label" htmlFor="mode-new"><strong>Only add new products.</strong> If the barcode or SKU is already in the shop, skip that row and change nothing.</label></div>
          <div className="form-check"><input className="form-check-input" type="radio" id="mode-update" checked={mode === 'update'} disabled={busy} onChange={() => { setMode('update'); change({ mode: 'update' }) }} />
            <label className="form-check-label" htmlFor="mode-update"><strong>Add new and update existing.</strong> If the barcode or SKU is already there, change that product to match the file.</label></div>
        </div>
        <div className="fw-semibold small mt-3 mb-1">Which column is which? ({heads.length} columns found)</div>
        <div className="row g-2">
          {heads.map((h, i) => (
            <div key={i} className="col-12 col-md-6 col-lg-4 d-flex gap-2 align-items-center">
              <span className="text-truncate flex-fill small" title={h}>{h || `Column ${i + 1}`}</span>
              <select className="form-select form-select-sm w-auto" aria-label={`Meaning of ${h}`} value={fieldOf(i)} onChange={(e) => setField(i, e.target.value)}>
                <option value="">Not used</option>
                {batch.fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
              </select>
            </div>
          ))}
        </div>
        {mapChanged && <button className="btn btn-sm btn-outline-primary mt-2" disabled={busy} onClick={() => change({ mapping: map })}>Check again</button>}
      </details>
    </div>
  )
}
