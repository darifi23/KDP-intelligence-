import { cn } from '../../lib/utils'

export function Card({ className, ...props }) {
  return (
    <div
      className={cn(
        'animate-rise rounded-xl border border-slate-200 bg-white shadow-card',
        'dark:border-ink-700 dark:bg-ink-850',
        className,
      )}
      {...props}
    />
  )
}

export function CardHeader({ className, ...props }) {
  return <div className={cn('flex items-start justify-between gap-4 px-5 pt-5', className)} {...props} />
}

export function CardTitle({ className, ...props }) {
  return (
    <h3 className={cn('text-sm font-semibold text-slate-900 dark:text-slate-100', className)} {...props} />
  )
}

export function CardDescription({ className, ...props }) {
  return <p className={cn('mt-1 text-xs text-slate-500 dark:text-slate-400', className)} {...props} />
}

export function CardContent({ className, ...props }) {
  return <div className={cn('px-5 pb-5 pt-4', className)} {...props} />
}
