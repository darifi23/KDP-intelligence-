import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, FileSpreadsheet } from 'lucide-react'
import { salesService } from '../services/sales'
import { useFilters } from '../contexts/FiltersContext'
import { formatCurrency, formatDate, formatNumber } from '../lib/utils'
import { Button } from '../components/ui/Button'
import { Card, CardContent } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'
import { Select } from '../components/ui/Select'

export default function Sales() {
  const filters = useFilters()
  const { currency } = filters
  const [status, setStatus] = useState('all')
  const [exporting, setExporting] = useState(null)
  const [exportError, setExportError] = useState('')

  const summary = useQuery({
    queryKey: ['sales-summary', filters.startDate, filters.endDate, filters.marketplace, filters.currency],
    queryFn: () => salesService.summary(filters),
  })
  const sales = useQuery({
    queryKey: ['sales', filters.startDate, filters.endDate, filters.marketplace, filters.currency, status],
    queryFn: () => salesService.list(filters, { status }),
  })

  const rows = sales.data?.data || sales.data?.sales || []
  const sum = summary.data?.data || {}

  const doExport = async (kind) => {
    setExporting(kind)
    setExportError('')
    try {
      if (kind === 'csv') await salesService.exportCsv(filters)
      else await salesService.exportExcel(filters)
    } catch (err) {
      setExportError(err.message || 'Export failed.')
    } finally {
      setExporting(null)
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Sales</h1>
          <p className="page-subtitle">
            Estimated royalties are KDP’s running estimate for the current month; finalized royalties are
            confirmed at month-end and are what you actually get paid.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => doExport('csv')} disabled={exporting !== null}>
            <Download className="h-4 w-4" /> {exporting === 'csv' ? 'Exporting…' : 'Export CSV'}
          </Button>
          <Button variant="outline" onClick={() => doExport('xlsx')} disabled={exporting !== null}>
            <FileSpreadsheet className="h-4 w-4" /> {exporting === 'xlsx' ? 'Exporting…' : 'Export Excel'}
          </Button>
        </div>
      </div>
      {exportError && (
        <p className="mt-3 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {exportError}
        </p>
      )}

      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          ['Estimated Royalties', formatCurrency(sum.estimatedRoyalties, currency)],
          ['Finalized Royalties', formatCurrency(sum.finalizedRoyalties, currency)],
          ['Units Sold', formatNumber(sum.units)],
          ['Records', formatNumber(sum.recordCount)],
        ].map(([label, value]) => (
          <Card key={label} className="p-5">
            <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
            <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{value}</p>
          </Card>
        ))}
      </div>

      <Card className="mt-6">
        <CardContent className="pt-5">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Royalty status">
              <option value="all">All royalties</option>
              <option value="estimated">Estimated only</option>
              <option value="finalized">Finalized only</option>
            </Select>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {rows.length ? `${formatNumber(rows.length)} records` : ''}
            </p>
          </div>
          {sales.isLoading ? (
            <TableSkeleton />
          ) : sales.isError ? (
            <p className="py-8 text-center text-sm text-red-600">Failed to load sales: {sales.error.message}</p>
          ) : !rows.length ? (
            <EmptyState
              title="No sales in this period"
              description="Import a KDP royalty report to see sales here, or widen the date range."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Book</TableHead>
                  <TableHead>Marketplace</TableHead>
                  <TableHead>Format</TableHead>
                  <TableHead className="text-right">Units</TableHead>
                  <TableHead className="text-right">Royalty</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r, i) => (
                  <TableRow key={r.id || i}>
                    <TableCell>{formatDate(r.date)}</TableCell>
                    <TableCell className="font-medium text-slate-900 dark:text-slate-100">{r.bookTitle || r.title || '—'}</TableCell>
                    <TableCell>{r.marketplace || '—'}</TableCell>
                    <TableCell>{r.format || '—'}</TableCell>
                    <TableCell className="text-right">{formatNumber(r.units)}</TableCell>
                    <TableCell className="text-right font-medium">{formatCurrency(r.royalty ?? r.amount, currency)}</TableCell>
                    <TableCell>
                      <Badge variant={r.status === 'finalized' ? 'success' : 'warning'}>
                        {r.status === 'finalized' ? 'Finalized' : 'Estimated'}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
