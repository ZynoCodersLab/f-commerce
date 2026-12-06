'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { PASSWORD_RESET_TTL_MINUTES, PasswordResetRequestSchema } from '@f-commerce/contracts';
import { AuthPageFrame } from '@/components/auth/auth-page-frame';
import { Button, Field, FormMessage, Input } from '@/components/ui/primitives';
import { useRequireAuth } from '@/lib/auth-guard';
import {
  GENERIC_RESET_ERROR_MESSAGE,
  PasswordResetApiError,
  requestPasswordReset,
} from '@/lib/password-reset-client';

function formatLinkLifetime(minutes: number): string {
  if (minutes === 60) return '1 hour';
  if (minutes % 60 === 0) return `${minutes / 60} hours`;
  return `${minutes} minutes`;
}

export default function ForgotPasswordPage() {
  const ready = useRequireAuth({ requireAuth: false, redirectAuthenticated: false });
  const [email, setEmail] = useState('');
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const emailRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = PasswordResetRequestSchema.safeParse({ email });
    if (!parsed.success) {
      const issue = parsed.error.issues[0]?.message ?? 'Enter a valid email address';
      setFieldError(issue);
      setError(null);
      emailRef.current?.focus();
      return;
    }

    const displayEmail = email.trim();
    setIsLoading(true);
    setFieldError(null);
    setError(null);

    try {
      await requestPasswordReset(parsed.data.email);
      setSubmittedEmail(displayEmail);
    } catch (err) {
      if (err instanceof PasswordResetApiError) {
        if (err.code === 'VALIDATION_ERROR') {
          setFieldError(err.fields.email ?? err.message);
          emailRef.current?.focus();
          return;
        }
        setError(err.message);
        return;
      }
      setError(GENERIC_RESET_ERROR_MESSAGE);
    } finally {
      setIsLoading(false);
    }
  };

  if (!ready) {
    return <div className="flex min-h-screen items-center justify-center bg-canvas p-4" />;
  }

  const lifetimeLabel = formatLinkLifetime(PASSWORD_RESET_TTL_MINUTES);

  return (
    <AuthPageFrame footer="Single use links expire automatically to keep your seller account safe.">
      {submittedEmail !== null ? (
        <div>
          <h1 className="text-2xl font-semibold text-ink">Check your email</h1>
          <p className="mt-2 text-sm leading-relaxed text-body">
            If an account exists for{' '}
            <span className="break-all font-semibold text-ink">{submittedEmail}</span>, we sent a
            link to reset the password. The link works for {lifetimeLabel}.
          </p>

          <p className="mt-6 border-t border-border pt-5 text-center text-sm text-body">
            <Link
              className="inline-flex min-h-11 items-center rounded-md px-2 font-semibold text-sky-strong underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              href="/login"
            >
              Back to sign in
            </Link>
          </p>
        </div>
      ) : (
        <div>
          <div className="mb-6">
            <h1 className="text-2xl font-semibold text-ink">Reset your password</h1>
            <p className="mt-1.5 text-sm leading-relaxed text-body">
              Enter your account email and we will send you a single use reset link.
            </p>
          </div>

          {error && (
            <div className="mb-5 rounded-md border border-danger/40 bg-danger-soft/40 px-3.5 py-2.5">
              <FormMessage id="forgot-password-error">{error}</FormMessage>
            </div>
          )}

          <form className="space-y-5" noValidate onSubmit={handleSubmit}>
            <Field error={fieldError ?? undefined} htmlFor="reset-email" label="Email">
              <Input
                ref={emailRef}
                autoCapitalize="none"
                autoComplete="email"
                enterKeyHint="send"
                id="reset-email"
                name="email"
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (fieldError) setFieldError(null);
                }}
                placeholder="you@example.com"
                required
                spellCheck={false}
                type="email"
                value={email}
              />
            </Field>

            <Button className="w-full" disabled={isLoading} type="submit">
              {isLoading ? 'Sending...' : 'Send reset link'}
            </Button>
          </form>

          <p className="mt-6 border-t border-border pt-5 text-center text-sm text-body">
            <Link
              className="inline-flex min-h-11 items-center rounded-md px-2 font-semibold text-sky-strong underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              href="/login"
            >
              Back to sign in
            </Link>
          </p>
        </div>
      )}
    </AuthPageFrame>
  );
}
