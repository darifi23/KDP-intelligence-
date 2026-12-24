import { useEffect, useState } from 'react'
import { CalendarDays, X } from 'lucide-react'
import { DATE_PRESETS } from '../lib/filters'
import { useFilters } from '../contexts/FiltersContext'
import { Button } from './ui/Button'
import { Input } from './ui/Input'

export function DateFilter() {
  const { preset, setPreset, custom, setCustom, startDate, endDate } = useFilters()
  const [open, setOpen] = useState(false)

  const label =
    preset === 'custom' && custom.start && custom.end
      ? `${custom.start} → ${custom.end}`
      : DATE_PRESETS.find((p) => p.id === preset)?.label || 'Last 30 Days'

  // Close the centered calendar with Escape, like a normal dialog.
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <Button variant="outline" size="md" onClick={() => setOpen(true)}>
        <CalendarDays className="h-4 w-4" />
        <span className="hidden sm:inline">{label}</span>
        <span className="text-xs text-slate-400">
          {startDate} – {endDate}
        </span>
      </Button>
      {open && (
        // Centered on screen (both axes) instead of a side dropdown, so the
        // calendar never clips off the edge on phones or tablets.
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
          onClick={() => setOpen(false)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Choose date range"
            className="max-h-[calc(100dvh-2rem)] w-full max-w-sm animate-pop overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-ink-700 dark:bg-ink-850"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                <CalendarDays className="h-4 w-4" />
                Date range
              </p>
              <button
                type="button"
                aria-label="Close calendar"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-ink-800 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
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
                    className="w-full"
                    value={custom.start}
                    onChange={(e) => setCustom((c) => ({ ...c, start: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500">End date</label>
                  <Input
                    type="date"
                    className="w-full"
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
        </div>
      )}
    </>
  )
}
