import { useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../api'
import useFetch from '../../hooks/useFetch'
import CategoryPicker from '../CategoryPicker'

const BLANK = { name: '', barcode: '', sku: '', categoryId: '', brand: '', price: '', costPrice: '', wasPrice: '', condition: 'New', description: '', image: '', stock: '', branch: '' }

// Add one product without a file. The server runs the same checks as an upload: a barcode or SKU already in use is refused.
export default function ManualAdd({ onDone }) {
  const [v, setV] = useState(BLANK)
  const [busy, setBusy] = useState(false)
  const { data: cats } = useFetch('/categories?all=1')
  const { data: branches } = useFetch('/branches?all=1')
  const options = (cats || []).map((c) => ({ value: c.id, label: c.label }))
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const { categoryId, ...rest } = v
      await api.post('/excel/products', { ...rest, category: options.find((o) => o.value === categoryId)?.label || '' })
      toast.success(`${v.name} added`)
      setV(BLANK); onDone()
    } catch { /* toasted by api.js */ } finally { setBusy(false) }
  }
  const field = (k, label, props = {}, col = 'col-12 col-md-6 col-lg-4') => (
    <div className={col}><label className="form-label small mb-1" htmlFor={`ma-${k}`}>{label}</label>
      <input id={`ma-${k}`} className="form-control" value={v[k]} onChange={set(k)} {...props} /></div>
  )
  return (
    <form onSubmit={submit} className="vt-card p-3 p-md-4">
      <h2 className="h5">Add a product by hand</h2>
      <p className="text-secondary small">No file needed. A barcode or SKU that is already in the database is refused, so nothing is added twice.</p>
      <div className="row g-3">
        {field('name', 'Product name', { required: true, maxLength: 200 })}
        {field('barcode', 'Barcode', { maxLength: 64 })}
        {field('sku', 'SKU / Product ID', { maxLength: 64 })}
        <div className="col-12 col-md-6 col-lg-4"><label className="form-label small mb-1" htmlFor="ma-cat">Category</label>
          <CategoryPicker id="ma-cat" required options={options} value={v.categoryId} onChange={(id) => setV({ ...v, categoryId: id })} /></div>
        {field('brand', 'Brand')}
        <div className="col-12 col-md-6 col-lg-4"><label className="form-label small mb-1" htmlFor="ma-condition">Condition</label>
          <select id="ma-condition" className="form-select" value={v.condition} onChange={set('condition')}>{['New', 'Used', 'Refurbished'].map((c) => <option key={c}>{c}</option>)}</select></div>
        {field('price', 'Selling price (£)', { type: 'number', min: 0, step: '0.01', required: true })}
        {field('costPrice', 'Bought-for price (£)', { type: 'number', min: 0, step: '0.01', required: true })}
        {field('wasPrice', 'Was price (£, optional)', { type: 'number', min: 0, step: '0.01' })}
        {field('stock', 'Stock quantity (optional)', { type: 'number', min: 0, step: 1 })}
        <div className="col-12 col-md-6 col-lg-4"><label className="form-label small mb-1" htmlFor="ma-branch">Branch for the stock</label>
          <select id="ma-branch" className="form-select" value={v.branch} required={v.stock !== ''} onChange={set('branch')}>
            <option value="">None</option>{(branches || []).map((b) => <option key={b.id} value={b.name}>{b.area}</option>)}
          </select></div>
        {field('image', 'Image URL (optional)', { type: 'url' }, 'col-12 col-md-6')}
        {field('description', 'Description (optional)', { maxLength: 5000 }, 'col-12 col-md-6')}
      </div>
      <button className="btn btn-primary mt-3" disabled={busy || !v.categoryId}>{busy ? 'Adding…' : 'Add product'}</button>
    </form>
  )
}
