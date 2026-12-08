import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { HelpCircle, TrendingUp } from 'lucide-react'
import { trendsService } from '../services/trends'
import { useFilters } from '../contexts/FiltersContext'
import { formatNumber } from '../lib/utils'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'
import { Select } from '../components/ui/Select'
import { cn } from '../lib/utils'

function scoreColor(score) {
  if (score >= 75) return 'text-brand-600 dark:text-brand-400'
  if (score >= 50) return 'text-amber-600 dark:text-amber-400'
  return 'text-red-600 dark:text-red-400'
}

export default function Trends() {
  const filters = useFilters()
  const [category, setCategory] = useState('all')
  const [sort, setSort] = useState('score')

  const trends = useQuery({
    queryKey: ['trends', filters.startDate, filters.endDate, filters.marketplace, category],
    queryFn: () => trendsService.list(filters, { category }),
  })

  let rows = trends.data?.data || trends.data?.trends || []
  if (sort === 'score') rows = [...rows].sort((a, b) => ((b.score ?? b.opportunityScore) || 0) - ((a.score ?? a.opportunityScore) || 0))
  if (sort === 'demand') rows = [...rows].sort((a, b) => (b.demand || 0) - (a.demand || 0))

  return (
    <div>
      <h1 className="page-title">Trends</h1>
      <p className="page-subtitle">
        Rising niches and categories on Amazon, scored for opportunity. Scores combine demand, competition
        and growth — they are a guide, not a guarantee.
      </p>

      <div className="mt-6 flex flex-wrap gap-3">
        <Select className="w-52" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="all">All categories</option>
          <option value="fiction">Fiction</option>
          <option value="non-fiction">Non-fiction</option>
          <option value="children">Children’s</option>
          <option value="low-content">Low content</option>
          <option value="self-help">Self-help</option>
        </Select>
        <Select className="w-52" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by">
          <option value="score">Sort: Opportunity score</option>
          <option value="demand">Sort: Demand</option>
        </Select>
      </div>

      {trends.isLoading ? (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="p-5"><TableSkeleton rows={3} cols={2} /></Card>
          ))}
        </div>
      ) : trends.isError ? (
        <p className="mt-6 text-sm text-red-600">Failed to load trends: {trends.error.message}</p>
      ) : !rows.length ? (
        <Card className="mt-6">
          <EmptyState
            icon={TrendingUp}
            title="No trends yet"
            description="Trend data is generated from imported sales and research data. Import a report or run keyword research to populate this page."
          />
        </Card>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((t, i) => (
            <Card key={t.id || i} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-900 dark:text-slate-100">{t.name || t.niche}</h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{t.category || ''}</p>
                </div>
                <div className="text-right">
                  <p className={cn('text-2xl font-bold', scoreColor(t.score ?? t.opportunityScore))}>
                    {t.score ?? t.opportunityScore ?? '—'}
                    <span className="text-sm font-medium text-slate-400">/100</span>
                  </p>
                  <span className="group relative inline-flex cursor-help items-center gap-1 text-[11px] text-slate-400">
                    <HelpCircle className="h-3 w-3" /> How is this scored?
                    <span className="pointer-events-none absolute right-0 top-5 z-10 hidden w-64 rounded-lg border border-slate-200 bg-white p-3 text-left text-xs normal-case leading-relaxed text-slate-600 shadow-lg group-hover:block dark:border-ink-600 dark:bg-ink-800 dark:text-slate-300">
                      Opportunity score (0–100) combines estimated monthly demand, number of competing
                      titles, average BSR and recent growth. Higher means more demand relative to
                      competition. It is an estimate from available data, not a sales guarantee.
                    </span>
                  </span>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-2 text-center sm:grid-cols-3">
                <div className="rounded-lg bg-slate-50 p-2 dark:bg-ink-800">
                  <p className="text-xs text-slate-500">Demand</p>
                  <p className="font-semibold">{formatNumber(t.demand)}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2 dark:bg-ink-800">
                  <p className="text-xs text-slate-500">Competition</p>
                  <p className="font-semibold">{t.competition || '—'}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2 dark:bg-ink-800">
                  <p className="text-xs text-slate-500">Growth</p>
                  <p className="font-semibold">{t.growth ? `${t.growth}%` : '—'}</p>
                </div>
              </div>
              {t.trend && <Badge variant="success" className="mt-3">{t.trend}</Badge>}
              {t.summary && <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{t.summary}</p>}
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
