'use client';

import { useRef, useState } from 'react';
import { UserRoundCheck } from 'lucide-react';
import { NAME_MAX_LENGTH, PersonNameSchema, UpdateOwnNameSchema } from '@f-commerce/contracts';
import { Button, Field, FormMessage, Input } from '@/components/ui/primitives';
import { useBusinessSettings } from '@/components/business/business-settings-provider';
import { apiFetch, getAuth, getUserIdFromToken } from '@/lib/auth-client';

const FALLBACK_ERROR_MESSAGE = 'Could not save your name. Please try again.';
const SESSION_EXPIRED_MESSAGE = 'Your session expired. Sign in again to save your name.';

async function readJsonSafe(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await response.json();
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function readServerMessage(data: Record<string, unknown> | null): string | null {
  return typeof data?.message === 'string' && data.message.trim().length > 0
    ? data.message.trim()
    : null;
}

/**
 * Non-blocking one-time prompt shown above workspace content for active owners
 * whose account name has not been confirmed yet (spec 0013 AC-11, AC-12).
 */
export function OwnerNameBanner() {
  const { businessId, userName, confirmActorName } = useBusinessSettings();
  const [draftName, setDraftName] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [submittingMode, setSubmittingMode] = useState<'save' | 'keep' | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmedCurrentName = userName.trim();
  const currentNameValidation = PersonNameSchema.safeParse(userName);
  const canKeepCurrentName = currentNameValidation.success;
  const isBusy = submittingMode !== null;

  const submitName = async (mode: 'save' | 'keep', candidate: string): Promise<void> => {
    if (submittingMode !== null) return;

    const auth = getAuth();
    const targetUserId = getUserIdFromToken(auth?.accessToken ?? null);
    const targetBusinessId = auth?.businessId ?? businessId;

    setSubmittingMode(mode);
    setFieldError(null);
    setRequestError(null);

    try {
      const response = await apiFetch('/api/auth/me/name', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: candidate }),
      });

      const data = await readJsonSafe(response);

      if (response.status === 200) {
        const persistedName =
          typeof data?.name === 'string' && data.name.trim().length > 0
            ? data.name.trim()
            : candidate;
        confirmActorName(persistedName, targetUserId, targetBusinessId);
        return;
      }

      const serverMessage = readServerMessage(data);

      if (response.status === 400) {
        const message = serverMessage ?? FALLBACK_ERROR_MESSAGE;
        if (mode === 'save') {
          setFieldError(message);
          inputRef.current?.focus();
        } else {
          setRequestError(message);
        }
        return;
      }

      if (response.status === 401) {
        setRequestError(SESSION_EXPIRED_MESSAGE);
        return;
      }

      if (response.status === 404 || response.status === 429) {
        setRequestError(serverMessage ?? FALLBACK_ERROR_MESSAGE);
        return;
      }

      setRequestError(FALLBACK_ERROR_MESSAGE);
    } catch {
      setRequestError(FALLBACK_ERROR_MESSAGE);
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingMode !== null) return;

    const parsed = UpdateOwnNameSchema.safeParse({ name: draftName });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Name is required');
      setRequestError(null);
      inputRef.current?.focus();
      return;
    }

    void submitName('save', parsed.data.name);
  };

  const handleKeep = () => {
    if (submittingMode !== null || !currentNameValidation.success) return;
    void submitName('keep', currentNameValidation.data);
  };

  return (
    <section
      aria-label="Confirm your display name"
      className="mb-6 rounded-lg border border-sky/40 bg-surface p-4 shadow-card sm:p-5"
      role="region"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-md bg-sky-soft text-sky-strong"
        >
          <UserRoundCheck aria-hidden="true" size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">Confirm your display name</p>
          <p className="mt-1 text-sm text-body">
            {trimmedCurrentName ? (
              <>
                Your account currently shows{' '}
                <span className="font-semibold text-ink">{trimmedCurrentName}</span>. Enter your
                real name so your greeting, team list, and future activity show the right person.
              </>
            ) : (
              'Enter your real name so your greeting, team list, and future activity show the right person.'
            )}
          </p>

          <form
            className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start"
            noValidate
            onSubmit={handleSave}
          >
            <div className="min-w-0 flex-1">
              <Field error={fieldError ?? undefined} htmlFor="confirm-owner-name" label="Your name">
                <Input
                  ref={inputRef}
                  autoComplete="name"
                  disabled={isBusy}
                  enterKeyHint="done"
                  id="confirm-owner-name"
                  maxLength={NAME_MAX_LENGTH}
                  name="name"
                  onChange={(event) => {
                    setDraftName(event.target.value);
                    if (fieldError) setFieldError(null);
                    if (requestError) setRequestError(null);
                  }}
                  placeholder="Enter your name"
                  type="text"
                  value={draftName}
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:mt-7 sm:shrink-0">
              <Button disabled={isBusy} type="submit">
                {submittingMode === 'save' ? 'Saving...' : 'Save'}
              </Button>
              {canKeepCurrentName ? (
                <Button disabled={isBusy} onClick={handleKeep} type="button" variant="secondary">
                  {submittingMode === 'keep' ? 'Keeping...' : 'Keep current name'}
                </Button>
              ) : null}
            </div>
          </form>

          {requestError ? (
            <div className="mt-3">
              <FormMessage id="confirm-owner-name-alert">{requestError}</FormMessage>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
