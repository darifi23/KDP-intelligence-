import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import {
  BarChart3,
  BookOpen,
  Globe,
  KeyRound,
  LayoutDashboard,
  LineChart,
  Megaphone,
  MoreHorizontal,
  Search,
  Settings,
  Sparkles,
  Upload,
  Wallet,
  X,
  Zap,
} from 'lucide-react'
import { cn } from '../lib/utils'

const PRIMARY = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/sales', label: 'Sales', icon: BarChart3 },
  { to: '/imports', label: 'Imports', icon: Upload },
  { to: '/books', label: 'Books', icon: BookOpen },
]

const MORE = [
  { to: '/advertising', label: 'Advertising', icon: Megaphone },
  { to: '/trends', label: 'Trends', icon: LineChart },
  { to: '/keywords', label: 'Keywords', icon: KeyRound },
  { to: '/research', label: 'Research', icon: Search },
  { to: '/competitors', label: 'Competitors', icon: Globe },
  { to: '/finance', label: 'Finance', icon: Wallet },
  { to: '/ai-analyst', label: 'AI Analyst', icon: Sparkles },
  { to: '/automation', label: 'Automation', icon: Zap },
  { to: '/settings', label: 'Settings', icon: Settings },
]

function itemClasses(isActive) {
  return cn(
    'flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium transition-colors',
    isActive ? 'text-brand-600 dark:text-brand-400' : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100',
  )
}

// Thumb-friendly bottom navigation, phones only. Tablets and desktop keep
// the sidebar and hamburger exactly as they are.
export function BottomNav() {
  const [moreOpen, setMoreOpen] = useState(false)

  return (
    <>
      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-ink-700 dark:bg-ink-900/95 lg:hidden"
        aria-label="Primary"
      >
        {PRIMARY.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => itemClasses(isActive)}>
            <Icon className="h-5 w-5" />
            {label}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          aria-label="More sections"
        >
          <MoreHorizontal className="h-5 w-5" />
          More
        </button>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-label="More sections">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMoreOpen(false)} aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-0 animate-pop rounded-t-2xl border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-xl dark:border-ink-700 dark:bg-ink-900">
            <div className="flex items-center justify-between px-4 pb-1 pt-3">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">More</p>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-ink-800"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="max-h-[60vh] overflow-y-auto px-2 pb-3">
              {MORE.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    onClick={() => setMoreOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-brand-500/10 text-brand-700 dark:text-brand-400'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-900 dark:text-slate-300 dark:hover:bg-ink-800',
                      )
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  )
}
