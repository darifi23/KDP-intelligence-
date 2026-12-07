import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CloudOff, RefreshCw, XCircle } from 'lucide-react'
import { automationService } from '../services/automation'
import { formatDate } from '../lib/utils'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'

const INTEGRATIONS = [
  { id: 'kdp', name: 'Amazon KDP', description: 'Royalty and sales reports' },
  { id: 'amazon-ads', name: 'Amazon Ads', description: 'Campaign, keyword and search-term data' },
  { id: 'csv-import', name: 'CSV / XLSX Import', description: 'KDP and Ads reports uploaded as files' },
]

export default function Automation() {
  const qc = useQueryClient()

  const status = useQuery({ queryKey: ['automation-status'], queryFn: automationService.status })
  const integrations = useQuery({ queryKey: ['automation-integrations'], queryFn: automationService.integrations })
  const jobs = useQuery({ queryKey: ['automation-sync-jobs'], queryFn: automationService.syncJobs })
  const history = useQuery({ queryKey: ['automation-import-history'], queryFn: automationService.importHistory })

  const integrationRows = integrations.data?.data || integrations.data?.integrations || []
  const byId = Object.fromEntries(integrationRows.map((i) => [i.id || i.provider, i]))
  const jobRows = jobs.data?.data || jobs.data?.jobs || []
  const historyRows = history.data?.data || history.data?.imports || []
  const overall = status.data?.data || {}

  const toggle = useMutation({
    mutationFn: ({ provider, connected }) =>
      connected ? automationService.disconnect(provider) : automationService.connect(provider),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['automation-integrations'] })
      qc.invalidateQueries({ queryKey: ['automation-status'] })
    },
  })

  const runSync = useMutation({
    mutationFn: (jobId) => automationService.runSync(jobId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['automation-sync-jobs'] }),
  })

  return (
    <div>
      <h1 className="page-title">Automation</h1>
      <p className="page-subtitle">
        Connected services, scheduled syncs and import history. Nothing syncs automatically until a service is
        connected.
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Integrations</CardTitle></CardHeader>
          <CardContent>
            {integrations.isLoading ? (
              <TableSkeleton rows={3} cols={2} />
            ) : (
              <ul className="space-y-3">
                {INTEGRATIONS.map((it) => {
                  const row = byId[it.id] || {}
                  const connected = row.connected === true || row.status === 'connected'
                  return (
                    <li key={it.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 p-3 dark:border-ink-800">
                      <div className="flex items-center gap-3">
                        {connected ? (
                          <CheckCircle2 className="h-5 w-5 text-brand-500" />
                        ) : (
                          <CloudOff className="h-5 w-5 text-slate-400" />
                        )}
                        <div>
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{it.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{it.description}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={connected ? 'success' : 'default'}>
                          {connected ? 'Connected' : 'Not Connected'}
                        </Badge>
                        <Button
                          size="sm"
                          variant={connected ? 'outline' : 'default'}
                          disabled={toggle.isPending}
                          onClick={() => toggle.mutate({ provider: it.id, connected })}
                        >
                          {connected ? 'Disconnect' : 'Connect'}
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
            {toggle.isError && <p className="mt-3 text-sm text-red-600">{toggle.error.message}</p>}
            {overall.lastSync && (
              <p className="mt-4 text-sm text-slate-500">Last successful sync: {formatDate(overall.lastSync)}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Sync jobs</CardTitle></CardHeader>
          <CardContent>
            {jobs.isLoading ? (
              <TableSkeleton rows={3} />
            ) : !jobRows.length ? (
              <EmptyState title="No sync jobs yet" description="Sync jobs appear once an integration is connected and a schedule is set." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Job</TableHead>
                    <TableHead>Schedule</TableHead>
                    <TableHead>Last run</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobRows.map((j, i) => (
                    <TableRow key={j.id || i}>
                      <TableCell className="font-medium">{j.name}</TableCell>
                      <TableCell>{j.schedule || '—'}</TableCell>
                      <TableCell>{formatDate(j.lastRunAt)}</TableCell>
                      <TableCell>
                        <Badge variant={j.status === 'success' ? 'success' : j.status === 'failed' ? 'danger' : 'default'}>
                          {j.status || '—'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Button size="sm" variant="outline" disabled={runSync.isPending} onClick={() => runSync.mutate(j.id)}>
                          <RefreshCw className="h-3.5 w-3.5" /> Run now
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle>Import history</CardTitle></CardHeader>
        <CardContent>
          {history.isLoading ? (
            <TableSkeleton />
          ) : !historyRows.length ? (
            <EmptyState title="No imports yet" description="Every manual or automated import is recorded here with its result." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>File / source</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Rows</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {historyRows.map((h, i) => (
                  <TableRow key={h.id || i}>
                    <TableCell>{formatDate(h.createdAt || h.date)}</TableCell>
                    <TableCell className="font-medium">{h.fileName || h.source || '—'}</TableCell>
                    <TableCell>{h.type || '—'}</TableCell>
                    <TableCell className="text-right">{h.rowsImported ?? h.rows ?? '—'}</TableCell>
                    <TableCell>
                      <Badge variant={h.status === 'completed' || h.status === 'success' ? 'success' : h.status === 'failed' ? 'danger' : 'warning'}>
                        {h.status || '—'}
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
