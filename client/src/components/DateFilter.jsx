import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { DATE_PRESETS } from '../lib/filters'
import { useFilters } from '../contexts/FiltersContext'
import { useClickOutside } from '../hooks/useClickOutside'
import { Button } from './ui/Button'
import { Input } from './ui/Input'

export function DateFilter() {
  const { preset, setPreset, custom, setCustom, startDate, endDate } = useFilters()
  const [open, setOpen] = useState(false)
  const dropdownRef = useClickOutside(open, () => setOpen(false))

  const label =
    preset === 'custom' && custom.start && custom.end
      ? `${custom.start} → ${custom.end}`
      : DATE_PRESETS.find((p) => p.id === preset)?.label || 'Last 30 Days'

  return (
    <div className="relative" ref={dropdownRef}>
      <Button variant="outline" size="md" onClick={() => setOpen((v) => !v)}>
        <CalendarDays className="h-4 w-4" />
        <span className="hidden sm:inline">{label}</span>
        <span className="text-xs text-slate-400">
          {startDate} – {endDate}
        </span>
      </Button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] animate-pop rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-ink-700 dark:bg-ink-850">
          <div className="grid grid-cols-2 gap-1.5">
            {DATE_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  setPreset(p.id)
                  if (p.id !== 'custom') setOpen(false)
                }}
                className={`rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                  preset === p.id
                    ? 'bg-brand-500/10 font-medium text-brand-700 dark:text-brand-400'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-ink-800'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-ink-700">
              <div>
                <label className="mb-1 block text-xs text-slate-500">Start date</label>
                <Input
                  type="date"
                  value={custom.start}
                  onChange={(e) => setCustom((c) => ({ ...c, start: e.target.value }))}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-500">End date</label>
                <Input
                  type="date"
                  value={custom.end}
                  onChange={(e) => setCustom((c) => ({ ...c, end: e.target.value }))}
                />
              </div>
              <Button
                className="w-full"
                disabled={!custom.start || !custom.end}
                onClick={() => setOpen(false)}
              >
                Apply custom range
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
