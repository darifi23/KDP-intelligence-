import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { keywordsService } from '../services/keywords'
import { formatNumber } from '../lib/utils'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Input, Label } from '../components/ui/Input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Dialog } from '../components/ui/Dialog'

export default function Keywords() {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState({ keyword: '', searchVolume: '', competition: 'medium' })
  const [formError, setFormError] = useState('')

  const keywords = useQuery({
    queryKey: ['keywords', search],
    queryFn: () => keywordsService.list({ search }),
  })
  const rows = keywords.data?.data || keywords.data?.keywords || []

  const addKeyword = useMutation({
    mutationFn: () => keywordsService.create({ ...form, searchVolume: Number(form.searchVolume) || undefined }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['keywords'] })
      setDialogOpen(false)
      setForm({ keyword: '', searchVolume: '', competition: 'medium' })
    },
    onError: (err) => setFormError(err.message || 'Could not save keyword.'),
  })

  const removeKeyword = useMutation({
    mutationFn: (id) => keywordsService.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['keywords'] }),
  })

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Keywords</h1>
          <p className="page-subtitle">Keywords you track, with search volume and competition.</p>
        </div>
        <Button onClick={() => setDialogOpen(true)}>
          <Plus className="h-4 w-4" /> Add keyword
        </Button>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Tracked keywords</CardTitle>
          <Input
            className="w-64"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search keywords…"
          />
        </CardHeader>
        <CardContent>
          {keywords.isLoading ? (
            <TableSkeleton />
          ) : keywords.isError ? (
            <p className="py-8 text-center text-sm text-red-600">Failed to load keywords: {keywords.error.message}</p>
          ) : !rows.length ? (
            <EmptyState title="No keywords tracked" description="Add keywords you want to monitor, or run research to discover new ones." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Keyword</TableHead>
                  <TableHead className="text-right">Search volume</TableHead>
                  <TableHead>Competition</TableHead>
                  <TableHead className="text-right">Avg. BSR</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((k, i) => (
                  <TableRow key={k.id || i}>
                    <TableCell className="font-medium text-slate-900 dark:text-slate-100">{k.keyword}</TableCell>
                    <TableCell className="text-right">{formatNumber(k.searchVolume)}</TableCell>
                    <TableCell>
                      <Badge variant={k.competition === 'low' ? 'success' : k.competition === 'high' ? 'danger' : 'warning'}>
                        {k.competition || '—'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">{formatNumber(k.avgBsr)}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${k.keyword}`}
                        onClick={() => removeKeyword.mutate(k.id)}
                      >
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

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Add keyword" description="Track a keyword for your KDP catalog.">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!form.keyword.trim()) {
              setFormError('Keyword is required.')
              return
            }
            setFormError('')
            addKeyword.mutate()
          }}
        >
          <div>
            <Label htmlFor="kw">Keyword</Label>
            <Input id="kw" value={form.keyword} onChange={(e) => setForm({ ...form, keyword: e.target.value })} placeholder="e.g. cozy mystery coloring book" />
          </div>
          <div>
            <Label htmlFor="vol">Monthly search volume (optional)</Label>
            <Input id="vol" type="number" min="0" value={form.searchVolume} onChange={(e) => setForm({ ...form, searchVolume: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="comp">Competition</Label>
            <select
              id="comp"
              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-ink-600 dark:bg-ink-800"
              value={form.competition}
              onChange={(e) => setForm({ ...form, competition: e.target.value })}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>
          {formError && <p className="text-sm text-red-600">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={addKeyword.isPending}>{addKeyword.isPending ? 'Saving…' : 'Add keyword'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  )
}
