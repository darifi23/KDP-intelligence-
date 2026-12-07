import { api } from '../lib/api'
import { filterParams } from '../lib/filters'

export const trendsService = {
  list: (filters, extra = {}) => {
    const q = new URLSearchParams(filterParams(filters))
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== 'all') q.set(k, v)
    })
    return api.get(`/trends?${q.toString()}`)
  },
  get: (id) => api.get(`/trends/${id}`),
  categories: (filters) => api.get(`/trends/categories?${filterParams(filters)}`),
}
