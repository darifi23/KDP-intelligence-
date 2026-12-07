import { api } from '../lib/api'

// Backend: POST /imports/upload?kind=<sales|royalties|kenp|advertising|expenses>
//          GET  /imports/history, GET /imports/:id, DELETE /imports/:id
const KIND_BY_TYPE = { royalty: 'royalties', royalties: 'royalties', sales: 'sales', ads: 'advertising', advertising: 'advertising', kenp: 'kenp', expenses: 'expenses' }

export const importsService = {
  history: () => api.get('/imports/history'),
  upload: (file, type) => {
    const form = new FormData()
    form.append('file', file)
    const kind = KIND_BY_TYPE[type] || 'sales'
    return api.upload(`/imports/upload?kind=${kind}`, form)
  },
  get: (id) => api.get(`/imports/${id}`),
  delete: (id) => api.delete(`/imports/${id}`),
}
