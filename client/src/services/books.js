import { api } from '../lib/api'
import { filterParams } from '../lib/filters'

export const BOOK_STATUSES = [
  'Research',
  'Idea',
  'Planning',
  'Writing',
  'Editing',
  'Design',
  'Ready',
  'Published',
  'Advertising',
  'Scaling',
  'Archived',
]

export const booksService = {
  list: (params = {}) => {
    const q = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== 'all') q.set(k, v)
    })
    const s = q.toString()
    return api.get(`/books${s ? `?${s}` : ''}`)
  },
  get: (id) => api.get(`/books/${id}`),
  create: (payload) => api.post('/books', payload),
  update: (id, payload) => api.put(`/books/${id}`, payload),
  updateStatus: (id, status) => api.patch(`/books/${id}`, { status }),
  delete: (id) => api.delete(`/books/${id}`),
  performance: (id, filters) => api.get(`/books/${id}/performance?${filterParams(filters)}`),
}
