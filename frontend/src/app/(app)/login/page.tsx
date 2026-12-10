'use client';

import { Suspense, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { LoginSchema, NAME_MAX_LENGTH, RegisterSchema } from '@f-commerce/contracts';
import { Alert, Button, Card, Field, FormMessage, Input } from '@/components/ui/primitives';
import { ThemeToggle } from '@/components/theme/theme';
import { apiFetch, setAuth } from '@/lib/auth-client';
import { useRequireAuth } from '@/lib/auth-guard';

type AuthFieldName = 'businessName' | 'name' | 'email' | 'password';
type FieldErrorMap = Partial<Record<AuthFieldName, string>>;

const REGISTER_FIELD_ORDER: readonly AuthFieldName[] = [
  'businessName',
  'name',
  'email',
  'password',
];
const LOGIN_FIELD_ORDER: readonly AuthFieldName[] = ['email', 'password'];

/**
 * Ask the API where this member belongs after signing in. A completed business
 * goes straight to the order desk; an unfinished one goes to the wizard.
 *
 * Falls back to the wizard when the profile cannot be read, so a failed check
 * never hides onboarding from someone who has not finished it.
 */
async function landingPath(): Promise<'/dashboard' | '/onboarding'> {
  try {
    const res = await apiFetch('/api/business/me', { method: 'GET' });
    // A 403 with `error: "Onboarding required"` is the normal unfinished
    // case; any other failure also opens the wizard, which resolves the truth
    // for itself.
    if (!res.ok) return '/onboarding';

    const payload: unknown = await res.json();
    const data = (payload as { data?: { onboardingComplete?: unknown } }).data;
    return data?.onboardingComplete === true ? '/dashboard' : '/onboarding';
  } catch {
    return '/onboarding';
  }
}

async function readJsonSafe(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await res.json();
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function readNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function readRootDetailMessages(details: unknown): string[] {
  if (typeof details !== 'object' || details === null) return [];
  const rootErrors = (details as { _errors?: unknown })._errors;
  if (!Array.isArray(rootErrors)) return [];
  const messages: string[] = [];
  for (const entry of rootErrors) {
    const msg = readNonEmptyString(entry);
    if (msg && !messages.includes(msg)) {
      messages.push(msg);
    }
  }
  return messages;
}

const LOGIN_PLACEHOLDER = (
  <div className="flex min-h-screen items-center justify-center bg-canvas p-4" />
);

function LoginPageContent() {
  // Authenticated users shouldn't see the sign-in / register form.
  // Note: all hooks below must stay unconditional so hook order is stable
  // across the ready/not-ready renders.
  const ready = useRequireAuth({ requireAuth: false, redirectTo: landingPath });
  const searchParams = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [name, setName] = useState('');
  const [isRegistering, setIsRegistering] = useState(() => searchParams.get('mode') === 'register');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});

  const businessNameRef = useRef<HTMLInputElement>(null);
  const ownerNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const focusFirstInvalid = (errors: FieldErrorMap, order: readonly AuthFieldName[]): void => {
    const refs: Record<AuthFieldName, React.RefObject<HTMLInputElement | null>> = {
      businessName: businessNameRef,
      name: ownerNameRef,
      email: emailRef,
      password: passwordRef,
    };
    for (const key of order) {
      if (errors[key]) {
        refs[key].current?.focus();
        return;
      }
    }
  };

  const clearFieldError = (field: AuthFieldName): void => {
    setFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleToggleMode = (): void => {
    setIsRegistering((prev) => !prev);
    setFieldErrors({});
    setError(null);
    setPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeOrder = isRegistering ? REGISTER_FIELD_ORDER : LOGIN_FIELD_ORDER;
    const activeFields = new Set<string>(activeOrder);

    const parsed = isRegistering
      ? RegisterSchema.safeParse({ email, password, name, businessName })
      : LoginSchema.safeParse({ email, password });

    if (!parsed.success) {
      const nextFieldErrors: FieldErrorMap = {};
      const rootMessages: string[] = [];

      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? String(issue.path[0]) : null;
        if (key && activeFields.has(key)) {
          const fieldKey = key as AuthFieldName;
          if (!(fieldKey in nextFieldErrors)) {
            nextFieldErrors[fieldKey] = issue.message;
          }
        } else if (issue.message && !rootMessages.includes(issue.message)) {
          rootMessages.push(issue.message);
        }
      }

      setFieldErrors(nextFieldErrors);
      setError(rootMessages.length > 0 ? rootMessages.join(' ') : null);
      focusFirstInvalid(nextFieldErrors, activeOrder);
      return;
    }

    setIsLoading(true);
    setFieldErrors({});
    setError(null);

    try {
      const endpoint = isRegistering ? '/api/auth/register' : '/api/auth/login';
      const body = parsed.data;

      const res = await apiFetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = await readJsonSafe(res);

      if (!res.ok) {
        const serverMessage = readNonEmptyString(data?.message);
        const serverError = readNonEmptyString(data?.error);

        if (res.status === 400 && data && typeof data.fields === 'object' && data.fields !== null) {
          const rawFields = data.fields as Record<string, unknown>;
          const mappedFieldErrors: FieldErrorMap = {};
          const unmappedMessages: string[] = [];
          const allFieldValues = new Set<string>();

          for (const [key, rawValue] of Object.entries(rawFields)) {
            const msg = readNonEmptyString(rawValue);
            if (!msg) continue;
            allFieldValues.add(msg);
            if (activeFields.has(key)) {
              mappedFieldErrors[key as AuthFieldName] = msg;
            } else if (!unmappedMessages.includes(msg)) {
              unmappedMessages.push(msg);
            }
          }

          const topMessages: string[] = [];
          const pushTopMessage = (msg: string | null): void => {
            if (msg && !topMessages.includes(msg)) {
              topMessages.push(msg);
            }
          };

          if (serverMessage && !allFieldValues.has(serverMessage)) {
            pushTopMessage(serverMessage);
          }
          for (const rootMessage of readRootDetailMessages(data.details)) {
            if (!allFieldValues.has(rootMessage)) {
              pushTopMessage(rootMessage);
            }
          }
          for (const unmappedMessage of unmappedMessages) {
            pushTopMessage(unmappedMessage);
          }

          if (Object.keys(mappedFieldErrors).length > 0) {
            setFieldErrors(mappedFieldErrors);
            setError(topMessages.length > 0 ? topMessages.join(' ') : null);
            focusFirstInvalid(mappedFieldErrors, activeOrder);
            return;
          }

          setFieldErrors({});
          setError(
            topMessages.length > 0
              ? topMessages.join(' ')
              : (serverMessage ?? serverError ?? 'Authentication failed'),
          );
          return;
        }

        setFieldErrors({});
        setError(serverMessage ?? serverError ?? 'Authentication failed');
        return;
      }

      const token = typeof data?.accessToken === 'string' ? data.accessToken : '';

      // Use businessId from response if available (extracted from JWT by backend)
      // Fallback to decoding JWT client-side for backward compatibility
      let businessId = typeof data?.businessId === 'string' ? data.businessId : undefined;
      if (!businessId && token.split('.').length === 3) {
        try {
          const payload = JSON.parse(atob(token.split('.')[1]));
          businessId = payload.memberships?.[0]?.businessId;
        } catch {
          // Token decode failed, continue without businessId
        }
      }

      if (!businessId) throw new Error('No business association found');

      setAuth({ accessToken: token, businessId });
      // Setting the session is enough: the route guard owns the redirect and
      // resolves the destination once, so the wizard cannot flash first.
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setIsLoading(false);
    }
  };

  // Render a lightweight placeholder while redirecting so React swaps the
  // tree cleanly instead of leaving a null shell behind.
  if (!ready) return LOGIN_PLACEHOLDER;

  const showResetSuccess = !isRegistering && searchParams.get('reset') === 'success';

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-8 sm:px-6">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex shrink-0">
              <Image
                alt=""
                className="app-logo-light size-12 rounded-md object-contain"
                height={48}
                src="/logo-light.png"
                unoptimized
                width={48}
              />
              <Image
                alt=""
                className="app-logo-dark size-12 rounded-md object-contain"
                height={48}
                src="/logo-dark.png"
                unoptimized
                width={48}
              />
            </span>
            <div>
              <p className="font-mono text-xs uppercase tracking-widest text-sky-strong">
                F Commerce
              </p>
              <p className="text-sm font-semibold text-ink">Order Desk</p>
            </div>
          </div>
          <ThemeToggle />
        </div>

        <Card className="p-6 sm:p-8">
          <div className="mb-6">
            <h1 className="text-2xl font-semibold text-ink">
              {isRegistering ? 'Create your account' : 'Welcome back'}
            </h1>
            <p className="mt-1.5 text-sm text-body">
              {isRegistering
                ? 'Register your shop to track orders, customers, and payments.'
                : 'Sign in to continue to your seller workspace.'}
            </p>
          </div>

          {showResetSuccess && (
            <div className="mb-5">
              <Alert variant="success">Password updated. Sign in with your new password.</Alert>
            </div>
          )}

          {error && (
            <div className="mb-5 rounded-md border border-danger/40 bg-surface px-3.5 py-2.5">
              <FormMessage id="login-error">{error}</FormMessage>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            {isRegistering && (
              <>
                <Field
                  label="Business name"
                  htmlFor="business-name"
                  error={fieldErrors.businessName}
                >
                  <Input
                    ref={businessNameRef}
                    id="business-name"
                    name="businessName"
                    type="text"
                    autoComplete="organization"
                    maxLength={NAME_MAX_LENGTH}
                    enterKeyHint="next"
                    value={businessName}
                    onChange={(e) => {
                      setBusinessName(e.target.value);
                      clearFieldError('businessName');
                    }}
                    placeholder="Maya Traders"
                    required
                  />
                </Field>

                <Field label="Your name" htmlFor="owner-name" error={fieldErrors.name}>
                  <Input
                    ref={ownerNameRef}
                    id="owner-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    maxLength={NAME_MAX_LENGTH}
                    enterKeyHint="next"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearFieldError('name');
                    }}
                    placeholder="Farhana Rahman"
                    required
                  />
                </Field>
              </>
            )}

            <Field label="Email" htmlFor="email" error={fieldErrors.email}>
              <Input
                ref={emailRef}
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                spellCheck={false}
                autoCapitalize="none"
                enterKeyHint="next"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
                placeholder="you@example.com"
                required
              />
            </Field>

            <Field label="Password" htmlFor="password" error={fieldErrors.password}>
              <Input
                ref={passwordRef}
                id="password"
                name="password"
                type="password"
                autoComplete={isRegistering ? 'new-password' : 'current-password'}
                enterKeyHint="done"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearFieldError('password');
                }}
                placeholder="Your password"
                required
                minLength={isRegistering ? 8 : undefined}
              />
            </Field>

            {!isRegistering && (
              <div className="-mt-3 flex justify-end">
                <Link
                  className="inline-flex min-h-11 items-center rounded-md px-1 text-sm font-semibold text-sky-strong underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                  href="/forgot-password"
                >
                  Forgot password?
                </Link>
              </div>
            )}

            <Button type="submit" disabled={isLoading} className="w-full">
              {isLoading ? 'Working...' : isRegistering ? 'Create account' : 'Sign in'}
            </Button>
          </form>

          <p className="mt-6 border-t border-border pt-5 text-center text-sm text-body">
            {isRegistering ? 'Already have an account?' : "Don't have an account yet?"}
            <button
              className="ml-1 inline-flex min-h-11 items-center rounded-md px-1.5 font-semibold text-sky-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
              onClick={handleToggleMode}
              type="button"
            >
              {isRegistering ? 'Sign in' : 'Register'}
            </button>
          </p>
        </Card>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={LOGIN_PLACEHOLDER}>
      <LoginPageContent />
    </Suspense>
  );
}
