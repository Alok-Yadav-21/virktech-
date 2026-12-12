import axios from 'axios'
import toast from 'react-hot-toast'
import { askPassword } from './passwordGate'

const api = axios.create({ baseURL: '/api', withCredentials: true })

// Deleting needs the admin's password again (the server refuses without it). Cancelling sends nothing.
api.interceptors.request.use(async (config) => {
  if (config.method !== 'delete') return config
  const password = await askPassword()
  if (!password) { const e = new axios.CanceledError('Delete cancelled'); e.config = { ...config, quiet: true }; throw e }
  config.headers['x-admin-password'] = encodeURIComponent(password) // headers cannot carry every character
  return config
})

// Server always sends { message }; show it so no failure is silent.
export const errMsg = (e) => e.response?.data?.message || e.message
api.interceptors.response.use((r) => r, (e) => {
  if (!e.config?.quiet) toast.error(errMsg(e))
  return Promise.reject(e)
})

export default api
