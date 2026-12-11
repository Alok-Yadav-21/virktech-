import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import api from '../../api'
import useFetch from '../../hooks/useFetch'
import Icon from '../../components/ui/Icon'
import FormModal from '../../components/FormModal'
import { iconFor } from '../inventory/KindTiles'
import { products as productCfg } from './catalogueConfig'
import { gbp } from '../../format'

// Categories as picture tiles, any depth: click a tile to open it and see (and add) the categories inside it.
// /admin/categories = the main ones; /admin/categories/:id = what is inside that category.
export default function Categories() {
  const { id } = useParams()
  const here = id ? Number(id) : null
  const navigate = useNavigate()
  const { data, loading, error, reload } = useFetch('/categories?all=1')
  const [editing, setEditing] = useState(null) // null = closed, {} = new, row = edit
  const [product, setProduct] = useState(null) // the product form: {} = new in this category, row = edit
  const inHere = useFetch(here ? `/products?all=1&limit=100&categoryId=${here}` : null)

  const all = data || []
  const byId = (i) => all.find((c) => c.id === i)
  const current = here ? byId(here) : null
  const tiles = all.filter((c) => (c.parentId ?? null) === here)
  const trail = [] // main category first, current last
  for (let c = current; c; c = c.parentId ? byId(c.parentId) : null) trail.unshift(c)

  // Where a category may be moved to: not itself and not anything inside it (that would loop).
  const inside = (c, root) => { for (let p = c; p; p = p.parentId ? byId(p.parentId) : null) if (p.id === root) return true; return false }
  const parentOptions = all.filter((c) => !editing?.id || !inside(c, editing.id)).map((c) => ({ value: c.id, label: c.label }))

  const save = async (v) => {
    const body = { name: v.name, parentId: v.parentId === '' || v.parentId == null ? null : v.parentId }
    if (editing.id) await api.put(`/categories/${editing.id}`, body)
    else await api.post('/categories', body)
    toast.success('Category saved')
    setEditing(null)
    reload()
  }
  const saveProduct = async (v) => {
    if (product.id) await api.put(`/products/${product.id}`, v)
    else await api.post('/products', v)
    toast.success('Product saved')
    setProduct(null)
    inHere.reload()
    reload()
  }
  const remove = async (c) => {
    if (!window.confirm(`Delete "${c.name}"?`)) return
    try { await api.delete(`/categories/${c.id}`); toast.success('Category removed'); reload() } catch { /* api.js already toasted why */ }
  }

  return (
    <>
      <nav aria-label="breadcrumb" className="mb-2">
        <ol className="breadcrumb mb-0">
          <li className="breadcrumb-item">{here ? <Link to="/admin/categories">All categories</Link> : 'All categories'}</li>
          {trail.map((c) => (
            <li key={c.id} className={`breadcrumb-item${c.id === here ? ' active' : ''}`}>
              {c.id === here ? c.name : <Link to={`/admin/categories/${c.id}`}>{c.name}</Link>}
            </li>
          ))}
        </ol>
      </nav>
      <div className="d-flex justify-content-between align-items-center mb-3 gap-2 flex-wrap">
        <h3 className="mb-0">{current ? current.name : 'Categories'}</h3>
        <div className="d-flex gap-2">
          {current && <button className="btn btn-outline-secondary" onClick={() => setEditing(current)}>Edit this category</button>}
          {current && <button className="btn btn-outline-primary" onClick={() => setProduct({})}><Icon name="plus" size={16} /> Add product here</button>}
          <button className="btn btn-primary" onClick={() => setEditing({ parentId: here ?? '' })}>
            <Icon name="plus" size={16} /> {current ? 'Add sub-category' : 'Add category'}
          </button>
        </div>
      </div>
      {loading && !data && <div className="spinner-border" />}
      {error && <div className="alert alert-danger">Could not load categories.</div>}
      {data && !tiles.length && !(inHere.data || []).length && <p className="text-secondary">{current ? `Nothing inside ${current.name} yet. Use Add sub-category or Add product here.` : 'No categories yet.'}</p>}
      <div className="row g-3">
        {tiles.map((c) => (
          <div key={c.id} className="col-12 col-md-6 col-xl-4">
            <div className="vt-card border h-100 p-3 d-flex flex-column" style={{ cursor: 'pointer' }} role="button" tabIndex={0}
              onClick={() => navigate(`/admin/categories/${c.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/admin/categories/${c.id}`)}>
              <div className="d-flex align-items-center gap-3">
                <span className="flex-shrink-0"><Icon name={iconFor(c.name)} size={40} /></span>
                <div className="flex-grow-1">
                  <strong className="d-block fs-5 lh-sm">{c.name}</strong>
                  <span className="text-secondary small">{c.productCount} product{c.productCount === 1 ? '' : 's'} · {c.subCount} sub-categor{c.subCount === 1 ? 'y' : 'ies'}</span>
                </div>
              </div>
              <div className="d-flex gap-1 mt-3">
                <button type="button" className="btn btn-sm btn-outline-primary" onClick={(e) => { e.stopPropagation(); setEditing(c) }}>Edit</button>
                <button type="button" className="btn btn-sm btn-outline-danger" onClick={(e) => { e.stopPropagation(); remove(c) }}>Delete</button>
                <span className="ms-auto text-secondary small align-self-center">Open <Icon name="right" size={14} /></span>
              </div>
            </div>
          </div>
        ))}
      </div>
      {current && !!(inHere.data || []).length && (
        <>
          <h5 className="mt-4">Products in {current.name}</h5>
          <div className="table-responsive">
            <table className="table align-middle">
              <thead><tr><th>Name</th><th>Price</th><th>Stock (all branches)</th><th /></tr></thead>
              <tbody>
                {inHere.data.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}<span className="d-block small text-secondary">{p.brand}</span></td>
                    <td>{gbp(p.price)}</td>
                    <td>{p.stockTotal}</td>
                    <td className="text-end"><button type="button" className="btn btn-sm btn-outline-primary" onClick={() => setProduct(p)}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {product && (
        <FormModal
          key={product.id ?? 'new-product'}
          title={product.id ? 'Edit product' : `Add product to ${current?.name}`}
          fields={productCfg.fields.map((f) => (f.optionsFrom ? { ...f, options: all.map((c) => ({ value: c.id, label: c.label })) } : f))}
          initial={product.id ? product : { ...productCfg.defaults, categoryId: here }}
          onSubmit={saveProduct}
          onHide={() => setProduct(null)}
        />
      )}
      {editing && (
        <FormModal
          key={editing.id ?? `new-${editing.parentId ?? ''}`}
          title={editing.id ? 'Edit category' : editing.parentId ? 'Add sub-category' : 'Add category'}
          fields={[
            { name: 'name', label: 'Name', required: true },
            { name: 'parentId', label: 'Sits under (leave empty for a main category)', type: 'select', options: parentOptions },
          ]}
          initial={editing.id ? { ...editing, parentId: editing.parentId ?? '' } : { name: '', parentId: editing.parentId ?? '' }}
          onSubmit={save}
          onHide={() => setEditing(null)}
        />
      )}
    </>
  )
}
