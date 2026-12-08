import { NavLink } from 'react-router-dom'
import {
  BarChart3,
  BookOpen,
  Bot,
  ChevronLeft,
  ChevronRight,
  Globe,
  KeyRound,
  LayoutDashboard,
  LineChart,
  Megaphone,
  Search,
  Settings,
  Sparkles,
  Upload,
  Wallet,
  Zap,
} from 'lucide-react'
import { cn } from '../lib/utils'

const NAV_SECTIONS = [
  {
    label: 'Overview',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/sales', label: 'Sales', icon: BarChart3 },
      { to: '/finance', label: 'Finance', icon: Wallet },
    ],
  },
  {
    label: 'Growth',
    items: [
      { to: '/advertising', label: 'Advertising', icon: Megaphone },
      { to: '/trends', label: 'Trends', icon: LineChart },
      { to: '/keywords', label: 'Keywords', icon: KeyRound },
      { to: '/research', label: 'Research', icon: Search },
      { to: '/competitors', label: 'Competitors', icon: Globe },
    ],
  },
  {
    label: 'Catalog',
    items: [
      { to: '/books', label: 'Books', icon: BookOpen },
      { to: '/imports', label: 'Imports', icon: Upload },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { to: '/ai-analyst', label: 'AI Analyst', icon: Sparkles },
      { to: '/automation', label: 'Automation', icon: Zap },
    ],
  },
]

export function Sidebar({ collapsed, onToggle, mobileOpen, onCloseMobile }) {
  return (
    <>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={onCloseMobile} aria-hidden="true" />
      )}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-slate-200 bg-white transition-all duration-200',
          'dark:border-ink-700 dark:bg-ink-900',
          collapsed ? 'w-16' : 'w-64',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        )}
      >
        <div className="flex h-[calc(4rem+env(safe-area-inset-top)+6px)] shrink-0 items-center gap-2 border-b border-slate-200 px-4 pt-[calc(env(safe-area-inset-top)+6px)] dark:border-ink-700">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white">
            <Bot className="h-5 w-5" />
          </span>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900 dark:text-white">KDP Intelligence</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Amazon KDP Analytics</p>
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          {NAV_SECTIONS.map((section) => (
            <div key={section.label} className="mb-5">
              {!collapsed && (
                <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {section.label}
                </p>
              )}
              <ul className="space-y-1">
                {section.items.map(({ to, label, icon: Icon }) => (
                  <li key={to}>
                    <NavLink
                      to={to}
                      onClick={onCloseMobile}
                      title={collapsed ? label : undefined}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                          isActive
                            ? 'bg-brand-500/10 text-brand-700 dark:text-brand-400'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-ink-800 dark:hover:text-slate-100',
                          collapsed && 'justify-center px-0',
                        )
                      }
                    >
                      <Icon className="h-5 w-5 shrink-0" />
                      {!collapsed && label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-200 p-3 dark:border-ink-700">
          <NavLink
            to="/settings"
            onClick={onCloseMobile}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-brand-500/10 text-brand-700 dark:text-brand-400'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-ink-800',
                collapsed && 'justify-center px-0',
              )
            }
          >
            <Settings className="h-5 w-5 shrink-0" />
            {!collapsed && 'Settings'}
          </NavLink>
          <button
            onClick={onToggle}
            className="mt-1 hidden w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-ink-800 lg:flex"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            {!collapsed && 'Collapse'}
          </button>
        </div>
      </aside>
    </>
  )
}
