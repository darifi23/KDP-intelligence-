import { api } from '../lib/api'
import { filterParams } from '../lib/filters'
import { downloadBlob as saveBlob } from '../lib/utils'

export const salesService = {
  list: (filters, extra = {}) => {
    const q = new URLSearchParams(filterParams(filters))
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== 'all') q.set(k, v)
    })
    return api.get(`/sales?${q.toString()}`)
  },
  summary: (filters) => api.get(`/sales/summary?${filterParams(filters)}`),
  byBook: (filters) => api.get(`/sales/by-book?${filterParams(filters)}`),
  exportCsv: async (filters) => {
    const blob = await api.download(`/sales/export?format=csv&${filterParams(filters)}`)
    saveBlob(blob, `kdp-sales-${filters.startDate}-to-${filters.endDate}.csv`)
  },
  exportExcel: async (filters) => {
    const blob = await api.download(`/sales/export?format=xlsx&${filterParams(filters)}`)
    saveBlob(blob, `kdp-sales-${filters.startDate}-to-${filters.endDate}.xlsx`)
  },
}
