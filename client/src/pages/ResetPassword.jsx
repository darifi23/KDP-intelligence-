import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Bot } from 'lucide-react'
import { authService } from '../services/auth'
import { Button } from '../components/ui/Button'
import { Input, Label } from '../components/ui/Input'

const schema = z
  .object({
    token: z.string().min(1, 'Paste the reset token from your reset link.'),
    newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
    confirmPassword: z.string().min(1, 'Please confirm your new password.'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  })

// Reset-password page (route /reset-password, wired in App.jsx by the
// coordinator). The token comes from the ?token= query param of the reset
// link; it can also be pasted manually. No email provider is configured,
// so in development the reset link is returned by POST /auth/forgot-password
// (dev-only) instead of emailed.
export default function ResetPassword() {
  const [params] = useSearchParams()
  const [serverError, setServerError] = useState('')
  const [done, setDone] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { token: params.get('token') || '' },
  })

  const onSubmit = async (values) => {
    setServerError('')
    try {
      await authService.resetPassword({ token: values.token.trim(), newPassword: values.newPassword })
      setDone(true)
    } catch (err) {
      setServerError(err.message || 'Password reset failed. The link may be invalid or expired — request a new one.')
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-ink-950">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Bot className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-white">Reset your password</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {done ? 'Your password has been reset.' : 'Enter the token from your reset link and choose a new password.'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-card dark:border-ink-700 dark:bg-ink-850">
          {done ? (
            <div className="space-y-4 text-center">
              <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700 dark:bg-green-500/10 dark:text-green-300">
                Password reset successful. You can now sign in with your new password.
              </p>
              <Link to="/login">
                <Button className="w-full" size="lg">
                  Back to sign in
                </Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div>
                <Label htmlFor="token">Reset token</Label>
                <Input id="token" autoComplete="off" placeholder="Paste the token from your reset link" {...register('token')} />
                {errors.token && <p className="mt-1 text-sm text-red-600">{errors.token.message}</p>}
              </div>
              <div>
                <Label htmlFor="newPassword">New password</Label>
                <Input id="newPassword" type="password" autoComplete="new-password" {...register('newPassword')} />
                {errors.newPassword && <p className="mt-1 text-sm text-red-600">{errors.newPassword.message}</p>}
              </div>
              <div>
                <Label htmlFor="confirmPassword">Confirm new password</Label>
                <Input id="confirmPassword" type="password" autoComplete="new-password" {...register('confirmPassword')} />
                {errors.confirmPassword && <p className="mt-1 text-sm text-red-600">{errors.confirmPassword.message}</p>}
              </div>
              {serverError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
                  {serverError}
                </p>
              )}
              <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
                {isSubmitting ? 'Resetting…' : 'Reset password'}
              </Button>
            </form>
          )}
          <p className="mt-4 text-center text-sm text-slate-500 dark:text-slate-400">
            Remembered it?{' '}
            <Link to="/login" className="font-medium text-brand-600 hover:underline dark:text-brand-400">
              Back to sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
