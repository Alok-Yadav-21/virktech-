import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import api from '../../api'
import useFetch from '../../hooks/useFetch'
import Icon from '../../components/ui/Icon'
import FormModal from '../../components/FormModal'
import { iconFor } from '../inventory/KindTiles'
import CrudPage from './CrudPage'
import { treeOf } from '../../categoryTree'
import { products as vapeProducts } from '../vapes/vapeConfig'

// Categories as picture tiles, any depth: click a tile to open it and see (and add) the categories inside it.
// /admin/categories = the main ones; /admin/categories/:id = what is inside that category.
export default function Categories() {
  const { id } = useParams()
  const here = id ? Number(id) : null
  const navigate = useNavigate()
  const { data, loading, error, reload } = useFetch('/categories?all=1')
  const [editing, setEditing] = useState(null) // null = closed, {} = new, row = edit

  const all = data || []
  const tree = treeOf(all) // tile counts include everything inside a category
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
  const remove = async (c) => {
    if (!window.confirm(`Delete "${c.name}"?`)) return
    try { await api.delete(`/categories/${c.id}`); toast.success('Category removed'); reload() } catch { /* api.js already toasted why */ }
  }

  // Vape items live in the vape range, not in product categories: inside Vapes, show them by catalogue group, as customers do.
  if (trail[0]?.name === 'Vapes') {
    return (
      <>
        <Link to="/admin/categories" className="btn btn-sm btn-outline-secondary mb-3"><Icon name="left" size={16} /> All categories</Link>
        <CrudPage {...vapeProducts} title="Vapes" />
      </>
    )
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
          <button className="btn btn-primary" onClick={() => setEditing({ parentId: here ?? '' })}>
            <Icon name="plus" size={16} /> {current ? 'Add sub-category' : 'Add category'}
          </button>
        </div>
      </div>
      {loading && !data && <div className="spinner-border" />}
      {error && <div className="alert alert-danger">Could not load categories.</div>}
      {data && !tiles.length && <p className="text-secondary">{current ? `Nothing inside ${current.name} yet. Use Add sub-category.` : 'No categories yet.'}</p>}
      <div className="row g-3">
        {tiles.map((c) => (
          <div key={c.id} className="col-12 col-md-6 col-xl-4">
            <div className="vt-card border h-100 p-3 d-flex flex-column" style={{ cursor: 'pointer' }} role="button" tabIndex={0}
              onClick={() => navigate(`/admin/categories/${c.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/admin/categories/${c.id}`)}>
              <div className="d-flex align-items-center gap-3">
                <span className="flex-shrink-0"><Icon name={iconFor(c.name)} size={40} /></span>
                <div className="flex-grow-1">
                  <strong className="d-block fs-5 lh-sm">{c.name}</strong>
                  <span className="text-secondary small">{!here && c.name === 'Vapes' ? 'Open to see your vape items' : <>{tree.total(c.id)} product{tree.total(c.id) === 1 ? '' : 's'} · {c.subCount} sub-categor{c.subCount === 1 ? 'y' : 'ies'}</>}</span>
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
      {editing && (
        <FormModal
          key={editing.id ?? `new-${editing.parentId ?? ''}`}
          title={editing.id ? 'Edit category' : editing.parentId ? 'Add sub-category' : 'Add category'}
          fields={[
            { name: 'name', label: 'Name', required: true },
            { name: 'parentId', label: 'Sits under (leave empty for a main category)', type: 'category', options: parentOptions },
          ]}
          initial={editing.id ? { ...editing, parentId: editing.parentId ?? '' } : { name: '', parentId: editing.parentId ?? '' }}
          onSubmit={save}
          onHide={() => setEditing(null)}
        />
      )}
    </>
  )
}
