import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Brain, Database, Send } from 'lucide-react'
import { aiService } from '../services/ai'
import { useFilters } from '../contexts/FiltersContext'
import { formatCurrency } from '../lib/utils'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Input } from '../components/ui/Input'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'

const CONFIDENCE_VARIANT = { high: 'success', medium: 'warning', low: 'default' }

export default function AiAnalyst() {
  const filters = useFilters()
  const { currency } = filters
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState(null)
  const [askError, setAskError] = useState('')
  const [asking, setAsking] = useState(false)

  const recs = useQuery({
    queryKey: ['ai-recommendations', filters.startDate, filters.endDate, filters.marketplace, filters.currency],
    queryFn: () => aiService.recommendations(filters),
  })
  const rows = recs.data?.data?.recommendations || []
  const insufficient = recs.data?.data?.insufficientData === true

  const ask = async (e) => {
    e.preventDefault()
    if (!question.trim()) return
    setAsking(true)
    setAskError('')
    try {
      const res = await aiService.ask({ question: question.trim(), ...filters })
      setAnswer(res?.data?.answer || res?.data)
    } catch (err) {
      setAskError(err.message || 'Could not get an answer.')
    } finally {
      setAsking(false)
    }
  }

  return (
    <div>
      <h1 className="page-title">AI Analyst</h1>
      <p className="page-subtitle">
        Recommendations grounded in your imported sales, advertising and catalog data — each one shows its
        reasoning, confidence and expected impact.
      </p>

      <Card className="mt-6">
        <CardContent className="pt-5">
          <form onSubmit={ask} className="flex flex-wrap gap-2">
            <Input
              className="min-w-64 flex-1"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about your catalog, e.g. Which book should I advertise more?"
            />
            <Button type="submit" disabled={asking || !question.trim()}>
              <Send className="h-4 w-4" /> {asking ? 'Thinking…' : 'Ask'}
            </Button>
          </form>
          {askError && <p className="mt-2 text-sm text-red-600">{askError}</p>}
          {answer && (
            <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-700 dark:bg-ink-800 dark:text-slate-200">
              {typeof answer === 'string' ? answer : answer.text || answer.summary || JSON.stringify(answer)}
            </div>
          )}
        </CardContent>
      </Card>

      {recs.isLoading ? (
        <div className="mt-6 space-y-4">
          {[0, 1].map((i) => (
            <Card key={i} className="p-5"><TableSkeleton rows={3} cols={2} /></Card>
          ))}
        </div>
      ) : recs.isError ? (
        <p className="mt-6 text-sm text-red-600">Failed to load recommendations: {recs.error.message}</p>
      ) : insufficient || !rows.length ? (
        <Card className="mt-6">
          <EmptyState
            icon={Database}
            title="Not enough data yet"
            description="The AI Analyst needs imported sales and advertising data before it can make grounded recommendations. Import a KDP royalty report and an ads report, then come back — recommendations will appear here."
            action={
              <Button onClick={() => (window.location.href = '/imports')}>Go to Imports</Button>
            }
          />
        </Card>
      ) : (
        <div className="mt-6 space-y-4">
          {rows.map((r, i) => (
            <Card key={r.id || i} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400">
                    <Brain className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100">{r.title}</h3>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{r.recommendation || r.summary}</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  {r.confidence && (
                    <Badge variant={CONFIDENCE_VARIANT[r.confidence.toLowerCase()] || 'default'}>
                      {r.confidence} confidence
                    </Badge>
                  )}
                  {r.impact && <Badge variant="success">{r.impact}</Badge>}
                </div>
              </div>
              <div className="mt-4 grid gap-3 text-sm md:grid-cols-3">
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-ink-800">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Reasoning</p>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{r.reasoning || '—'}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-ink-800">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Expected impact</p>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">
                    {r.estimatedImpact
                      ? formatCurrency(r.estimatedImpact, currency)
                      : r.impactDescription || r.impact || '—'}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-ink-800">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Period & sources</p>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">
                    {r.period || `${filters.startDate} – ${filters.endDate}`}
                    {r.sources?.length ? ` · Sources: ${r.sources.join(', ')}` : ''}
                  </p>
                </div>
              </div>
              {r.data && (
                <details className="mt-3 text-sm text-slate-500">
                  <summary className="cursor-pointer font-medium text-slate-600 dark:text-slate-300">Supporting data</summary>
                  <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs dark:bg-ink-800">
                    {JSON.stringify(r.data, null, 2)}
                  </pre>
                </details>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
