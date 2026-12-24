import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2, UploadCloud } from 'lucide-react'
import { importsService } from '../services/imports'
import { consumeSharedFile, onSharedFile } from '../lib/sharedFile'
import { formatDate, formatNumber } from '../lib/utils'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Select } from '../components/ui/Select'
import { Badge } from '../components/ui/Badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table'
import { TableSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/EmptyState'

const REPORT_TYPES = [
  { id: 'royalty', label: 'KDP Royalty Report (CSV)' },
  { id: 'sales', label: 'KDP Sales Report (CSV/XLSX)' },
  { id: 'ads', label: 'Amazon Ads Report (CSV/XLSX)' },
  { id: 'kenp', label: 'KENP Read Report (CSV)' },
  { id: 'expenses', label: 'Expense Report (CSV)' },
]

export default function Imports() {
  const qc = useQueryClient()
  const fileRef = useRef(null)
  const [type, setType] = useState('royalty')
  const [file, setFile] = useState(null)
  const [status, setStatus] = useState(null) // { ok, message }

  // Files shared into the Android app (Share -> KDP Intelligence) arrive
  // here ready to upload — either already waiting, or while this page is open.
  useEffect(() => {
    const take = (shared) => {
      if (!shared) return
      setFile(shared)
      setStatus({ ok: true, message: `Received ${shared.name} — tap Upload & import.` })
    }
    take(consumeSharedFile())
    return onSharedFile(take)
  }, [])

  const history = useQuery({ queryKey: ['imports'], queryFn: importsService.history })
  const rows = history.data?.data || history.data?.imports || []

  const upload = useMutation({
    mutationFn: () => importsService.upload(file, type),
    onSuccess: (data) => {
      setStatus({ ok: true, message: data?.data?.message || data?.message || 'Import finished — see history below.' })
      setFile(null)
      if (fileRef.current) fileRef.current.value = ''
      qc.invalidateQueries({ queryKey: ['imports'] })
    },
    onError: (err) => setStatus({ ok: false, message: err.message || 'Upload failed.' }),
  })

  const removeImport = useMutation({
    mutationFn: (id) => importsService.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['imports'] }),
  })

  return (
    <div>
      <h1 className="page-title">Imports</h1>
      <p className="page-subtitle">
        Upload KDP and Amazon Ads reports (CSV or XLSX). Files are sent to the API for parsing — nothing is
        stored locally in the browser.
      </p>

      <Card className="mt-6">
        <CardHeader><CardTitle>Upload a report</CardTitle></CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="report-type" className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
                Report type
              </label>
              <Select id="report-type" className="w-72" value={type} onChange={(e) => setType(e.target.value)}>
                {REPORT_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </Select>
            </div>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <Button variant="outline" onClick={() => fileRef.current?.click()}>
                <UploadCloud className="h-4 w-4" /> {file ? file.name : 'Choose file…'}
              </Button>
            </div>
            <Button disabled={!file || upload.isPending} onClick={() => upload.mutate()}>
              {upload.isPending ? 'Uploading…' : 'Upload & import'}
            </Button>
          </div>
          {file && (
            <p className="mt-2 text-sm text-slate-500">
              {file.name} · {(file.size / 1024).toFixed(1)} KB
            </p>
          )}
          {status && (
            <p
              className={`mt-3 rounded-lg px-3 py-2 text-sm ${
                status.ok
                  ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300'
                  : 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
              }`}
            >
              {status.message}
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle>Import history</CardTitle></CardHeader>
        <CardContent>
          {history.isLoading ? (
            <TableSkeleton />
          ) : history.isError ? (
            <p className="py-8 text-center text-sm text-red-600">Failed to load import history: {history.error.message}</p>
          ) : !rows.length ? (
            <EmptyState
              icon={UploadCloud}
              title="No imports yet"
              description="Upload your first KDP report above to start seeing sales, royalty and ads data across the app."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>File</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Rows</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r, i) => (
                  <TableRow key={r.id || i}>
                    <TableCell>{formatDate(r.createdAt || r.date)}</TableCell>
                    <TableCell className="font-medium">{r.fileName || '—'}</TableCell>
                    <TableCell>{r.kind || r.type || '—'}</TableCell>
                    <TableCell className="text-right">{formatNumber(r.importedRows ?? r.rowsImported ?? r.rows)}</TableCell>
                    <TableCell>
                      <Badge variant={r.status === 'completed' || r.status === 'success' ? 'success' : r.status === 'failed' ? 'danger' : 'warning'}>
                        {r.status || '—'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" aria-label="Delete import" onClick={() => removeImport.mutate(r.id)}>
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
    </div>
  )
}
