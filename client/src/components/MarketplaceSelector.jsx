import { Globe } from 'lucide-react'
import { MARKETPLACES } from '../lib/filters'
import { useFilters } from '../contexts/FiltersContext'
import { Select } from './ui/Select'

export function MarketplaceSelector() {
  const { marketplace, setMarketplace } = useFilters()
  return (
    <label className="flex items-center gap-2">
      <Globe className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
      <Select
        className="w-56"
        value={marketplace}
        onChange={(e) => setMarketplace(e.target.value)}
        aria-label="Marketplace"
      >
        {MARKETPLACES.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </Select>
    </label>
  )
}
