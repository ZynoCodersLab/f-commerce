'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MailCheck } from 'lucide-react';
import { PASSWORD_RESET_TTL_MINUTES, PasswordResetRequestSchema } from '@f-commerce/contracts';
import { AuthPageFrame } from '@/components/auth/auth-page-frame';
import { Button, Field, FormMessage, Input } from '@/components/ui/primitives';
import { useRequireAuth } from '@/lib/auth-guard';
import {
  GENERIC_RESET_ERROR_MESSAGE,
  PasswordResetApiError,
  requestPasswordReset,
} from '@/lib/password-reset-client';

const RESEND_COOLDOWN_SECONDS = 60;

function formatLinkLifetime(minutes: number): string {
  if (minutes === 60) return '1 hour';
  if (minutes % 60 === 0) return `${minutes / 60} hours`;
  return `${minutes} minutes`;
}

export default function ForgotPasswordPage() {
  const ready = useRequireAuth({ requireAuth: false, redirectAuthenticated: false });
  const [email, setEmail] = useState('');
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [requestEmail, setRequestEmail] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const emailRef = useRef<HTMLInputElement>(null);
  const formAlertRef = useRef<HTMLDivElement>(null);
  const sentHeadingRef = useRef<HTMLHeadingElement>(null);
  const resendAlertRef = useRef<HTMLDivElement>(null);

  const startCooldown = (): void => {
    setCooldownUntil(Date.now() + RESEND_COOLDOWN_SECONDS * 1000);
    setSecondsLeft(RESEND_COOLDOWN_SECONDS);
  };

  useEffect(() => {
    if (cooldownUntil === null) return;

    const tick = (): void => {
      const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        setCooldownUntil(null);
      }
    };

    const timer = window.setInterval(tick, 250);
    return () => {
      window.clearInterval(timer);
    };
  }, [cooldownUntil]);

  useEffect(() => {
    if (submittedEmail !== null) {
      sentHeadingRef.current?.focus();
    }
  }, [submittedEmail]);

  useEffect(() => {
    if (error !== null) {
      formAlertRef.current?.focus();
    }
  }, [error]);

  useEffect(() => {
    if (resendError !== null) {
      resendAlertRef.current?.focus();
    }
  }, [resendError]);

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
      setRequestEmail(parsed.data.email);
      setSubmittedEmail(displayEmail);
      setResendError(null);
      setResendNotice(null);
      startCooldown();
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

  const handleResend = async () => {
    if (!requestEmail || isResending || secondsLeft > 0) return;

    setIsResending(true);
    setResendError(null);
    setResendNotice(null);

    try {
      await requestPasswordReset(requestEmail);
      startCooldown();
      setResendNotice('If an account exists for this email, we sent another link.');
    } catch (err) {
      setResendError(
        err instanceof PasswordResetApiError ? err.message : GENERIC_RESET_ERROR_MESSAGE,
      );
    } finally {
      setIsResending(false);
    }
  };

  if (!ready) {
    return <div className="flex min-h-screen items-center justify-center bg-canvas p-4" />;
  }

  const lifetimeLabel = formatLinkLifetime(PASSWORD_RESET_TTL_MINUTES);
  const resendLabel = isResending
    ? 'Sending...'
    : secondsLeft > 0
      ? `Send again in ${secondsLeft}s`
      : 'Send again';

  return (
    <AuthPageFrame footer="Single use links expire automatically to keep your seller account safe.">
      {submittedEmail !== null ? (
        <div>
          <div className="mb-4 inline-flex size-11 items-center justify-center rounded-md bg-sky-soft text-sky-strong">
            <MailCheck aria-hidden="true" size={20} />
          </div>
          <h1
            ref={sentHeadingRef}
            className="text-2xl font-semibold text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            tabIndex={-1}
          >
            Check your email
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-body">
            If an account exists for{' '}
            <span className="break-all font-semibold text-ink">{submittedEmail}</span>, we sent a
            link to reset the password. The link works for {lifetimeLabel}.
          </p>

          {resendError && (
            <div
              ref={resendAlertRef}
              className="mt-5 rounded-md border border-danger/40 bg-surface px-3.5 py-2.5 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              tabIndex={-1}
            >
              <FormMessage id="forgot-password-resend-error">{resendError}</FormMessage>
            </div>
          )}

          {resendNotice && (
            <p
              aria-live="polite"
              className="mt-4 rounded-md border border-success/30 bg-success-soft px-3.5 py-2.5 text-sm text-success"
              role="status"
            >
              {resendNotice}
            </p>
          )}

          <div className="mt-6">
            <Button
              className="w-full tabular-nums"
              disabled={isResending || secondsLeft > 0}
              onClick={handleResend}
              type="button"
              variant="secondary"
            >
              {resendLabel}
            </Button>
          </div>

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
              Enter your account email and we will send you a single use link to choose a new
              password.
            </p>
          </div>

          {error && (
            <div
              ref={formAlertRef}
              className="mb-5 rounded-md border border-danger/40 bg-surface px-3.5 py-2.5 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              tabIndex={-1}
            >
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
