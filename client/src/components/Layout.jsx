import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { BottomNav } from './BottomNav'
import { DateFilter } from './DateFilter'
import { MarketplaceSelector } from './MarketplaceSelector'
import { cn } from '../lib/utils'

export function Layout() {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 dark:bg-ink-950 dark:text-slate-100">
      <Sidebar
        collapsed={collapsed}
        onToggle={() => setCollapsed((v) => !v)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className={cn('transition-all duration-200', collapsed ? 'lg:pl-16' : 'lg:pl-64')}>
        <Topbar onMenuClick={() => setMobileOpen(true)} />
        {/* Mobile filter row */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-ink-700 dark:bg-ink-900 lg:hidden">
          <MarketplaceSelector />
          <DateFilter />
        </div>
        <main className="mx-auto w-full max-w-7xl px-4 pb-24 pt-6 lg:px-8 lg:pb-6">
          <div key={location.pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
      <BottomNav />
    </div>
  )
}
