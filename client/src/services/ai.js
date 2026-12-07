import { api } from '../lib/api'
import { filterParams } from '../lib/filters'

export const aiService = {
  recommendations: (filters) => api.get(`/ai/recommendations?${filterParams(filters)}`),
  ask: (payload) => api.post('/ai/ask', payload),
  insights: (filters) => api.get(`/ai/insights?${filterParams(filters)}`),
  analyze: (payload) => api.post('/ai/analyze', payload),
}
