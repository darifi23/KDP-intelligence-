import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { keywordsService } from '../services/keywords'
import { formatNumber } from '../lib/utils'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'

export default function Research() {
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')

  const research = useQuery({
    queryKey: ['keyword-research', submitted],
    queryFn: () => keywordsService.research({ q: submitted }),
    enabled: Boolean(submitted),
  })
  // POST /research/analyze returns { keyword, hasData, stored, niches }: one stored row at most.
  const rows = research.data?.data?.stored ? [research.data.data.stored] : []

  return (
    <div>
      <h1 className="page-title">Keyword Research</h1>
      <p className="page-subtitle">
        Discover related keywords, estimated search volume and competition for a seed term.
      </p>

      <Card className="mt-6">
        <CardContent className="pt-5">
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setSubmitted(query.trim())
            }}
          >
            <Input
              className="min-w-64 flex-1"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter a seed keyword, e.g. fantasy coloring book"
            />
            <Button type="submit" disabled={!query.trim() || research.isFetching}>
              <Search className="h-4 w-4" /> {research.isFetching ? 'Researching…' : 'Research'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {!submitted ? (
        <Card className="mt-6">
          <EmptyState
            icon={Search}
            title="Start with a seed keyword"
            description="Enter a word or phrase above to see related keywords, volumes and competition levels."
          />
        </Card>
      ) : (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Results for “{submitted}”</CardTitle>
          </CardHeader>
          <CardContent>
            {research.isLoading || research.isFetching ? (
              <TableSkeleton />
            ) : research.isError ? (
              <p className="py-8 text-center text-sm text-red-600">Research failed: {research.error.message}</p>
            ) : !rows.length ? (
              <EmptyState title="No results" description="No related keywords were found for this term. Try a broader seed keyword." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Keyword</TableHead>
                    <TableHead className="text-right">Search volume</TableHead>
                    <TableHead>Competition</TableHead>
                    <TableHead className="text-right">Relevance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r, i) => (
                    <TableRow key={r.id || i}>
                      <TableCell className="font-medium text-slate-900 dark:text-slate-100">{r.keyword}</TableCell>
                      <TableCell className="text-right">{formatNumber(r.searchVolume)}</TableCell>
                      <TableCell>
                        <Badge variant={r.competition === 'low' ? 'success' : r.competition === 'high' ? 'danger' : 'warning'}>
                          {r.competition || '—'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">{r.relevance ? `${Math.round(r.relevance * 100)}%` : '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
