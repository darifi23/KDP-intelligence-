import { cn } from '../../lib/utils'

export function Select({ className, children, ...props }) {
  return (
    <select
      className={cn(
        'h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900',
        'focus:outline-none focus:ring-2 focus:ring-brand-500',
        'dark:border-ink-600 dark:bg-ink-800 dark:text-slate-100',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  )
}
