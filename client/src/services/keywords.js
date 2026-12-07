import { api } from '../lib/api'
import { filterParams } from '../lib/filters'

// Keywords live under /research on the backend (server/src/routes/research.js)
export const keywordsService = {
  list: (params = {}) => {
    const q = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== 'all') q.set(k, v)
    })
    const s = q.toString()
    return api.get(`/research/keywords${s ? `?${s}` : ''}`)
  },
  research: (params = {}) => api.post('/research/analyze', { keyword: params.q || params.keyword, marketplace: params.marketplace }),
  get: (id) => api.get(`/research/keywords/${id}`),
  create: (payload) => api.post('/research/keywords', payload),
  delete: (id) => api.delete(`/research/keywords/${id}`),
}
