import { createContext, useContext, useMemo, useState } from 'react'
import { resolveDateRange } from '../lib/filters'

const FiltersContext = createContext(null)

export function FiltersProvider({ children }) {
  const [preset, setPreset] = useState('last30')
  const [custom, setCustom] = useState({ start: '', end: '' })
  const [marketplace, setMarketplace] = useState('all')
  const [currency, setCurrency] = useState('USD')

  const range = useMemo(() => resolveDateRange(preset, custom), [preset, custom])

  const value = useMemo(
    () => ({
      preset,
      setPreset,
      custom,
      setCustom,
      startDate: range.start,
      endDate: range.end,
      marketplace,
      setMarketplace,
      currency,
      setCurrency,
    }),
    [preset, custom, range, marketplace, currency],
  )

  return <FiltersContext.Provider value={value}>{children}</FiltersContext.Provider>
}

export function useFilters() {
  const ctx = useContext(FiltersContext)
  if (!ctx) throw new Error('useFilters must be used inside FiltersProvider')
  return ctx
}
