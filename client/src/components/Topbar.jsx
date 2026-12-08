import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, ChevronDown, LogOut, Menu, Moon, Search, Settings, Sun, User } from 'lucide-react'
import { useTheme } from '../contexts/ThemeContext'
import { useAuth } from '../contexts/AuthContext'
import { useFilters } from '../contexts/FiltersContext'
import { useClickOutside } from '../hooks/useClickOutside'
import { DateFilter } from './DateFilter'
import { MarketplaceSelector } from './MarketplaceSelector'
import { notificationsService } from '../services/notifications'
import { Button } from './ui/Button'
import { cn, formatDate } from '../lib/utils'

export function Topbar({ onMenuClick }) {
  const { theme, toggleTheme } = useTheme()
  const { user, logout } = useAuth()
  const { currency, setCurrency } = useFilters()
  const [profileOpen, setProfileOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const notifRef = useClickOutside(notifOpen, () => setNotifOpen(false))
  const profileRef = useClickOutside(profileOpen, () => setProfileOpen(false))
  const [query, setQuery] = useState('')
  const navigate = useNavigate()
  const qc = useQueryClient()

  const notifications = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationsService.list({ limit: 10 }),
    enabled: Boolean(user),
    staleTime: 60_000,
  })
  const notifItems = notifications.data?.data || []
  const unreadCount = notifications.data?.meta?.unread ?? notifItems.filter((n) => !n.read).length
  const markAllRead = useMutation({
    mutationFn: () => notificationsService.markAllRead(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })

  const submitSearch = (e) => {
    e.preventDefault()
    if (query.trim()) navigate(`/books?search=${encodeURIComponent(query.trim())}`)
  }

  return (
    <header className="sticky top-0 z-30 flex h-[calc(4rem+env(safe-area-inset-top)+6px)] items-center gap-3 border-b border-slate-200 bg-white/90 px-4 pt-[calc(env(safe-area-inset-top)+6px)] backdrop-blur dark:border-ink-700 dark:bg-ink-900/90 lg:px-6">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenuClick} aria-label="Open menu">
        <Menu className="h-5 w-5" />
      </Button>

      <form onSubmit={submitSearch} className="relative hidden min-w-0 flex-1 max-w-md md:block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search books, keywords…"
          className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-ink-600 dark:bg-ink-800 dark:text-slate-100"
        />
      </form>

      <div className="ml-auto flex items-center gap-2">
        <div className="hidden xl:block">
          <MarketplaceSelector />
        </div>
        <div className="hidden lg:block">
          <DateFilter />
        </div>
        <select
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
          aria-label="Currency"
          className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm dark:border-ink-600 dark:bg-ink-800 dark:text-slate-100"
        >
          {['USD', 'GBP', 'EUR', 'CAD', 'AUD'].map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
          {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </Button>

        <div className="relative" ref={notifRef}>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setNotifOpen((v) => !v)
              setProfileOpen(false)
            }}
            aria-label="Notifications"
            className="relative"
          >
            <Bell className="h-5 w-5" />
            {unreadCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </Button>
          {notifOpen && (
            // On phones the bell is NOT at the far right (avatar + chevron sit
            // after it), so a w-80 (320px) panel anchored right-0 runs off the
            // left edge and its heading/text get clipped. A fixed full-width
            // panel fixed that, but it overlapped the top bar and the profile
            // avatar. So: keep it anchored below the header, but narrow it on
            // small screens to the space left of the bell (viewport minus
            // ~7rem for the avatar/chevron/padding on the right). From sm up
            // it is the usual 320px anchored dropdown.
            <div className="absolute right-0 mt-2 w-[calc(100vw-7rem)] animate-pop rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-ink-700 dark:bg-ink-850 sm:w-80">
              <div className="flex items-center justify-between px-3 py-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Notifications</p>
                {unreadCount > 0 && (
                  <button
                    onClick={() => markAllRead.mutate()}
                    className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
                  >
                    Mark all read
                  </button>
                )}
              </div>
              {notifications.isLoading ? (
                <p className="px-3 pb-3 text-sm text-slate-500 dark:text-slate-400">Loading…</p>
              ) : !notifItems.length ? (
                <p className="px-3 pb-3 text-sm text-slate-500 dark:text-slate-400">
                  No notifications yet. Alerts from imports, syncs and the AI Analyst will appear here.
                </p>
              ) : (
                <ul className="max-h-80 space-y-1 overflow-y-auto">
                  {notifItems.map((n) => (
                    <li
                      key={n._id || n.id}
                      className={cn('rounded-lg px-3 py-2 text-sm', n.read ? 'text-slate-500 dark:text-slate-400' : 'bg-brand-50 font-medium text-slate-900 dark:bg-brand-500/10 dark:text-slate-100')}
                    >
                      <p>{n.title}</p>
                      <p className="mt-0.5 text-xs font-normal text-slate-500 dark:text-slate-400">{n.message}</p>
                      <p className="mt-0.5 text-xs text-slate-400">{formatDate(n.createdAt)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="relative" ref={profileRef}>
          <button
            onClick={() => {
              setProfileOpen((v) => !v)
              setNotifOpen(false)
            }}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-ink-800"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-sm font-semibold text-white">
              {(user?.name || user?.email || 'W').charAt(0).toUpperCase()}
            </span>
            <span className="hidden max-w-32 truncate text-sm font-medium text-slate-700 dark:text-slate-200 md:block">
              {user?.name || user?.email || 'Account'}
            </span>
            <ChevronDown className={cn('h-4 w-4 text-slate-400 transition-transform', profileOpen && 'rotate-180')} />
          </button>
          {profileOpen && (
            <div className="absolute right-0 mt-2 w-56 animate-pop rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-ink-700 dark:bg-ink-850">
              <div className="px-3 py-2">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                  {user?.name || 'Account'}
                </p>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">{user?.email || ''}</p>
              </div>
              <button
                onClick={() => {
                  setProfileOpen(false)
                  navigate('/settings')
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-ink-800"
              >
                <Settings className="h-4 w-4" /> Settings
              </button>
              <button
                onClick={() => {
                  setProfileOpen(false)
                  navigate('/settings')
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-ink-800"
              >
                <User className="h-4 w-4" /> Profile
              </button>
              <button
                onClick={logout}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
