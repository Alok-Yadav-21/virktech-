// One row per sub-category of the chosen category. The category and price are already filled, so only the barcodes are typed.
// Several barcodes in one box (separated by space, comma or new line) make several products.
export default function SubGrid({ leaves, total, base, q, setQ, codes, setCodes, prices, setPrices, topPrice, busy, ready, onAdd }) {
  const short = (label) => (label.startsWith(`${base} › `) ? label.slice(base.length + 3) : label)
  const filled = Object.values(codes).reduce((n, t) => n + t.split(/[\s,;]+/).filter(Boolean).length, 0)
  return (
    <div className="border rounded p-3 bg-body-tertiary d-grid gap-2">
      <div className="d-flex flex-wrap justify-content-between gap-2 align-items-center">
        <label className="fw-semibold" htmlFor="sg-q">2. Type the barcodes ({total.toLocaleString('en-GB')} sub-categories under {base})</label>
        <input id="sg-q" className="form-control form-control-sm w-auto" placeholder="Find a sub-category" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="table-responsive" style={{ maxHeight: '26rem', overflowY: 'auto' }}>
        <table className="table table-sm align-middle mb-0">
          <thead><tr><th>Sub-category</th><th style={{ width: '7rem' }}>Price £</th><th style={{ minWidth: '14rem' }}>Barcode(s)</th></tr></thead>
          <tbody>
            {leaves.map((l) => (
              <tr key={l.id}>
                <td className="small">{short(l.label)}</td>
                <td><input className="form-control form-control-sm" type="number" min="0" step="0.01" aria-label={`Price for ${short(l.label)}`} placeholder={String(l.price ?? topPrice ?? '')}
                  value={prices[l.id] ?? ''} onChange={(e) => setPrices({ ...prices, [l.id]: e.target.value })} /></td>
                <td><input className="form-control form-control-sm font-monospace" autoComplete="off" aria-label={`Barcodes for ${short(l.label)}`} placeholder="Scan or type"
                  value={codes[l.id] ?? ''} onChange={(e) => setCodes({ ...codes, [l.id]: e.target.value })} /></td>
              </tr>
            ))}
            {!leaves.length && <tr><td colSpan="3" className="text-secondary">No sub-category matches.</td></tr>}
          </tbody>
        </table>
      </div>
      {total > leaves.length && <div className="small text-secondary">Showing the first {leaves.length}. Use the search box to find the others.</div>}
      <div><button type="button" className="btn btn-primary btn-lg" disabled={!ready || busy || !filled} onClick={onAdd}>{busy ? 'Adding…' : filled ? `Add ${filled} product${filled === 1 ? '' : 's'}` : 'Type at least one barcode'}</button></div>
    </div>
  )
}
