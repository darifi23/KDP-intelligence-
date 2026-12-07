import { useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useTheme } from '../contexts/ThemeContext'
import { useFilters } from '../contexts/FiltersContext'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card'
import { Select } from '../components/ui/Select'
import { Label } from '../components/ui/Input'

export default function Settings() {
  const { user, logout } = useAuth()
  const { theme, setTheme } = useTheme()
  const { currency, setCurrency, marketplace, setMarketplace } = useFilters()
  const [saved, setSaved] = useState('')

  const save = () => {
    // Preferences are applied immediately via context and persisted by the
    // contexts themselves (theme in localStorage); this confirms the action.
    setSaved('Preferences saved.')
    setTimeout(() => setSaved(''), 3000)
  }

  return (
    <div>
      <h1 className="page-title">Settings</h1>
      <p className="page-subtitle">Account and display preferences for your workspace.</p>

      <div className="mt-6 grid max-w-3xl gap-6">
        <Card>
          <CardHeader><CardTitle>Profile</CardTitle></CardHeader>
          <CardContent>
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between border-b border-slate-100 pb-2 dark:border-ink-800">
                <dt className="text-slate-500">Name</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{user?.name || '—'}</dd>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-2 dark:border-ink-800">
                <dt className="text-slate-500">Email</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{user?.email || '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Account</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{user?.plan || 'Free'}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Preferences</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="theme">Appearance</Label>
              <Select id="theme" value={theme} onChange={(e) => setTheme(e.target.value)}>
                <option value="dark">Dark (default)</option>
                <option value="light">Light</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="currency">Default currency</Label>
              <Select id="currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {['USD', 'GBP', 'EUR', 'CAD', 'AUD'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="marketplace">Default marketplace</Label>
              <Select id="marketplace" value={marketplace} onChange={(e) => setMarketplace(e.target.value)}>
                <option value="all">All Marketplaces</option>
                <option value="amazon.com">Amazon.com (US)</option>
                <option value="amazon.co.uk">Amazon.co.uk (UK)</option>
                <option value="amazon.de">Amazon.de (DE)</option>
                <option value="amazon.ca">Amazon.ca (CA)</option>
                <option value="amazon.com.au">Amazon.com.au (AU)</option>
              </Select>
            </div>
            {saved && <p className="text-sm text-brand-600 dark:text-brand-400">{saved}</p>}
            <div className="flex gap-2">
              <Button onClick={save}>Save preferences</Button>
              <Button variant="outline" onClick={logout}>Sign out</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
