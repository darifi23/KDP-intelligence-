import { toISODate } from './utils'

export const DATE_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'last7', label: 'Last 7 Days' },
  { id: 'last30', label: 'Last 30 Days' },
  { id: 'last90', label: 'Last 90 Days' },
  { id: 'thisMonth', label: 'This Month' },
  { id: 'lastMonth', label: 'Last Month' },
  { id: 'thisYear', label: 'This Year' },
  { id: 'custom', label: 'Custom' },
]

export const MARKETPLACES = [
  { id: 'all', label: 'All Marketplaces', currency: 'USD' },
  { id: 'amazon.com', label: 'Amazon.com (US)', currency: 'USD' },
  { id: 'amazon.co.uk', label: 'Amazon.co.uk (UK)', currency: 'GBP' },
  { id: 'amazon.de', label: 'Amazon.de (DE)', currency: 'EUR' },
  { id: 'amazon.fr', label: 'Amazon.fr (FR)', currency: 'EUR' },
  { id: 'amazon.es', label: 'Amazon.es (ES)', currency: 'EUR' },
  { id: 'amazon.it', label: 'Amazon.it (IT)', currency: 'EUR' },
  { id: 'amazon.ca', label: 'Amazon.ca (CA)', currency: 'CAD' },
  { id: 'amazon.com.au', label: 'Amazon.com.au (AU)', currency: 'AUD' },
]

export const CURRENCIES = ['USD', 'GBP', 'EUR', 'CAD', 'AUD']

export function resolveDateRange(preset, custom = {}) {
  const now = new Date()
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999)
  const addDays = (d, n) => {
    const c = new Date(d)
    c.setDate(c.getDate() + n)
    return c
  }

  let start
  let end = endOfDay(now)

  switch (preset) {
    case 'today':
      start = startOfDay(now)
      break
    case 'yesterday':
      start = startOfDay(addDays(now, -1))
      end = endOfDay(addDays(now, -1))
      break
    case 'last7':
      start = startOfDay(addDays(now, -6))
      break
    case 'last30':
      start = startOfDay(addDays(now, -29))
      break
    case 'last90':
      start = startOfDay(addDays(now, -89))
      break
    case 'thisMonth':
      start = new Date(now.getFullYear(), now.getMonth(), 1)
      break
    case 'lastMonth':
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1)
      end = endOfDay(new Date(now.getFullYear(), now.getMonth(), 0))
      break
    case 'thisYear':
      start = new Date(now.getFullYear(), 0, 1)
      break
    case 'custom':
      start = custom.start ? new Date(custom.start) : startOfDay(addDays(now, -29))
      end = custom.end ? endOfDay(new Date(custom.end)) : endOfDay(now)
      break
    default:
      start = startOfDay(addDays(now, -29))
  }

  return { start: toISODate(start), end: toISODate(end) }
}

/** Query params shared by most analytics endpoints. */
export function filterParams({ start, end, marketplace, currency }) {
  const params = new URLSearchParams()
  if (start) params.set('startDate', start)
  if (end) params.set('endDate', end)
  if (marketplace && marketplace !== 'all') params.set('marketplace', marketplace)
  if (currency) params.set('currency', currency)
  return params.toString()
}
