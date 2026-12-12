import { useEffect, useState } from 'react'
import { Modal } from 'react-bootstrap'
import { onPasswordNeeded } from '../passwordGate'

// The "type your password to delete" box. Mounted once; api.js asks it before any delete is sent.
export default function PasswordConfirm() {
  const [ask, setAsk] = useState(null) // the waiting request's resolve function
  const [password, setPassword] = useState('')
  useEffect(() => onPasswordNeeded((resolve) => { setPassword(''); setAsk(() => resolve) }), [])
  const done = (value) => { ask(value); setAsk(null); setPassword('') }
  if (!ask) return null
  return (
    <Modal show onHide={() => done(null)} centered>
      <form onSubmit={(e) => { e.preventDefault(); done(password) }}>
        <Modal.Header closeButton><Modal.Title>Confirm delete</Modal.Title></Modal.Header>
        <Modal.Body>
          <label htmlFor="confirm-password" className="form-label">Type your admin password to delete</label>
          <input id="confirm-password" type="password" className="form-control" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Modal.Body>
        <Modal.Footer>
          <button type="button" className="btn btn-secondary" onClick={() => done(null)}>Cancel</button>
          <button className="btn btn-danger">Delete</button>
        </Modal.Footer>
      </form>
    </Modal>
  )
}
