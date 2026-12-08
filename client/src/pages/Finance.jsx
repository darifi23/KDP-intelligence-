import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Plus, Trash2 } from 'lucide-react'
import { financeService } from '../services/finance'
import { useFilters } from '../contexts/FiltersContext'
import { formatCurrency, formatDate, formatNumber } from '../lib/utils'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Input, Label } from '../components/ui/Input'
import { Select } from '../components/ui/Select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'
import { ChartCard } from '../components/ui/ChartCard'
import { Dialog } from '../components/ui/Dialog'

export default function Finance() {
  const filters = useFilters()
  const { currency } = filters
  const qc = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [form, setForm] = useState({ description: '', amount: '', category: 'other', date: new Date().toISOString().slice(0, 10), currency })
  const [formError, setFormError] = useState('')

  const summary = useQuery({
    queryKey: ['finance-summary', filters.startDate, filters.endDate, filters.marketplace, filters.currency],
    queryFn: () => financeService.summary(filters),
  })
  const pnl = useQuery({
    queryKey: ['finance-pnl', filters.startDate, filters.endDate, filters.marketplace, filters.currency],
    queryFn: () => financeService.pnl(filters),
  })
  const expenses = useQuery({
    queryKey: ['finance-expenses', filters.startDate, filters.endDate, filters.currency],
    queryFn: () => financeService.expenses(filters),
  })

  const s = summary.data?.data || {}
  const pnlRows = pnl.data?.data || pnl.data || []
  const expenseRows = expenses.data?.data || expenses.data?.expenses || []

  const finalized = Number(s.finalizedRoyalties ?? s.royalties ?? 0)
  const adSpend = Number(s.adSpend || 0)
  const otherExpenses = Number(s.otherExpenses ?? expenseRows.reduce((a, e) => a + Number(e.amount || 0), 0))
  const netProfit = finalized - adSpend - otherExpenses

  const addExpense = useMutation({
    mutationFn: () => financeService.addExpense({ ...form, amount: Number(form.amount) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['finance-expenses'] })
      qc.invalidateQueries({ queryKey: ['finance-summary'] })
      setDialogOpen(false)
      setForm({ description: '', amount: '', category: 'other', date: new Date().toISOString().slice(0, 10), currency })
    },
    onError: (err) => setFormError(err.message || 'Could not add expense.'),
  })

  const removeExpense = useMutation({
    mutationFn: (id) => financeService.deleteExpense(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['finance-expenses'] })
      qc.invalidateQueries({ queryKey: ['finance-summary'] })
    },
  })

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title">Finance</h1>
          <p className="page-subtitle">
            Net Profit = Finalized Royalties − Ad Spend − Other Expenses. Amounts shown in {currency}.
          </p>
        </div>
        <Button onClick={() => setDialogOpen(true)}>
          <Plus className="h-4 w-4" /> Add expense
        </Button>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          ['Finalized Royalties', formatCurrency(finalized, currency)],
          ['Ad Spend', formatCurrency(adSpend, currency)],
          ['Other Expenses', formatCurrency(otherExpenses, currency)],
          ['Net Profit', formatCurrency(netProfit, currency)],
        ].map(([label, value]) => (
          <Card key={label} className="p-5">
            <p className="text-sm text-slate-500 dark:text-slate-400">{label}</p>
            <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{value}</p>
          </Card>
        ))}
      </div>

      <ChartCard
        className="mt-6"
        title="Profit & Loss"
        description="Monthly royalties, ad spend and net profit (net profit = finalized royalties − ad spend − other expenses)"
        loading={pnl.isLoading}
        isEmpty={!pnlRows.length}
      >
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={pnlRows}>
            <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} />
            <XAxis dataKey="month" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip formatter={(v) => formatCurrency(v, currency)} />
            <Legend />
            <Bar dataKey="royalties" name="Royalties (total)" fill="#10b981" radius={[4, 4, 0, 0]} />
            <Bar dataKey="finalizedRoyalties" name="Finalized" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
            <Bar dataKey="adSpend" name="Ad Spend" fill="#f43f5e" radius={[4, 4, 0, 0]} />
            <Bar dataKey="netProfit" name="Net Profit" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <Card className="mt-6">
        <CardHeader><CardTitle>Other Expenses</CardTitle></CardHeader>
        <CardContent>
          {expenses.isLoading ? (
            <TableSkeleton />
          ) : expenses.isError ? (
            <p className="py-8 text-center text-sm text-red-600">Failed to load expenses: {expenses.error.message}</p>
          ) : !expenseRows.length ? (
            <EmptyState title="No other expenses" description="Log expenses such as cover design, editing, tools or software here." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenseRows.map((e, i) => (
                  <TableRow key={e.id || i}>
                    <TableCell>{formatDate(e.date)}</TableCell>
                    <TableCell className="font-medium text-slate-900 dark:text-slate-100">{e.description}</TableCell>
                    <TableCell>{e.category || 'Other'}</TableCell>
                    <TableCell className="text-right">{formatCurrency(e.amount, e.currency || currency)}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" aria-label="Delete expense" onClick={() => removeExpense.mutate(e.id)}>
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {summary.data?.data?.payouts && (
            <p className="mt-4 text-sm text-slate-500">
              Payouts in period: {formatNumber(summary.data?.data?.payouts?.count)} totalling{' '}
              {formatCurrency(summary.data?.data?.payouts?.total, currency)}.
            </p>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Add expense" description="Log a business expense. It counts against net profit.">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!form.description.trim() || !form.amount) {
              setFormError('Description and amount are required.')
              return
            }
            setFormError('')
            addExpense.mutate()
          }}
        >
          <div>
            <Label htmlFor="desc">Description</Label>
            <Input id="desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="e.g. Cover design" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="amount">Amount</Label>
              <Input id="amount" type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="expcurr">Currency</Label>
              <Select id="expcurr" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {['USD', 'GBP', 'EUR', 'CAD', 'AUD'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="cat">Category</Label>
              <Select id="cat" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {[{ v: 'cover', l: 'Cover design' }, { v: 'editing', l: 'Editing' }, { v: 'formatting', l: 'Formatting' }, { v: 'tools', l: 'Tools / software' }, { v: 'ads', l: 'Advertising' }, { v: 'tax', l: 'Tax' }, { v: 'other', l: 'Other' }].map((c) => (
                  <option key={c.v} value={c.v}>{c.l}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="expdate">Date</Label>
              <Input id="expdate" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </div>
          </div>
          {formError && <p className="text-sm text-red-600">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={addExpense.isPending}>{addExpense.isPending ? 'Saving…' : 'Add expense'}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  )
}
