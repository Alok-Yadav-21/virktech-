import { useState } from 'react'
import useFetch from '../../hooks/useFetch'
import useDebounce from '../../hooks/useDebounce'
import { ErrorState, Skeleton } from '../ui/primitives'
import { gbp } from '../../format'

const PAGE = 25

// Searchable product table (name, barcode, SKU, brand), filtered by category and price. Reads only.
export default function ProductsTable({ categoryId, onCategory, categories, version }) {
  const [q, setQ] = useState('')
  const [min, setMin] = useState('')
  const [max, setMax] = useState('')
  const [page, setPage] = useState(0)
  const search = useDebounce(q.trim())
  const url = `/excel/products?limit=${PAGE}&offset=${page * PAGE}&v=${version}${search ? `&q=${encodeURIComponent(search)}` : ''}${categoryId ? `&categoryId=${categoryId}` : ''}${min ? `&min=${min}` : ''}${max ? `&max=${max}` : ''}`
  const { data, total, loading, error, reload } = useFetch(url)
  const pages = Math.max(1, Math.ceil((total || 0) / PAGE))
  return (
    <>
      <div className="row g-2 mb-3">
        <div className="col-12 col-md-5"><input className="form-control" placeholder="Search name, barcode, SKU or brand" aria-label="Search products" value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} /></div>
        <div className="col-12 col-md-3">
          <select className="form-select" aria-label="Category" value={categoryId || ''} onChange={(e) => { onCategory(e.target.value); setPage(0) }}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.products.toLocaleString('en-GB')})</option>)}
          </select>
        </div>
        <div className="col-6 col-md-2"><input className="form-control" type="number" min="0" placeholder="Min £" aria-label="Minimum price" value={min} onChange={(e) => { setMin(e.target.value); setPage(0) }} /></div>
        <div className="col-6 col-md-2"><input className="form-control" type="number" min="0" placeholder="Max £" aria-label="Maximum price" value={max} onChange={(e) => { setMax(e.target.value); setPage(0) }} /></div>
      </div>
      {error ? <ErrorState onRetry={reload} /> : loading && !data ? <Skeleton h="10rem" /> : (
        <div className="vt-card table-responsive">
          <table className="table table-hover align-middle mb-0">
            <thead><tr><th>Name</th><th>Barcode</th><th>SKU</th><th>Category</th><th className="text-end">Price</th><th className="text-end">Cost</th><th className="text-end">Stock</th></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id} className={p.active ? '' : 'text-secondary'}>
                  <td>{p.name}{!p.active && <span className="badge text-bg-secondary ms-2">Hidden</span>}</td>
                  <td className="font-monospace small">{p.barcode}</td><td className="font-monospace small">{p.sku}</td><td>{p.category}</td>
                  <td className="text-end">{gbp(p.price)}</td><td className="text-end">{gbp(p.costPrice)}</td><td className="text-end">{p.stock}</td>
                </tr>
              ))}
              {!data.length && <tr><td colSpan="7" className="text-secondary">No products match.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <div className="d-flex justify-content-between align-items-center mt-2 small">
        <span className="text-secondary">{(total ?? 0).toLocaleString('en-GB')} products</span>
        <span className="d-flex gap-2 align-items-center">
          <button className="btn btn-sm btn-outline-secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          Page {page + 1} of {pages.toLocaleString('en-GB')}
          <button className="btn btn-sm btn-outline-secondary" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </span>
      </div>
    </>
  )
}
