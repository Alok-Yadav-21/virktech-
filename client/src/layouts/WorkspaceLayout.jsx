import { useNavigate } from 'react-router-dom'
import api from '../api'
import toast from 'react-hot-toast'
import { useAuth } from '../context/AuthContext'
import useIdleLogout from '../hooks/useIdleLogout'
import CustomerShell from './workspace/CustomerShell'
import StaffShell from './workspace/StaffShell'

// One workspace layout; the shell depends on who is signed in (phone-first for customers, sidebar for staff and admin).
// Staff and admin are signed out after 5 minutes without input (customers are not). The till has no idle timer.
export default function WorkspaceLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const customer = user.role === 'customer'
  useIdleLogout(async () => {
    // Is the till open in this browser? Then it shares this sign-in, and logging out fully would shut it under the person using it.
    const tillOpen = await api.get('/till/me', { quiet: true }).then(() => true).catch(() => false)
    try { await logout({ keepLogin: tillOpen }) } catch { return /* api.js already toasted; stay signed in rather than look signed out */ }
    toast('Logged out after 5 minutes of inactivity')
    navigate('/login')
  }, !customer)
  return customer ? <CustomerShell /> : <StaffShell />
}
