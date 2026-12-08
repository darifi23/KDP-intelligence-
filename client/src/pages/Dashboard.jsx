import { useQuery } from '@tanstack/react-query'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { BookOpen, DollarSign, Lightbulb, Megaphone, ShoppingCart, TrendingUp, Wallet } from 'lucide-react'
import { dashboardService } from '../services/dashboard'
import { useFilters } from '../contexts/FiltersContext'
import { formatCurrency, formatNumber, formatPercent } from '../lib/utils'
import { StatCard } from '../components/ui/StatCard'
import { StatCardSkeleton } from '../components/ui/Skeleton'
import { ChartCard } from '../components/ui/ChartCard'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { EmptyState } from '../components/ui/EmptyState'
import { Link } from 'react-router-dom'

const CHART_COLORS = ['#10b981', '#34d399', '#0ea5e9', '#f59e0b', '#8b5cf6', '#f43f5e']

function ErrorBanner({ error }) {
  return (
    <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
      Couldn’t load dashboard data: {error?.message || 'Unknown error'}. Check that the API server is running.
    </div>
  )
}

export default function Dashboard() {
  const filters = useFilters()
  const { currency } = filters
  const q = (key, fn) => useQuery({ queryKey: [key, filters.startDate, filters.endDate, filters.marketplace, filters.currency], queryFn: () => fn(filters) })

  const summary = q('dashboard-summary', dashboardService.summary)
  const revenue = q('dashboard-revenue', dashboardService.revenue)
  const daily = q('dashboard-daily', dashboardService.dailySales)
  const royalties = q('dashboard-royalties', dashboardService.royaltyTrends)
  const byMarketplace = q('dashboard-marketplace', dashboardService.salesByMarketplace)
  const byFormat = q('dashboard-format', dashboardService.salesByFormat)
  const pnl = q('dashboard-pnl', dashboardService.pnl)
  const topBooks = q('dashboard-top-books', dashboardService.topBooks)
  const insights = q('dashboard-insights', dashboardService.insights)

  // Backend envelope is { success, data, meta }: the payload is always .data.
  // overview: { units, revenue, totalRoyalties, finalizedRoyalties, kenpPages, bookCount,
  //   advertising: { spend, sales, ... }, expenses: { otherExpenses }, netProfit, ... }
  // performance: { series: [{ date, units, revenue, adSpend, royalty, estimated, finalized, netProfit }] }
  // sales summary: { byMarketplace: { name: { units, revenue } }, byFormat: [{ format, units, revenue }] }
  const s = summary.data?.data || {}
  const series = revenue.data?.data?.series || []
  const revenueRows = series
  const dailyRows = series
  const royaltyRows = series
  const pnlRows = series.map((r) => ({ ...r, royalties: r.royalty }))
  const marketplaceSummary = byMarketplace.data?.data?.byMarketplace || {}
  const marketplaceRows = Object.entries(marketplaceSummary).map(([marketplace, v]) => ({ marketplace, revenue: v.revenue, units: v.units }))
  const formatRows = byFormat.data?.data?.byFormat || []
  const topRows = topBooks.data?.data || []
  const insightRows = insights.data?.data?.recommendations || []

  const adSpend = Number(s.advertising?.spend ?? s.adSpend ?? 0)
  const royaltiesTotal = Number(s.totalRoyalties ?? s.royalties ?? s.revenue ?? 0)
  // ACOS / ROAS come from the backend's advertising totals, which are
  // computed from ATTRIBUTED ad sales (AdDailyMetric.sales). Pre-audit the
  // page recomputed ACOS as adSpend / total royalties — royalties are not
  // ad-attributed sales, so the number was wrong by definition.
  const adAcos = s.advertising?.acos != null ? Number(s.advertising.acos) / 100 : null
  const adRoas = s.advertising?.roas != null ? Number(s.advertising.roas) : null
  const netProfit = Number(s.netProfit ?? royaltiesTotal - adSpend - Number(s.expenses?.otherExpenses ?? s.otherExpenses ?? 0))

  const kpis = [
    { title: 'Revenue', value: formatCurrency(Number(s.revenue || 0), currency), change: s.revenueChange, icon: DollarSign },
    { title: 'Royalties', value: formatCurrency(royaltiesTotal, currency), change: s.royaltiesChange, icon: Wallet },
    { title: 'Ad Spend', value: formatCurrency(adSpend, currency), change: s.adSpendChange, icon: Megaphone },
    { title: 'Net Profit', value: formatCurrency(netProfit, currency), change: s.netProfitChange, icon: TrendingUp },
    { title: 'Units Sold', value: formatNumber(s.units || 0), change: s.unitsChange, icon: ShoppingCart },
    { title: 'KENP Read', value: formatNumber(s.kenpPages ?? s.kenp ?? 0), change: s.kenpChange, icon: BookOpen },
    { title: 'Books', value: formatNumber(s.bookCount ?? s.books ?? 0), icon: BookOpen },
    { title: 'ACOS', value: adAcos != null ? formatPercent(adAcos) : '—', icon: Megaphone },
    { title: 'ROAS', value: adRoas != null ? `${adRoas.toFixed(2)}x` : '—', icon: TrendingUp },
  ]

  return (
    <div>
      <h1 className="page-title">Dashboard</h1>
      <p className="page-subtitle">
        {filters.startDate} to {filters.endDate} ·{' '}
        {filters.marketplace === 'all' ? 'All marketplaces' : filters.marketplace} · {currency}
      </p>

      {summary.isError && <div className="mt-4"><ErrorBanner error={summary.error} /></div>}

      {/* Currency honesty: the backend reports which currencies the raw
          data contains. Totals that mix currencies are converted to the
          selected currency from stored exchange rates when possible; when
          some amounts have no stored rate they are excluded and named here
          instead of being silently mixed in. */}
      {s.mixedCurrency && s.conversion && !s.conversion.applied && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          Totals mix {s.currencies?.join(' + ')} and not all amounts could be converted to {currency}
          (no stored exchange rate). Excluded from the converted totals:{' '}
          {Object.entries(s.conversion.unconverted || {}).map(([c, v]) => `${c} ${Number(v).toFixed(2)}`).join(', ')}.
          Import FX rates or filter a single marketplace for exact totals.
        </div>
      )}
      {s.mixedCurrency && s.conversion?.applied && (
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          Totals converted to {currency} using stored exchange rates.
        </p>
      )}

      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {summary.isLoading
          ? Array.from({ length: 10 }).map((_, i) => <StatCardSkeleton key={i} />)
          : kpis.map((k) => <StatCard key={k.title} {...k} />)}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <ChartCard title="Revenue vs Ad Spend" description="Daily revenue compared with advertising spend" loading={revenue.isLoading} isEmpty={!revenueRows.length}>
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={revenueRows}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip formatter={(v) => formatCurrency(v, currency)} />
              <Legend />
              <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#10b981" fill="#10b981" fillOpacity={0.2} />
              <Area type="monotone" dataKey="adSpend" name="Ad Spend" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.15} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Daily Sales" description="Units sold per day" loading={daily.isLoading} isEmpty={!dailyRows.length}>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={dailyRows}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="units" name="Units" fill="#10b981" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Royalty Trends" description="Estimated vs finalized royalties over time" loading={royalties.isLoading} isEmpty={!royaltyRows.length}>
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={royaltyRows}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip formatter={(v) => formatCurrency(v, currency)} />
              <Legend />
              <Area type="monotone" dataKey="estimated" name="Estimated" stroke="#34d399" fill="#34d399" fillOpacity={0.2} />
              <Area type="monotone" dataKey="finalized" name="Finalized" stroke="#0ea5e9" fill="#0ea5e9" fillOpacity={0.15} />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Profit & Loss" description="Royalties, ad spend and net profit (net profit = finalized royalties − ad spend − other expenses)" loading={pnl.isLoading} isEmpty={!pnlRows.length}>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={pnlRows}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip formatter={(v) => formatCurrency(v, currency)} />
              <Legend />
              <Bar dataKey="royalties" name="Royalties" fill="#10b981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="adSpend" name="Ad Spend" fill="#f43f5e" radius={[4, 4, 0, 0]} />
              <Bar dataKey="netProfit" name="Net Profit" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Sales by Marketplace" description="Revenue share per Amazon marketplace" loading={byMarketplace.isLoading} isEmpty={!marketplaceRows.length}>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={marketplaceRows} dataKey="revenue" nameKey="marketplace" cx="50%" cy="50%" outerRadius={90} label>
                {marketplaceRows.map((_, i) => (
                  <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip formatter={(v) => formatCurrency(v, currency)} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Sales by Format" description="eBook, paperback, hardcover and KENP" loading={byFormat.isLoading} isEmpty={!formatRows.length}>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={formatRows} dataKey="revenue" nameKey="format" cx="50%" cy="50%" outerRadius={90} label>
                {formatRows.map((_, i) => (
                  <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip formatter={(v) => formatCurrency(v, currency)} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Top Books</CardTitle>
            <Link to="/books" className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">
              View all
            </Link>
          </CardHeader>
          <CardContent>
            {topBooks.isLoading ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : !topRows.length ? (
              <EmptyState title="No books yet" description="Add books or import KDP reports to see your top performers." />
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-ink-800">
                {topRows.slice(0, 5).map((b, i) => (
                  <li key={b.id || b.asin || i} className="flex items-center gap-3 py-3">
                    <span className="w-5 text-sm font-bold text-slate-400">{i + 1}</span>
                    {b.coverUrl ? (
                      <img src={b.coverUrl} alt="" className="h-10 w-7 rounded object-cover" />
                    ) : (
                      <span className="flex h-10 w-7 items-center justify-center rounded bg-slate-100 text-xs dark:bg-ink-700">
                        <BookOpen className="h-4 w-4 text-slate-400" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">{b.title}</p>
                      <p className="text-xs text-slate-500">{formatNumber(b.units)} units · {b.marketplace || ''}</p>
                    </div>
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {formatCurrency(b.revenue ?? b.royalties, currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Insights</CardTitle>
            <Link to="/ai-analyst" className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">
              AI Analyst
            </Link>
          </CardHeader>
          <CardContent>
            {insights.isLoading ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : !insightRows.length ? (
              <EmptyState
                icon={Lightbulb}
                title="No insights yet"
                description="Insights appear once enough sales data has been imported for the selected period."
              />
            ) : (
              <ul className="space-y-3">
                {insightRows.slice(0, 5).map((ins, i) => (
                  <li key={ins.id || i} className="flex gap-3 rounded-lg border border-slate-100 p-3 dark:border-ink-800">
                    <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{ins.title}</p>
                      <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{ins.description || ins.summary}</p>
                      {ins.impact && <Badge variant="success" className="mt-2">{ins.impact}</Badge>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
