import { useState } from 'react'
import api, { errMsg } from '../../api'
import toast from 'react-hot-toast'
import useFetch from '../../hooks/useFetch'
import CategoryPicker from '../CategoryPicker'

// Type a product name once, say how many, and download a sheet with that many rows to fill barcodes and prices into.
export default function BulkGenerator() {
  const [v, setV] = useState({ name: '', count: 100, categoryId: '', brand: '', price: '', costPrice: '', startBarcode: '' })
  const [each, setEach] = useState(false) // one block of rows for every sub-category
  const { data: cats } = useFetch('/categories?all=1')
  const options = (cats || []).map((c) => ({ value: c.id, label: c.label }))
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const go = async (e) => {
    e.preventDefault()
    try {
      const { categoryId, ...rest } = v
      const body = each ? { ...rest, categoryId } : { ...rest, category: options.find((o) => o.value === categoryId)?.label || '' }
      const r = await api.post('/excel/generate', body, { responseType: 'blob' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(r.data); a.download = 'virktech-bulk-products.xlsx'; a.click(); URL.revokeObjectURL(a.href)
      toast.success(`Sheet with ${v.count} rows downloaded. Fill in the barcodes and prices, then upload it.`)
    } catch (err) { if (err.response?.data instanceof Blob) toast.error(JSON.parse(await err.response.data.text()).message || errMsg(err)) }
  }
  const field = (k, label, props = {}) => (
    <div className="col-12 col-md-6 col-lg-4"><label className="form-label small mb-1" htmlFor={`bg-${k}`}>{label}</label>
      <input id={`bg-${k}`} className="form-control" value={v[k]} onChange={set(k)} {...props} /></div>
  )
  return (
    <form onSubmit={go} className="vt-card p-3 p-md-4">
      <h2 className="h5">Same product, many barcodes</h2>
      <p className="text-secondary small">Enter the name once. You get a sheet with that many rows, all with the same name and category, ready for each barcode and price.</p>
      <div className="row g-3">
        {field('name', 'Product name', { required: true, maxLength: 200 })}
        {field('count', each ? 'Rows for each sub-category' : 'How many items (1 to 5000)', { type: 'number', min: 1, max: 5000, required: true })}
        <div className="col-12 col-md-6 col-lg-4"><label className="form-label small mb-1" htmlFor="bg-cat">Category</label>
          <CategoryPicker id="bg-cat" required options={options} value={v.categoryId} onChange={(id) => setV({ ...v, categoryId: id })} />
          <div className="form-check mt-1"><input className="form-check-input" type="checkbox" id="bg-each" checked={each} onChange={(e) => setEach(e.target.checked)} />
            <label className="form-check-label small" htmlFor="bg-each">Make rows for every sub-category inside it</label></div></div>
        {field('brand', 'Brand (optional)')}
        {field('price', 'Selling price (optional)', { type: 'number', min: 0, step: '0.01' })}
        {field('costPrice', 'Cost price (optional)', { type: 'number', min: 0, step: '0.01' })}
        {!each && field('startBarcode', 'First barcode, to count up from (optional)', { inputMode: 'numeric', pattern: '[0-9]*' })}
      </div>
      <button className="btn btn-primary mt-3">Download sheet</button>
    </form>
  )
}
