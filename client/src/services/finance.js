import { api } from '../lib/api'
import { filterParams } from '../lib/filters'

export const financeService = {
  summary: (filters) => api.get(`/finance/overview?${filterParams(filters)}`),
  pnl: (filters) => api.get(`/finance/pnl?${filterParams(filters)}`),
  expenses: (filters) => api.get(`/finance/expenses?${filterParams(filters)}`),
  addExpense: (payload) => api.post('/finance/expenses', payload),
  deleteExpense: (id) => api.delete(`/finance/expenses/${id}`),
}
