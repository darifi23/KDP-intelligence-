import { api } from '../lib/api'

export const automationService = {
  status: () => api.get('/automation/status'),
  integrations: () => api.get('/automation/integrations'),
  connect: (provider) => api.post(`/automation/integrations/${provider}/connect`),
  disconnect: (provider) => api.post(`/automation/integrations/${provider}/disconnect`),
  syncJobs: () => api.get('/automation/sync-jobs'),
  runSync: (_jobId, kind = 'full') => api.post('/automation/sync', { kind }),
  importHistory: () => api.get('/automation/import-history'),
}
