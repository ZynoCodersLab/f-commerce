'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Link2Off } from 'lucide-react';
import {
  NewPasswordSchema,
  PASSWORD_RESET_TTL_MINUTES,
  PasswordResetTokenSchema,
} from '@f-commerce/contracts';
import { AuthPageFrame } from '@/components/auth/auth-page-frame';
import { Button, Field, FormMessage, Input } from '@/components/ui/primitives';
import { clearAuth } from '@/lib/auth-client';
import { useRequireAuth } from '@/lib/auth-guard';
import {
  GENERIC_RESET_ERROR_MESSAGE,
  PasswordResetApiError,
  confirmPasswordReset,
  verifyPasswordResetToken,
} from '@/lib/password-reset-client';

type ViewState = 'checking' | 'ready' | 'invalid' | 'error';

function formatLinkLifetime(minutes: number): string {
  if (minutes === 60) return '1 hour';
  if (minutes % 60 === 0) return `${minutes / 60} hours`;
  return `${minutes} minutes`;
}

export default function ResetPasswordPage() {
  const ready = useRequireAuth({ requireAuth: false, redirectAuthenticated: false });
  const router = useRouter();

  // Guard fragment reading so React Strict Mode double effects never wipe the
  // captured token after history.replaceState clears window.location.hash.
  const hasReadHashRef = useRef(false);
  const tokenRef = useRef<string | null>(null);
  const verifyPromiseRef = useRef<Promise<{ email: string; expiresAt: string }> | null>(null);

  const [view, setView] = useState<ViewState>('checking');
  const [accountEmail, setAccountEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const passwordInputRef = useRef<HTMLInputElement>(null);
  const readyHeadingRef = useRef<HTMLHeadingElement>(null);
  const invalidHeadingRef = useRef<HTMLHeadingElement>(null);
  const errorHeadingRef = useRef<HTMLHeadingElement>(null);
  const formAlertRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ready) return;

    if (!hasReadHashRef.current) {
      hasReadHashRef.current = true;
      const rawHash = window.location.hash;
      const candidate = rawHash.startsWith('#') ? rawHash.slice(1).trim() : '';
      tokenRef.current = candidate || null;
      if (rawHash) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`,
        );
      }
    }

    const token = tokenRef.current;
    if (!token || !PasswordResetTokenSchema.safeParse(token).success) {
      tokenRef.current = null;
      setView('invalid');
      return;
    }

    let cancelled = false;
    const promise = (verifyPromiseRef.current ??= verifyPasswordResetToken(token));

    promise
      .then((data) => {
        if (cancelled) return;
        setAccountEmail(data.email);
        setView('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        verifyPromiseRef.current = null;
        if (err instanceof PasswordResetApiError && err.code === 'RESET_LINK_INVALID') {
          tokenRef.current = null;
          setView('invalid');
          return;
        }
        setFormError(
          err instanceof PasswordResetApiError ? err.message : GENERIC_RESET_ERROR_MESSAGE,
        );
        setView('error');
      });

    return () => {
      cancelled = true;
    };
  }, [ready]);

  useEffect(() => {
    if (!ready || view === 'checking') return;
    if (view === 'ready') {
      readyHeadingRef.current?.focus();
    } else if (view === 'invalid') {
      invalidHeadingRef.current?.focus();
    } else if (view === 'error') {
      errorHeadingRef.current?.focus();
    }
  }, [ready, view]);

  useEffect(() => {
    if (view === 'ready' && formError !== null) {
      formAlertRef.current?.focus();
    }
  }, [view, formError]);

  const handleRetryVerify = () => {
    const token = tokenRef.current;
    if (!token) {
      setView('invalid');
      return;
    }
    setFormError(null);
    setView('checking');
    const promise = verifyPasswordResetToken(token);
    verifyPromiseRef.current = promise;
    promise
      .then((data) => {
        setAccountEmail(data.email);
        setView('ready');
      })
      .catch((err: unknown) => {
        verifyPromiseRef.current = null;
        if (err instanceof PasswordResetApiError && err.code === 'RESET_LINK_INVALID') {
          tokenRef.current = null;
          setView('invalid');
          return;
        }
        setFormError(
          err instanceof PasswordResetApiError ? err.message : GENERIC_RESET_ERROR_MESSAGE,
        );
        setView('error');
      });
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = NewPasswordSchema.safeParse(password);
    if (!parsed.success) {
      setPasswordError(parsed.error.issues[0]?.message ?? 'Enter a valid password');
      setFormError(null);
      passwordInputRef.current?.focus();
      return;
    }

    const token = tokenRef.current;
    if (!token) {
      setView('invalid');
      return;
    }

    setIsSaving(true);
    setPasswordError(null);
    setFormError(null);

    try {
      await confirmPasswordReset(token, parsed.data);
      tokenRef.current = null;
      clearAuth();
      router.replace('/login?reset=success');
    } catch (err) {
      if (err instanceof PasswordResetApiError) {
        if (err.code === 'VALIDATION_ERROR') {
          setPasswordError(err.fields.password ?? err.message);
          passwordInputRef.current?.focus();
          return;
        }
        if (err.code === 'RESET_LINK_INVALID') {
          tokenRef.current = null;
          setView('invalid');
          return;
        }
        setFormError(err.message);
        return;
      }
      setFormError(GENERIC_RESET_ERROR_MESSAGE);
    } finally {
      setIsSaving(false);
    }
  };

  if (!ready) {
    return <div className="flex min-h-screen items-center justify-center bg-canvas p-4" />;
  }

  const lifetimeLabel = formatLinkLifetime(PASSWORD_RESET_TTL_MINUTES);

  return (
    <AuthPageFrame footer="Saving a new password signs out every other device on this account.">
      {view === 'checking' && (
        <div
          aria-live="polite"
          className="flex flex-col items-center gap-3 py-6 text-center"
          role="status"
        >
          <span
            aria-hidden="true"
            className="inline-block size-5 animate-spin rounded-full border-2 border-sky/30 border-t-sky"
          />
          <h1 className="text-lg font-semibold text-ink">Checking your link...</h1>
        </div>
      )}

      {view === 'invalid' && (
        <div>
          <div className="mb-4 inline-flex size-11 items-center justify-center rounded-md bg-surface-muted text-muted">
            <Link2Off aria-hidden="true" size={20} />
          </div>
          <h1
            ref={invalidHeadingRef}
            className="text-2xl font-semibold text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            tabIndex={-1}
          >
            This link is no longer valid
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-body">
            Reset links work once and expire after {lifetimeLabel}.
          </p>
          <div className="mt-6">
            <Link
              className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-sky px-4 text-sm font-semibold text-on-sky transition-colors hover:bg-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              href="/forgot-password"
            >
              Request a new link
            </Link>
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
      )}

      {view === 'error' && (
        <div>
          <h1
            ref={errorHeadingRef}
            className="text-2xl font-semibold text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
            tabIndex={-1}
          >
            Could not check your link
          </h1>
          {formError && (
            <div className="mt-4 rounded-md border border-danger/40 bg-surface px-3.5 py-2.5">
              <FormMessage id="reset-verify-error">{formError}</FormMessage>
            </div>
          )}
          <div className="mt-6">
            <Button className="w-full" onClick={handleRetryVerify} type="button">
              Try again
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
      )}

      {view === 'ready' && (
        <div>
          <div className="mb-6">
            <h1
              ref={readyHeadingRef}
              className="text-2xl font-semibold text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              tabIndex={-1}
            >
              Choose a new password
            </h1>
            <p className="mt-1.5 break-all text-sm text-body">for {accountEmail}</p>
          </div>

          {formError && (
            <div
              ref={formAlertRef}
              className="mb-5 rounded-md border border-danger/40 bg-surface px-3.5 py-2.5 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              tabIndex={-1}
            >
              <FormMessage id="reset-password-error">{formError}</FormMessage>
            </div>
          )}

          <form className="space-y-5" noValidate onSubmit={handleSubmit}>
            <Field
              description="8 to 128 characters"
              error={passwordError ?? undefined}
              htmlFor="new-password"
              label="New password"
            >
              <div className="relative">
                <Input
                  ref={passwordInputRef}
                  autoComplete="new-password"
                  className="pr-12"
                  enterKeyHint="done"
                  id="new-password"
                  minLength={8}
                  name="password"
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (passwordError) setPasswordError(null);
                  }}
                  placeholder="Enter a new password"
                  required
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                />
                <button
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 inline-flex min-h-11 min-w-11 items-center justify-center rounded-r-md text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky"
                  onClick={() => setShowPassword((prev) => !prev)}
                  type="button"
                >
                  {showPassword ? (
                    <EyeOff aria-hidden="true" size={16} />
                  ) : (
                    <Eye aria-hidden="true" size={16} />
                  )}
                </button>
              </div>
            </Field>

            <Button className="w-full" disabled={isSaving} type="submit">
              {isSaving ? 'Saving...' : 'Save new password'}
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
