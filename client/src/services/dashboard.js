import { api } from '../lib/api'
import { filterParams } from '../lib/filters'

// Canonical backend routes (server/src/routes/dashboard.js):
//   /dashboard/overview  (KPIs)  /dashboard/performance (daily series)
//   /dashboard/top-books            /sales/summary (by marketplace/format)
//   /ai/recommendations (insights)
export const dashboardService = {
  summary: (filters) => api.get(`/dashboard/overview?${filterParams(filters)}`),
  revenue: (filters) => api.get(`/dashboard/performance?${filterParams(filters)}`),
  dailySales: (filters) => api.get(`/dashboard/performance?${filterParams(filters)}`),
  royaltyTrends: (filters) => api.get(`/dashboard/performance?${filterParams(filters)}`),
  salesByMarketplace: (filters) => api.get(`/sales/summary?${filterParams(filters)}`),
  salesByFormat: (filters) => api.get(`/sales/summary?${filterParams(filters)}`),
  pnl: (filters) => api.get(`/dashboard/performance?${filterParams(filters)}`),
  topBooks: (filters) => api.get(`/dashboard/top-books?${filterParams(filters)}`),
  insights: (filters) => api.get(`/ai/recommendations?${filterParams(filters)}`),
}
