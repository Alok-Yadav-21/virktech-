import { useState } from 'react'
import useFetch from '../../hooks/useFetch'
import UploadPanel from '../../components/excel/UploadPanel'
import FilesTable from '../../components/excel/FilesTable'
import ProductsTable from '../../components/excel/ProductsTable'
import ManualAdd from '../../components/excel/ManualAdd'
import BulkGenerator from '../../components/excel/BulkGenerator'
import { ErrorState, Skeleton, Pill } from '../../components/ui/primitives'
import { when } from '../../format'

const TABS = [['upload', 'Upload'], ['manual', 'Add by hand'], ['files', 'Files & history'], ['products', 'Products'], ['bulk', 'Bulk entry']]

// Excel & Product Management: Excel is the bulk way to change the product database; the website reads the same database.
export default function ExcelProducts() {
  const [tab, setTab] = useState('upload')
  const [version, setVersion] = useState(0) // bumps after a publish or rollback so every list reloads
  const [categoryId, setCategoryId] = useState('')
  const { data: o, error, reload } = useFetch(`/excel/overview?v=${version}`)
  const changed = () => { setVersion((v) => v + 1); reload() }
  if (error) return <ErrorState onRetry={reload} />
  const n = (x) => (x ?? 0).toLocaleString('en-GB')
  const tiles = o && [['Products', o.products], ['Categories', o.categories], ['Subcategories', o.subcategories], ['Unique barcodes', o.barcodes], ['Excel files', o.files], ['Pending', o.pending]]
  const last = o?.lastSync

  return (
    <div className="d-grid gap-3">
      <div className="d-flex flex-wrap justify-content-between gap-2 align-items-center">
        <h1 className="h3 mb-0">Excel &amp; Products</h1>
        <div className="d-flex gap-2 flex-wrap">
          <a className="btn btn-outline-secondary btn-sm" href="/api/excel/template">Download template</a>
          <a className="btn btn-outline-secondary btn-sm" href="/api/excel/export">Download current products</a>
        </div>
      </div>
      <div className="row g-2">
        {!tiles ? <Skeleton h="4.5rem" /> : tiles.map(([label, v]) => (
          <div key={label} className="col-6 col-md-4 col-xl-2"><div className="vt-card p-3 h-100"><div className="fs-4 fw-semibold">{n(v)}</div><div className="small text-secondary">{label}</div></div></div>
        ))}
      </div>
      {o && (
        <div className="small text-secondary">
          Last sync: {last ? <><Pill tone={last.status === 'applied' ? 'success' : 'neutral'}>{last.status === 'applied' ? 'Published' : 'Rolled back'}</Pill> {last.fileName} by {last.appliedBy || last.uploadedBy}, {when(last.updatedAt)}</> : 'no file has been published yet'}
          {o.recent.length > 0 && <> · Recently added: {o.recent.map((p) => p.name).join(', ')}</>}
        </div>
      )}
      <div className="d-flex gap-2 flex-wrap" role="tablist">
        {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={`btn btn-sm ${tab === k ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      {tab === 'upload' && <UploadPanel onDone={() => { changed(); setTab('files') }} />}
      {tab === 'files' && <FilesTable version={version} onChange={changed} />}
      {tab === 'manual' && <ManualAdd onDone={changed} />}
      {tab === 'bulk' && <BulkGenerator />}
      {tab === 'products' && (
        <>
          {o && (
            <div className="d-flex flex-wrap gap-2">
              {o.byCategory.map((c) => (
                <button key={c.id} className={`btn btn-sm ${String(categoryId) === String(c.id) ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => setCategoryId(String(categoryId) === String(c.id) ? '' : String(c.id))}>{c.name}: {n(c.products)}</button>
              ))}
            </div>
          )}
          <ProductsTable categoryId={categoryId} onCategory={setCategoryId} categories={o?.byCategory || []} version={version} />
        </>
      )}
    </div>
  )
}
