import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { Card } from './Card'
import { cn } from '../../lib/utils'

export function StatCard({ title, value, change, changeLabel, icon: Icon, formatChange }) {
  const isPositive = change !== undefined && change !== null && Number(change) >= 0
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{title}</p>
        {Icon && (
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400">
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <p className="mt-2 animate-rise text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{value}</p>
      {change !== undefined && change !== null && (
        <p className="mt-1.5 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
          <span
            className={cn(
              'inline-flex items-center gap-0.5 font-medium',
              isPositive ? 'text-brand-600 dark:text-brand-400' : 'text-red-600 dark:text-red-400',
            )}
          >
            {isPositive ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
            {formatChange ? formatChange(change) : `${Number(change).toFixed(1)}%`}
          </span>
          {changeLabel || 'vs previous period'}
        </p>
      )}
    </Card>
  )
}
