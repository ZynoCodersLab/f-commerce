'use client';

import { useSyncExternalStore } from 'react';
import { getAuth, subscribeToSession } from '@/lib/auth-session';
import { APP_DASHBOARD_HREF, APP_LOGIN_HREF, APP_REGISTER_HREF } from '@/lib/marketing-routes';
import { SITE_CONTENT } from '@/content/marketing/site';
import { HardNavLink } from './hard-nav-link';

interface HeaderAuthActionsProps {
  layout?: 'inline' | 'stacked';
  onNavigate?: () => void;
}

const getClientSignedIn = (): boolean => getAuth() !== null;
const getServerSnapshot = (): null => null;

/**
 * Renders Sign in + Start free during SSR and hydration, then swaps to Go to
 * dashboard after mount when a localStorage session exists (AC-3).
 *
 * Uses a primitive boolean snapshot with `subscribeToSession` so React never
 * loops on fresh `getAuth()` objects and cross-tab auth changes update live.
 * All links use `HardNavLink` to enforce a full document load into the app (AC-4).
 */
export function HeaderAuthActions({ layout = 'inline', onNavigate }: HeaderAuthActionsProps) {
  const isSignedIn = useSyncExternalStore(subscribeToSession, getClientSignedIn, getServerSnapshot);

  if (layout === 'stacked') {
    if (isSignedIn === true) {
      return (
        <div className="grid gap-2">
          <HardNavLink
            href={APP_DASHBOARD_HREF}
            onClick={onNavigate}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-sky px-4 text-sm font-semibold text-on-sky transition-colors hover:bg-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          >
            {SITE_CONTENT.goToDashboardLabel}
          </HardNavLink>
        </div>
      );
    }

    return (
      <div className="grid gap-2">
        <HardNavLink
          href={APP_REGISTER_HREF}
          onClick={onNavigate}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-sky px-4 text-sm font-semibold text-on-sky transition-colors hover:bg-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
        >
          {SITE_CONTENT.primaryCtaLabel}
        </HardNavLink>
        <HardNavLink
          href={APP_LOGIN_HREF}
          onClick={onNavigate}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
        >
          {SITE_CONTENT.signInLabel}
        </HardNavLink>
      </div>
    );
  }

  // Fixed minimum width prevents layout shift when swapping from two actions to one (AC-3).
  return (
    <div className="flex min-w-42 items-center justify-end gap-1.5 lg:min-w-47 lg:gap-2">
      {isSignedIn === true ? (
        <HardNavLink
          href={APP_DASHBOARD_HREF}
          onClick={onNavigate}
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-sky px-3 text-sm font-semibold whitespace-nowrap text-on-sky transition-colors hover:bg-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky lg:px-4"
        >
          {SITE_CONTENT.goToDashboardLabel}
        </HardNavLink>
      ) : (
        <>
          <HardNavLink
            href={APP_LOGIN_HREF}
            onClick={onNavigate}
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-surface px-2.5 text-sm font-semibold whitespace-nowrap text-ink transition-colors hover:border-sky focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky lg:px-3.5"
          >
            {SITE_CONTENT.signInLabel}
          </HardNavLink>
          <HardNavLink
            href={APP_REGISTER_HREF}
            onClick={onNavigate}
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-sky px-3 text-sm font-semibold whitespace-nowrap text-on-sky transition-colors hover:bg-sky-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky lg:px-4"
          >
            {SITE_CONTENT.primaryCtaLabel}
          </HardNavLink>
        </>
      )}
    </div>
  );
}
