import { api } from '../lib/api'
import { filterParams } from '../lib/filters'

export const advertisingService = {
  campaigns: (filters, extra = {}) => {
    const q = new URLSearchParams(filterParams(filters))
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== 'all') q.set(k, v)
    })
    return api.get(`/advertising/campaigns?${q.toString()}`)
  },
  summary: (filters) => api.get(`/advertising/metrics?${filterParams(filters)}`),
  keywords: (filters, extra = {}) => {
    const q = new URLSearchParams(filterParams(filters))
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== undefined && v !== '') q.set(k, v)
    })
    return api.get(`/advertising/keywords?${q.toString()}`)
  },
  searchTerms: (filters, extra = {}) => {
    const q = new URLSearchParams(filterParams(filters))
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== undefined && v !== '') q.set(k, v)
    })
    return api.get(`/advertising/search-terms?${q.toString()}`)
  },
  performance: (filters) => api.get(`/advertising/metrics?${filterParams(filters)}`),
}
