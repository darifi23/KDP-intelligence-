import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { advertisingService } from '../services/advertising'
import { useFilters } from '../contexts/FiltersContext'
import { formatCurrency, formatNumber, formatPercent, safeDiv } from '../lib/utils'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'

function Metric({ label, value }) {
  return (
    <Card className="p-5">
      <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{value}</p>
    </Card>
  )
}

export default function Advertising() {
  const filters = useFilters()
  const { currency } = filters
  const [campaignSearch, setCampaignSearch] = useState('')

  const summary = useQuery({
    queryKey: ['ads-summary', filters.startDate, filters.endDate, filters.marketplace, filters.currency],
    queryFn: () => advertisingService.summary(filters),
  })
  const campaigns = useQuery({
    queryKey: ['ads-campaigns', filters.startDate, filters.endDate, filters.marketplace, filters.currency],
    queryFn: () => advertisingService.campaigns(filters),
  })
  const keywords = useQuery({
    queryKey: ['ads-keywords', filters.startDate, filters.endDate, filters.marketplace, filters.currency],
    queryFn: () => advertisingService.keywords(filters),
  })
  const searchTerms = useQuery({
    queryKey: ['ads-search-terms', filters.startDate, filters.endDate, filters.marketplace, filters.currency],
    queryFn: () => advertisingService.searchTerms(filters),
  })

  const sum = summary.data?.data?.totals || {}
  const campaignRows = (campaigns.data?.data || campaigns.data?.campaigns || []).filter((c) =>
    (c.name || '').toLowerCase().includes(campaignSearch.toLowerCase()),
  )
  const keywordRows = keywords.data?.data || keywords.data?.keywords || []
  const termRows = searchTerms.data?.data || searchTerms.data?.searchTerms || []

  const spend = Number(sum.spend || sum.adSpend || 0)
  const sales = Number(sum.sales || sum.attributedSales || 0)
  const acos = safeDiv(spend, sales)
  const roas = safeDiv(sales, spend)
  const ctr = safeDiv(Number(sum.clicks || 0), Number(sum.impressions || 0))
  const cpc = safeDiv(spend, Number(sum.clicks || 0))

  return (
    <div>
      <h1 className="page-title">Advertising</h1>
      <p className="page-subtitle">Amazon Ads performance for the selected period and marketplace.</p>

      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Metric label="Spend" value={formatCurrency(spend, currency)} />
        <Metric label="Attributed Sales" value={formatCurrency(sales, currency)} />
        <Metric label="ACOS" value={formatPercent(acos)} />
        <Metric label="ROAS" value={spend ? `${roas.toFixed(2)}x` : '—'} />
        <Metric label="CTR" value={formatPercent(ctr)} />
        <Metric label="Avg CPC" value={formatCurrency(cpc, currency)} />
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Campaigns</CardTitle>
          <input
            value={campaignSearch}
            onChange={(e) => setCampaignSearch(e.target.value)}
            placeholder="Filter campaigns…"
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-ink-600 dark:bg-ink-800"
          />
        </CardHeader>
        <CardContent>
          {campaigns.isLoading ? (
            <TableSkeleton />
          ) : campaigns.isError ? (
            <p className="py-8 text-center text-sm text-red-600">Failed to load campaigns: {campaigns.error.message}</p>
          ) : !campaignRows.length ? (
            <EmptyState title="No campaigns found" description="Import an Amazon Ads report or connect your ads account to see campaigns here." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Impr.</TableHead>
                  <TableHead className="text-right">Clicks</TableHead>
                  <TableHead className="text-right">CTR</TableHead>
                  <TableHead className="text-right">CPC</TableHead>
                  <TableHead className="text-right">Spend</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="text-right">ACOS</TableHead>
                  <TableHead className="text-right">ROAS</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaignRows.map((c, i) => {
                  const cSpend = Number(c.spend || 0)
                  const cSales = Number(c.sales || 0)
                  const cAcos = safeDiv(cSpend, cSales)
                  return (
                    <TableRow key={c.id || i}>
                      <TableCell className="font-medium text-slate-900 dark:text-slate-100">{c.name}</TableCell>
                      <TableCell><Badge>{c.type || c.targetingType || '—'}</Badge></TableCell>
                      <TableCell className="text-right">{formatNumber(c.impressions)}</TableCell>
                      <TableCell className="text-right">{formatNumber(c.clicks)}</TableCell>
                      <TableCell className="text-right">{formatPercent(safeDiv(c.clicks, c.impressions))}</TableCell>
                      <TableCell className="text-right">{formatCurrency(safeDiv(cSpend, c.clicks), currency)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(cSpend, currency)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(cSales, currency)}</TableCell>
                      <TableCell className="text-right">{formatPercent(cAcos)}</TableCell>
                      <TableCell className="text-right">{cSpend ? `${safeDiv(cSales, cSpend).toFixed(2)}x` : '—'}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Keywords</CardTitle></CardHeader>
          <CardContent>
            {keywords.isLoading ? <TableSkeleton rows={4} /> : !keywordRows.length ? (
              <EmptyState title="No keyword data" description="Keyword performance appears after importing an ads report." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Keyword</TableHead>
                    <TableHead className="text-right">Clicks</TableHead>
                    <TableHead className="text-right">Spend</TableHead>
                    <TableHead className="text-right">Sales</TableHead>
                    <TableHead className="text-right">ACOS</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {keywordRows.slice(0, 10).map((k, i) => (
                    <TableRow key={k.id || i}>
                      <TableCell className="font-medium">{k.keyword || k.term}</TableCell>
                      <TableCell className="text-right">{formatNumber(k.clicks)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(k.spend, currency)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(k.sales, currency)}</TableCell>
                      <TableCell className="text-right">{formatPercent(safeDiv(k.spend, k.sales))}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Search Terms</CardTitle></CardHeader>
          <CardContent>
            {searchTerms.isLoading ? <TableSkeleton rows={4} /> : !termRows.length ? (
              <EmptyState title="No search-term data" description="Customer search terms appear after importing an ads report." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Search term</TableHead>
                    <TableHead className="text-right">Clicks</TableHead>
                    <TableHead className="text-right">Spend</TableHead>
                    <TableHead className="text-right">Sales</TableHead>
                    <TableHead className="text-right">ACOS</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {termRows.slice(0, 10).map((t, i) => (
                    <TableRow key={t.id || i}>
                      <TableCell className="font-medium">{t.term || t.searchTerm}</TableCell>
                      <TableCell className="text-right">{formatNumber(t.clicks)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(t.spend, currency)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(t.sales, currency)}</TableCell>
                      <TableCell className="text-right">{formatPercent(safeDiv(t.spend, t.sales))}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
