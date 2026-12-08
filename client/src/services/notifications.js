import { api } from '../lib/api'

export const notificationsService = {
  list: (params = {}) => {
    const q = new URLSearchParams()
    if (params.unread) q.set('unread', 'true')
    if (params.limit) q.set('limit', String(params.limit))
    const s = q.toString()
    return api.get(`/notifications${s ? `?${s}` : ''}`)
  },
  markRead: (id) => api.post(`/notifications/${id}/read`),
  markAllRead: () => api.post('/notifications/read-all'),
}
