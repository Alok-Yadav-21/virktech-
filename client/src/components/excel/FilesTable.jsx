import toast from 'react-hot-toast'
import api from '../../api'
import useFetch from '../../hooks/useFetch'
import { ErrorState, Skeleton, Pill } from '../ui/primitives'
import { when } from '../../format'

const TONE = { applied: 'success', preview: 'warn', rolled_back: 'neutral' }
const LABEL = { applied: 'Published', preview: 'Waiting', rolled_back: 'Rolled back' }

// Every uploaded file with who, when and what it changed; download, error report, roll back (latest only) or delete.
export default function FilesTable({ version, onChange }) {
  const { data, loading, error, reload } = useFetch(`/excel/batches?v=${version}`)
  const act = async (fn, ok) => { try { await fn(); toast.success(ok); reload(); onChange() } catch { /* toasted */ } }
  if (error) return <ErrorState onRetry={reload} />
  if (loading && !data) return <Skeleton h="8rem" />
  if (!data.length) return <p className="text-secondary">No files uploaded yet.</p>
  const latest = data.find((b) => b.status === 'applied')?.id
  return (
    <div className="vt-card table-responsive">
      <table className="table table-hover align-middle mb-0">
        <thead><tr><th>File</th><th>Uploaded</th><th>By</th><th>Status</th><th /></tr></thead>
        <tbody>
          {data.map((b) => (
            <tr key={b.id}>
              <td>{b.fileName}<span className="d-block small text-secondary">{b.summary.rows != null ? `${b.summary.add} added, ${b.summary.update} updated, ${b.summary.delete} removed, ${b.summary.invalid + b.summary.duplicate} skipped` : ''}</span></td>
              <td className="text-nowrap small">{when(b.createdAt)}<span className="d-block text-secondary">Updated {when(b.updatedAt)}</span></td>
              <td>{b.uploadedBy}</td>
              <td><Pill tone={TONE[b.status]}>{LABEL[b.status]}</Pill></td>
              <td className="text-end text-nowrap"><div className="d-inline-flex gap-1">
                <a className="btn btn-sm btn-outline-secondary" href={`/api/excel/batches/${b.id}/file`}>Download</a>
                {b.summary.invalid + b.summary.duplicate > 0 && <a className="btn btn-sm btn-outline-secondary" href={`/api/excel/batches/${b.id}/errors`}>Errors</a>}
                {b.id === latest && <button className="btn btn-sm btn-outline-warning" onClick={() => window.confirm('Undo this import? Products it added are removed and changes are put back.') && act(() => api.post(`/excel/batches/${b.id}/rollback`), 'Rolled back')}>Roll back</button>}
                <button className="btn btn-sm btn-outline-danger" onClick={() => act(() => api.delete(`/excel/batches/${b.id}`), 'File deleted')}>Delete</button>
              </div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
