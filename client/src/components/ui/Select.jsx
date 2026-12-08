import { Children, isValidElement, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useClickOutside } from '../../hooks/useClickOutside'

// Custom dropdown that replaces the native <select>.
//
// Why: a native <select> hands its popup to the operating system — on
// Android that is the plain grey system radio list (USD/GBP/EUR/CAD/AUD
// in the top bar), which looks nothing like the app. This component
// renders the same dark-navy panel, emerald check and pop-in animation
// as the app's other menus (notifications, profile, date filter).
//
// API compatibility: call sites keep passing <option> children, `value`
// and `onChange={(e) => ... e.target.value ...}` exactly as they did
// with the native select. `onChange` is called with a synthetic
// `{ target: { value, name } }` event, so no call site needs changing.
// `className` (usually a width like w-48 / w-72) lands on the wrapper;
// `id`, `name`, `aria-label` and `disabled` are honoured.
//
// Mobile: the panel is anchored to the button (left by default, right
// with align="right"), its width is at least the button width but never
// wider than the viewport minus 2rem, and long lists scroll (max-h-72),
// so it can never run off the left/right edge the way the notifications
// panel once did. Rows are 44px tall for touch.
function optionText(children) {
  return Children.toArray(children)
    .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : ''))
    .join('')
}

export function Select({ className, children, value, onChange, disabled, id, name, 'aria-label': ariaLabel, align = 'left', ...props }) {
  const options = useMemo(
    () =>
      Children.toArray(children)
        .filter(isValidElement)
        .map((el) => ({
          value: String(el.props.value ?? ''),
          label: optionText(el.props.children) || String(el.props.value ?? ''),
          disabled: Boolean(el.props.disabled),
        })),
    [children],
  )

  const selected = options.find((o) => o.value === String(value ?? '')) || options[0]
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const listRef = useRef(null)
  // Closes on outside tap and on Escape (handled inside the hook).
  const ref = useClickOutside(open, () => setOpen(false))

  useEffect(() => {
    if (open && active >= 0) {
      listRef.current?.children?.[active]?.scrollIntoView({ block: 'nearest' })
    }
  }, [open, active])

  const pick = (opt) => {
    if (opt.disabled) return
    setOpen(false)
    setActive(-1)
    onChange?.({ target: { value: opt.value, name: name || id || '' } })
  }

  const onButtonKeyDown = (e) => {
    if (disabled) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const dir = e.key === 'ArrowDown' ? 1 : -1
      if (!open) {
        setOpen(true)
        setActive(options.findIndex((o) => o.value === selected?.value))
      } else {
        setActive((a) => {
          const next = (a < 0 ? options.findIndex((o) => o.value === selected?.value) : a) + dir
          return Math.max(0, Math.min(options.length - 1, next))
        })
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (open && active >= 0 && options[active]) pick(options[active])
      else setOpen((v) => !v)
    }
  }

  return (
    <div ref={ref} className={cn('relative w-full', className)} {...props}>
      <button
        type="button"
        id={id}
        name={name}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onButtonKeyDown}
        className={cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900',
          'focus:outline-none focus:ring-2 focus:ring-brand-500',
          'dark:border-ink-600 dark:bg-ink-800 dark:text-slate-100',
          disabled && 'cursor-not-allowed opacity-50',
        )}
      >
        <span className="min-w-0 truncate">{selected?.label ?? ''}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>

      {open && (
        <ul
          ref={listRef}
          role="listbox"
          aria-label={ariaLabel}
          className={cn(
            'absolute z-40 mt-2 max-h-72 min-w-full w-max max-w-[calc(100vw-2rem)] animate-pop overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg',
            'dark:border-ink-700 dark:bg-ink-850',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {options.map((opt, i) => {
            const isSelected = opt.value === selected?.value
            return (
              <li key={opt.value} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  disabled={opt.disabled}
                  onClick={() => pick(opt)}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    'flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                    isSelected
                      ? 'bg-brand-500/10 font-medium text-brand-700 dark:text-brand-400'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-ink-800',
                    i === active && !isSelected && 'bg-slate-100 dark:bg-ink-800',
                    opt.disabled && 'cursor-not-allowed opacity-50',
                  )}
                >
                  <span className="min-w-0 truncate">{opt.label}</span>
                  {isSelected && <Check className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" aria-hidden="true" />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
