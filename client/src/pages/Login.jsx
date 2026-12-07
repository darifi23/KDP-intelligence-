import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Bot } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { Button } from '../components/ui/Button'
import { Input, Label } from '../components/ui/Input'

const schema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
})

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [serverError, setServerError] = useState('')
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema) })

  // Brave/Chrome autofill can fill the visible inputs without firing
  // React's onChange, leaving react-hook-form's state empty — the form
  // then fails validation with "Required" even though the fields look
  // filled. Sync the real DOM values into the form before validating.
  const onFormSubmit = (e) => {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    for (const [key, value] of Object.entries(data)) setValue(key, value, { shouldValidate: false })
    handleSubmit(onSubmit)()
  }

  const onSubmit = async (values) => {
    setServerError('')
    try {
      await login(values)
      navigate(location.state?.from?.pathname || '/dashboard', { replace: true })
    } catch (err) {
      setServerError(err.message || 'Sign in failed. Check your email and password.')
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-ink-950">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Bot className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">KDP Intelligence</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Sign in to your publisher dashboard</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-card dark:border-ink-700 dark:bg-ink-850">
          <form onSubmit={onFormSubmit} className="space-y-4" noValidate>
            <div>
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" autoComplete="email" placeholder="you@example.com" {...register('email')} />
              {errors.email && <p className="mt-1 text-sm text-red-600">{errors.email.message}</p>}
            </div>
            <div>
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" autoComplete="current-password" {...register('password')} />
              {errors.password && <p className="mt-1 text-sm text-red-600">{errors.password.message}</p>}
            </div>
            {serverError && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
                {serverError}
              </p>
            )}
            <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
              {isSubmitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-slate-500 dark:text-slate-400">
            <Link to="/reset-password" className="font-medium text-brand-600 hover:underline dark:text-brand-400">
              Forgot your password?
            </Link>
          </p>
          <p className="mt-4 text-center text-sm text-slate-500 dark:text-slate-400">
            Don’t have an account?{' '}
            <Link to="/register" className="font-medium text-brand-600 hover:underline dark:text-brand-400">
              Create one
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
