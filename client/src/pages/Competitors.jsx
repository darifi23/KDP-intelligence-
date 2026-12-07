import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe, Plus, Trash2 } from 'lucide-react'
import { competitorsService } from '../services/competitors'
import { formatCurrency, formatNumber } from '../lib/utils'
import { useFilters } from '../contexts/FiltersContext'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Input, Label } from '../components/ui/Input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'
import { Dialog } from '../components/ui/Dialog'

export default function Competitors() {
  const { currency } = useFilters()
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState({ asin: '', title: '', author: '' })
  const [formError, setFormError] = useState('')

  const competitors = useQuery({
    queryKey: ['competitors', search],
    queryFn: () => competitorsService.list({ search }),
  })
  const rows = competitors.data?.data || competitors.data?.competitors || []

  const addCompetitor = useMutation({
    mutationFn: () => competitorsService.create(form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['competitors'] })
      setDialogOpen(false)
      setForm({ asin: '', title: '', author: '' })
    },
    onError: (err) => setFormError(err.message || 'Could not add competitor.'),
  })

  const removeCompetitor = useMutation({
    mutationFn: (id) => competitorsService.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['competitors'] }),
  })

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Competitors</h1>
          <p className="page-subtitle">Track competing titles by ASIN — price, rating, BSR and estimated sales.</p>
        </div>
        <Button onClick={() => setDialogOpen(true)}>
          <Plus className="h-4 w-4" /> Track competitor
        </Button>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Tracked competitors</CardTitle>
          <Input className="w-64" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by title or ASIN…" />
        </CardHeader>
        <CardContent>
          {competitors.isLoading ? (
            <TableSkeleton />
          ) : competitors.isError ? (
            <p className="py-8 text-center text-sm text-red-600">Failed to load competitors: {competitors.error.message}</p>
          ) : !rows.length ? (
            <EmptyState
              icon={Globe}
              title="No competitors tracked"
              description="Add a competitor by ASIN to compare pricing, reviews and rank against your books."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>ASIN</TableHead>
                  <TableHead>Author</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">Rating</TableHead>
                  <TableHead className="text-right">Reviews</TableHead>
                  <TableHead className="text-right">BSR</TableHead>
                  <TableHead className="text-right">Est. sales/mo</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c, i) => (
                  <TableRow key={c.id || i}>
                    <TableCell className="font-medium text-slate-900 dark:text-slate-100">{c.title}</TableCell>
                    <TableCell>{c.asin}</TableCell>
                    <TableCell>{c.author || '—'}</TableCell>
                    <TableCell className="text-right">{formatCurrency(c.price, currency)}</TableCell>
                    <TableCell className="text-right">{c.rating ? Number(c.rating).toFixed(1) : '—'}</TableCell>
                    <TableCell className="text-right">{formatNumber(c.reviewCount)}</TableCell>
                    <TableCell className="text-right">{formatNumber(c.bsr)}</TableCell>
                    <TableCell className="text-right">{formatNumber(c.estimatedMonthlySales)}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" aria-label={`Remove ${c.title}`} onClick={() => removeCompetitor.mutate(c.id)}>
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Track a competitor" description="Add a competing book by its Amazon ASIN.">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!form.asin.trim()) {
              setFormError('ASIN is required.')
              return
            }
            setFormError('')
            addCompetitor.mutate()
          }}
        >
          <div>
            <Label htmlFor="asin">ASIN</Label>
            <Input id="asin" value={form.asin} onChange={(e) => setForm({ ...form, asin: e.target.value.toUpperCase() })} placeholder="B0XXXXXXXX" />
          </div>
          <div>
            <Label htmlFor="ctitle">Title (optional)</Label>
            <Input id="ctitle" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="cauthor">Author (optional)</Label>
            <Input id="cauthor" value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} />
          </div>
          {formError && <p className="text-sm text-red-600">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={addCompetitor.isPending}>{addCompetitor.isPending ? 'Adding…' : 'Track competitor'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  )
}
