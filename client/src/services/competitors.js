import { api } from '../lib/api'
import { filterParams } from '../lib/filters'

// Competitors live under /research on the backend (server/src/routes/research.js)
export const competitorsService = {
  list: (params = {}) => {
    const q = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== 'all') q.set(k, v)
    })
    const s = q.toString()
    return api.get(`/research/competitors${s ? `?${s}` : ''}`)
  },
  get: (id) => api.get(`/research/competitors/${id}`),
  create: (payload) => api.post('/research/competitors', payload),
  update: (id, payload) => api.put(`/research/competitors/${id}`, payload),
  delete: (id) => api.delete(`/research/competitors/${id}`),
  compare: (filters) => api.get(`/research/competitors/compare?${filterParams(filters)}`),
}
