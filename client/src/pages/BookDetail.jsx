import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowLeft, BookOpen } from 'lucide-react'
import { BOOK_STATUSES, booksService } from '../services/books'
import { useFilters } from '../contexts/FiltersContext'
import { formatCurrency, formatNumber, safeDiv } from '../lib/utils'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Select } from '../components/ui/Select'
import { ChartCard } from '../components/ui/ChartCard'
import { Skeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'

export default function BookDetail() {
  const { id } = useParams()
  const { currency, ...filters } = useFilters()
  const qc = useQueryClient()
  const [statusError, setStatusError] = useState('')

  const book = useQuery({ queryKey: ['book', id], queryFn: () => booksService.get(id) })
  const perf = useQuery({
    queryKey: ['book-performance', id, filters.startDate, filters.endDate, filters.marketplace],
    queryFn: () => booksService.performance(id, filters),
  })

  const b = book.data?.data || {}
  const perfRows = perf.data?.data || []
  const perfSummary = perf.data?.meta?.summary || {}

  const updateStatus = useMutation({
    mutationFn: (status) => booksService.updateStatus(id, status),
    onSuccess: () => {
      setStatusError('')
      qc.invalidateQueries({ queryKey: ['book', id] })
      qc.invalidateQueries({ queryKey: ['books'] })
    },
    onError: (err) => setStatusError(err.message || 'Could not update status.'),
  })

  if (book.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (book.isError || !b.id) {
    return (
      <div>
        <Link to="/books" className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">
          ← Back to Books
        </Link>
        <Card className="mt-4">
          <EmptyState title="Book not found" description={book.error?.message || 'This book may have been removed.'} />
        </Card>
      </div>
    )
  }

  const acos = safeDiv(perfSummary.adSpend, perfSummary.royalties)

  return (
    <div>
      <Link to="/books" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline dark:text-brand-400">
        <ArrowLeft className="h-4 w-4" /> Back to Books
      </Link>

      <div className="mt-4 flex flex-wrap items-start gap-5">
        {b.coverUrl ? (
          <img src={b.coverUrl} alt={`Cover of ${b.title}`} className="h-40 w-28 rounded-lg object-cover shadow" />
        ) : (
          <span className="flex h-40 w-28 items-center justify-center rounded-lg bg-slate-100 dark:bg-ink-700">
            <BookOpen className="h-8 w-8 text-slate-400" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="page-title">{b.title}</h1>
          <p className="page-subtitle">
            {b.author || ''} {b.asin ? `· ASIN ${b.asin}` : ''} {b.format ? `· ${b.format}` : ''}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Badge>{b.status || 'Research'}</Badge>
            <label className="flex items-center gap-2 text-sm text-slate-500">
              Change status
              <Select
                className="w-40"
                value={b.status || 'Research'}
                onChange={(e) => updateStatus.mutate(e.target.value)}
                disabled={updateStatus.isPending}
              >
                {BOOK_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </Select>
            </label>
            {statusError && <span className="text-sm text-red-600">{statusError}</span>}
          </div>
          {b.description && <p className="mt-3 max-w-2xl text-sm text-slate-600 dark:text-slate-300">{b.description}</p>}
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          ['Units', formatNumber(perfSummary.units ?? b.units)],
          ['Royalties', formatCurrency(perfSummary.royalties ?? b.royalties, currency)],
          ['Ad Spend', formatCurrency(perfSummary.adSpend ?? b.adSpend, currency)],
          ['ACOS', perfSummary.adSpend ? `${(acos * 100).toFixed(1)}%` : '—'],
        ].map(([label, value]) => (
          <Card key={label} className="p-5">
            <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
            <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{value}</p>
          </Card>
        ))}
      </div>

      <ChartCard
        className="mt-6"
        title="Performance"
        description="Daily royalties for the selected period"
        loading={perf.isLoading}
        isEmpty={!perfRows.length}
        emptyTitle="No performance data"
        emptyDescription="Import a KDP report covering this book to see its daily performance."
      >
        <ResponsiveContainer width="100%" height={260}>
          <AreaChart data={perfRows}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} />
            <XAxis dataKey="date" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip formatter={(v) => formatCurrency(v, currency)} />
            <Area type="monotone" dataKey="royalties" name="Royalties" stroke="#10b981" fill="#10b981" fillOpacity={0.2} />
            <Area type="monotone" dataKey="units" name="Units" stroke="#0ea5e9" fill="#0ea5e9" fillOpacity={0.15} />
          </AreaChart>
        </ResponsiveContainer>
      </ChartCard>

      <Card className="mt-6">
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {[
              ['ASIN', b.asin || '—'],
              ['Format', b.format || '—'],
              ['Price', formatCurrency(b.price, currency)],
              ['Publisher', b.publisher || '—'],
              ['Published', b.publishedAt || b.createdAt || '—'],
              ['Language', b.language || '—'],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between border-b border-slate-100 pb-2 dark:border-ink-800">
                <dt className="text-slate-500">{k}</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{v}</dd>
              </div>
            ))}
          </dl>
          <Button variant="outline" className="mt-4" onClick={() => updateStatus.mutate('Archived')}>
            Archive book
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
