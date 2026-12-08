import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Plus } from 'lucide-react'
import { BOOK_STATUSES, booksService } from '../services/books'
import { formatCurrency, formatNumber } from '../lib/utils'
import { useFilters } from '../contexts/FiltersContext'
import { Button } from '../components/ui/Button'
import { Card, CardContent } from '../components/ui/Card'
import { Input, Label } from '../components/ui/Input'
import { Badge } from '../components/ui/Badge'
import { Select } from '../components/ui/Select'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'
import { Dialog } from '../components/ui/Dialog'

const STATUS_VARIANT = {
  Published: 'success',
  Advertising: 'info',
  Scaling: 'success',
  Archived: 'default',
  Ready: 'success',
  Design: 'info',
  Editing: 'warning',
  Writing: 'warning',
  Planning: 'default',
  Idea: 'default',
  Research: 'default',
}

export default function Books() {
  const { currency } = useFilters()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const search = params.get('search') || ''
  const [status, setStatus] = useState('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState({ title: '', asin: '', author: '', format: 'paperback', price: '', status: 'Research' })
  const [formError, setFormError] = useState('')

  const books = useQuery({
    queryKey: ['books', search, status],
    queryFn: () => booksService.list({ search, status }),
  })
  const rows = books.data?.data || books.data?.books || []

  const createBook = useMutation({
    mutationFn: () =>
      booksService.create({ ...form, price: form.price === '' ? undefined : Number(form.price) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['books'] })
      setDialogOpen(false)
      setForm({ title: '', asin: '', author: '', format: 'paperback', price: '', status: 'Research' })
    },
    onError: (err) => setFormError(err.message || 'Could not create book.'),
  })

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Books</h1>
          <p className="page-subtitle">Your KDP catalog, from research to scaling.</p>
        </div>
        <Button onClick={() => setDialogOpen(true)}>
          <Plus className="h-4 w-4" /> Add book
        </Button>
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <Input
          className="w-64"
          value={search}
          onChange={(e) => {
            const next = new URLSearchParams(params)
            if (e.target.value) next.set('search', e.target.value)
            else next.delete('search')
            setParams(next, { replace: true })
          }}
          placeholder="Search books…"
        />
        <Select className="w-48" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="all">All statuses</option>
          {BOOK_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </Select>
      </div>

      {books.isLoading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="p-5"><TableSkeleton rows={3} cols={2} /></Card>
          ))}
        </div>
      ) : books.isError ? (
        <p className="mt-6 text-sm text-red-600">Failed to load books: {books.error.message}</p>
      ) : !rows.length ? (
        <Card className="mt-6">
          <EmptyState
            icon={BookOpen}
            title="No books yet"
            description="Add your first book to start tracking its sales, ads and status."
            action={<Button onClick={() => setDialogOpen(true)}><Plus className="h-4 w-4" /> Add book</Button>}
          />
        </Card>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((b) => (
            <Link key={b.id} to={`/books/${b.id}`}>
              <Card className="h-full p-5 transition-shadow hover:shadow-md">
                <div className="flex gap-4">
                  {b.coverUrl ? (
                    <img src={b.coverUrl} alt={`Cover of ${b.title}`} className="h-24 w-16 shrink-0 rounded object-cover" />
                  ) : (
                    <span className="flex h-24 w-16 shrink-0 items-center justify-center rounded bg-slate-100 dark:bg-ink-700">
                      <BookOpen className="h-6 w-6 text-slate-400" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <h3 className="line-clamp-2 font-semibold text-slate-900 dark:text-slate-100">{b.title}</h3>
                    <p className="mt-0.5 truncate text-sm text-slate-500 dark:text-slate-400">{b.author || ''}</p>
                    <p className="text-xs text-slate-400">{b.asin || ''} · {b.format || ''}</p>
                    <Badge variant={STATUS_VARIANT[b.status] || 'default'} className="mt-2">{b.status || 'Research'}</Badge>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 text-center sm:grid-cols-3 dark:border-ink-800">
                  <div>
                    <p className="text-xs text-slate-500">Units</p>
                    <p className="font-semibold">{formatNumber(b.units)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Royalties</p>
                    <p className="font-semibold">{formatCurrency(b.royalties, currency)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Price</p>
                    <p className="font-semibold">{formatCurrency(b.price, currency)}</p>
                  </div>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Add book" description="Add a book to your catalog. Sales data comes from KDP report imports.">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!form.title.trim()) {
              setFormError('Title is required.')
              return
            }
            setFormError('')
            createBook.mutate()
          }}
        >
          <div>
            <Label htmlFor="title">Title</Label>
            <Input id="title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="asin">ASIN</Label>
              <Input id="asin" value={form.asin} onChange={(e) => setForm({ ...form, asin: e.target.value.toUpperCase() })} />
            </div>
            <div>
              <Label htmlFor="author">Author</Label>
              <Input id="author" value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="format">Format</Label>
              <Select id="format" value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })}>
                <option value="paperback">Paperback</option>
                <option value="ebook">eBook</option>
                <option value="hardcover">Hardcover</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="price">Price ({currency})</Label>
              <Input id="price" type="number" min="0" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
            </div>
          </div>
          <div>
            <Label htmlFor="bstatus">Status</Label>
            <Select id="bstatus" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              {BOOK_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
          </div>
          {formError && <p className="text-sm text-red-600">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createBook.isPending}>{createBook.isPending ? 'Saving…' : 'Add book'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  )
}
