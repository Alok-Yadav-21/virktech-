import { useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../api'
import useFetch from '../../hooks/useFetch'
import Icon from '../../components/ui/Icon'
import FormModal from '../../components/FormModal'
import { iconFor } from '../inventory/KindTiles'

// Categories as picture tiles, like the staff stock screens: each top-level category is a card with its sub-categories inside.
export default function Categories() {
  const { data, loading, error, reload } = useFetch('/categories?all=1')
  const [editing, setEditing] = useState(null) // null = closed, {} = new, row = edit

  const tops = (data || []).filter((c) => !c.parentId)
  const kids = (id) => (data || []).filter((c) => c.parentId === id)
  const parentOptions = tops.filter((c) => c.id !== editing?.id).map((c) => ({ value: c.id, label: c.name }))
  // A category that has sub-categories cannot itself be moved under another one.
  const canMove = editing?.id ? kids(editing.id).length === 0 : true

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

  const Actions = ({ c }) => (
    <span className="d-inline-flex gap-1">
      <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => setEditing(c)}>Edit</button>
      <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => remove(c)}>Delete</button>
    </span>
  )

  return (
    <>
      <div className="d-flex justify-content-between align-items-center mb-3">
        <h3 className="mb-0">Categories</h3>
        <div className="d-flex gap-2">
          <button className="btn btn-primary" onClick={() => setEditing({})}><Icon name="plus" size={16} /> Add category</button>
        </div>
      </div>
      {loading && !data && <div className="spinner-border" />}
      {error && <div className="alert alert-danger">Could not load categories.</div>}
      <div className="row g-3">
        {tops.map((c) => (
          <div key={c.id} className="col-12 col-md-6 col-xl-4">
            <div className="vt-card border h-100 p-3 d-flex flex-column">
              <div className="d-flex align-items-center gap-3 mb-2">
                <span className="flex-shrink-0"><Icon name={iconFor(c.name)} size={40} /></span>
                <div className="flex-grow-1">
                  <strong className="d-block fs-5 lh-sm">{c.name}</strong>
                  <span className="text-secondary small">{c.productCount} product{c.productCount === 1 ? '' : 's'} · {kids(c.id).length} sub-categories</span>
                </div>
                <Actions c={c} />
              </div>
              <div className="d-flex flex-column gap-2 mt-2 flex-grow-1">
                {kids(c.id).map((k) => (
                  <div key={k.id} className="d-flex align-items-center gap-2 border rounded px-2 py-1">
                    <Icon name={iconFor(k.name)} size={20} />
                    <span className="flex-grow-1">{k.name} <span className="text-secondary small">({k.productCount})</span></span>
                    <Actions c={k} />
                  </div>
                ))}
              </div>
              <button type="button" className="btn btn-sm btn-outline-secondary mt-3 align-self-start" onClick={() => setEditing({ parentId: c.id })}>
                <Icon name="plus" size={14} /> Add sub-category
              </button>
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
            ...(canMove ? [{ name: 'parentId', label: 'Sits under (leave empty for a main category)', type: 'select', options: parentOptions }] : []),
          ]}
          initial={editing.id ? { ...editing, parentId: editing.parentId ?? '' } : { name: '', parentId: editing.parentId ?? '' }}
          onSubmit={save}
          onHide={() => setEditing(null)}
        />
      )}
    </>
  )
}
