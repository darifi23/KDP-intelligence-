import { Globe } from 'lucide-react'
import { MARKETPLACES } from '../lib/filters'
import { useFilters } from '../contexts/FiltersContext'

export function MarketplaceSelector() {
  const { marketplace, setMarketplace } = useFilters()
  return (
    <label className="flex items-center gap-2">
      <Globe className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
      <select
        value={marketplace}
        onChange={(e) => setMarketplace(e.target.value)}
        aria-label="Marketplace"
        className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm dark:border-ink-600 dark:bg-ink-800 dark:text-slate-100"
      >
        {MARKETPLACES.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
    </label>
  )
}
