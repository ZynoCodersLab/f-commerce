'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { CurrencyEnum, TeamRoleEnum, TimezoneSchema, type TeamRole } from '@f-commerce/contracts';
import {
  apiFetch,
  getAuth,
  getAuthSessionGeneration,
  getUserIdFromToken,
  subscribeToAuth,
} from '@/lib/auth-client';
import {
  normalizeLogoUrl,
  pruneBusinessSettingsCache,
  readBusinessSettingsCache,
  writeBusinessSettingsCache,
} from '@/lib/business-settings-cache';
import { DEFAULT_TIME_ZONE } from '@/lib/timezone';

export interface BusinessSettings {
  currency: string;
  timezone: string;
  name: string;
  logoUrl: string | null;
}

/** A save response is untrusted, so the provider validates every field on write. */
export interface BusinessSettingsInput {
  currency: unknown;
  timezone: unknown;
  name?: unknown;
  logoUrl?: unknown;
}

interface LiveActorIdentity {
  role: TeamRole | null;
  userName: string;
  userEmail: string;
  needsNameConfirmation: boolean;
}

interface BusinessSettingsSnapshot extends BusinessSettings, LiveActorIdentity {
  /** The business these settings belong to, or `''` when signed out. */
  businessId: string;
  /** False on the server and the hydration render, true once client storage is read. */
  mounted: boolean;
  /** Internal auth generation at snapshot time for non-JWT session change checks. */
  sessionGeneration: number;
}

interface BusinessSettingsContextValue extends Omit<BusinessSettingsSnapshot, 'sessionGeneration'> {
  /**
   * Persist settings for the business that owned the save. Pass the id captured
   * before the request so a sign out or a switch in flight drops the commit.
   */
  updateSettings: (settings: BusinessSettingsInput, targetBusinessId: string) => void;
  /**
   * Commit a confirmed owner display name after `PATCH /api/auth/me/name` returns 200.
   * Guards against sign-out, user switch, business switch, and out-of-order fetches.
   */
  confirmActorName: (name: string, targetUserId: string | null, targetBusinessId: string) => void;
}

const FALLBACK_SETTINGS: BusinessSettings = {
  currency: '',
  timezone: DEFAULT_TIME_ZONE,
  name: '',
  logoUrl: null,
};

const EMPTY_ACTOR: LiveActorIdentity = {
  role: null,
  userName: '',
  userEmail: '',
  needsNameConfirmation: false,
};

const SERVER_SNAPSHOT: BusinessSettingsSnapshot = {
  ...FALLBACK_SETTINGS,
  ...EMPTY_ACTOR,
  businessId: '',
  mounted: false,
  sessionGeneration: 0,
};

/**
 * Settings fetched or saved during this app load. It wins over the cache while
 * it belongs to the active business; a sign out or a business switch drops it.
 * Role, user identity, and name confirmation state stay in memory only, never in localStorage.
 */
let liveSnapshot: (BusinessSettings & LiveActorIdentity & { businessId: string }) | null = null;
let snapshot: BusinessSettingsSnapshot = SERVER_SNAPSHOT;
let snapshotKey = '';
let requestSeq = 0;
let activeProviders = 0;

const listeners = new Set<() => void>();

function settingsKey(settings: BusinessSettings, actor: LiveActorIdentity): string {
  return JSON.stringify([
    settings.currency,
    settings.timezone,
    settings.name,
    settings.logoUrl,
    actor.role,
    actor.userName,
    actor.userEmail,
    actor.needsNameConfirmation,
  ]);
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Drop settings that belong to a business other than the active one. */
function pruneLiveSnapshot(businessId: string): void {
  if (liveSnapshot && liveSnapshot.businessId !== businessId) liveSnapshot = null;
}

function computeSnapshot(): BusinessSettingsSnapshot {
  const sessionGeneration = getAuthSessionGeneration();
  const auth = getAuth();
  if (!auth) {
    return {
      ...FALLBACK_SETTINGS,
      ...EMPTY_ACTOR,
      businessId: '',
      mounted: true,
      sessionGeneration,
    };
  }

  pruneLiveSnapshot(auth.businessId);

  const hasLive = liveSnapshot !== null && liveSnapshot.businessId === auth.businessId;
  const base = hasLive
    ? liveSnapshot!
    : (readBusinessSettingsCache(auth.businessId) ?? FALLBACK_SETTINGS);

  return {
    currency: base.currency,
    timezone: base.timezone,
    name: base.name ?? '',
    logoUrl: base.logoUrl ?? null,
    businessId: auth.businessId,
    role: hasLive ? liveSnapshot!.role : null,
    userName: hasLive ? liveSnapshot!.userName : '',
    userEmail: hasLive ? liveSnapshot!.userEmail : '',
    needsNameConfirmation: hasLive ? liveSnapshot!.needsNameConfirmation : false,
    mounted: true,
    sessionGeneration,
  };
}

function getSnapshot(): BusinessSettingsSnapshot {
  if (typeof window === 'undefined') return SERVER_SNAPSHOT;

  const next = computeSnapshot();
  const nextKey = `${next.businessId}|${next.currency}|${next.timezone}|${next.name}|${next.logoUrl ?? ''}|${next.role ?? ''}|${next.userName}|${next.userEmail}|${next.needsNameConfirmation}|${next.mounted}|${next.sessionGeneration}`;
  if (nextKey !== snapshotKey) {
    snapshotKey = nextKey;
    snapshot = next;
  }
  return snapshot;
}

function getServerSnapshot(): BusinessSettingsSnapshot {
  return SERVER_SNAPSHOT;
}

/** Read the profile fields the shell needs without trusting the rest. */
function settingsFromProfile(payload: unknown): (BusinessSettings & LiveActorIdentity) | null {
  if (!payload || typeof payload !== 'object') return null;

  const data = (payload as { data?: unknown }).data;
  if (!data || typeof data !== 'object') return null;

  const record = data as Record<string, unknown>;
  const currency = CurrencyEnum.safeParse(record.currency);
  const timezone = TimezoneSchema.safeParse(record.timezone);
  const role = TeamRoleEnum.safeParse(record.role);
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const userName = typeof record.userName === 'string' ? record.userName.trim() : '';
  const userEmail = typeof record.userEmail === 'string' ? record.userEmail.trim() : '';
  const needsNameConfirmation = record.needsNameConfirmation === true;

  return {
    currency: currency.success ? currency.data : '',
    timezone: timezone.success ? timezone.data : DEFAULT_TIME_ZONE,
    name,
    logoUrl: normalizeLogoUrl(record.logoUrl),
    role: role.success ? role.data : null,
    userName,
    userEmail,
    needsNameConfirmation,
  };
}

/** Persist one business's settings and notify every consumer. Role and user identity stay in memory only. */
function commitSettings(
  businessId: string,
  settings: BusinessSettings,
  actor: LiveActorIdentity,
): void {
  liveSnapshot = { businessId, ...settings, ...actor };
  writeBusinessSettingsCache(businessId, settings);
  emit();
}

/**
 * Fetch `GET /api/business/me` for the expected business, guarding against
 * out-of-order responses, sign-out, business switches, user switches, and
 * confirmations that superseded this read.
 */
function fetchActiveBusinessProfile(expectedBusinessId: string): void {
  const auth = getAuth();
  if (!auth || auth.businessId !== expectedBusinessId) return;
  const targetBusinessId = auth.businessId;
  const targetUserId = getUserIdFromToken(auth.accessToken);
  const targetSessionGeneration = getAuthSessionGeneration();
  const seq = ++requestSeq;

  apiFetch('/api/business/me')
    .then(async (response) => {
      if (!response.ok) return;
      const payload: unknown = await response.json();
      const next = settingsFromProfile(payload);
      if (!next) return;

      if (activeProviders === 0 || seq !== requestSeq) return;

      // A sign out, business switch, or different user signing in must win.
      const active = getAuth();
      if (!active || active.businessId !== targetBusinessId) return;
      const activeUserId = getUserIdFromToken(active.accessToken);
      if (targetUserId !== null) {
        if (activeUserId !== targetUserId) return;
      } else if (getAuthSessionGeneration() !== targetSessionGeneration) {
        return;
      }

      const currentSnap = getSnapshot();
      const { role, userName, userEmail, needsNameConfirmation, ...profileSettings } = next;
      const nextActor: LiveActorIdentity = {
        role,
        userName,
        userEmail,
        needsNameConfirmation,
      };
      const currentActor: LiveActorIdentity = {
        role: currentSnap.role,
        userName: currentSnap.userName,
        userEmail: currentSnap.userEmail,
        needsNameConfirmation: currentSnap.needsNameConfirmation,
      };
      if (
        liveSnapshot !== null &&
        liveSnapshot.businessId === targetBusinessId &&
        settingsKey(profileSettings, nextActor) === settingsKey(currentSnap, currentActor)
      ) {
        return;
      }

      commitSettings(targetBusinessId, profileSettings, nextActor);
    })
    .catch(() => {
      // Keep the cache or the fallback; the page handles its own errors.
    });
}

/**
 * Keep the last valid value for any field a caller got wrong. The profile
 * fetch and the cache read already validate; this does the same for a write,
 * so one bad field in a 200 response cannot blank the badge or poison the cache
 * while the other field from the same save still lands.
 */
function sanitizeSettings(
  next: BusinessSettingsInput,
  fallback: BusinessSettings,
): BusinessSettings {
  const currency = CurrencyEnum.safeParse(next.currency);
  const timezone = TimezoneSchema.safeParse(next.timezone);
  const name =
    typeof next.name === 'string' && next.name.trim() !== '' ? next.name.trim() : fallback.name;
  const logoUrl = next.logoUrl === undefined ? fallback.logoUrl : normalizeLogoUrl(next.logoUrl);

  return {
    currency: currency.success ? currency.data : fallback.currency,
    timezone: timezone.success ? timezone.data : fallback.timezone,
    name,
    logoUrl,
  };
}

function subscribeToAuthChanges(listener: () => void): () => void {
  return subscribeToAuth(() => {
    // setAuth and clearAuth both change the active session, so live actor state
    // and confirmation flags from the previous session must clear immediately.
    liveSnapshot = null;
    listener();
  });
}

function subscribeToSettings(listener: () => void): () => void {
  const unsubscribeSettings = subscribe(listener);
  const unsubscribeAuth = subscribeToAuthChanges(listener);
  return () => {
    unsubscribeSettings();
    unsubscribeAuth();
  };
}

const BusinessSettingsContext = createContext<BusinessSettingsContextValue | null>(null);

export function BusinessSettingsProvider({ children }: { children: React.ReactNode }) {
  const current = useSyncExternalStore(subscribeToSettings, getSnapshot, getServerSnapshot);
  const businessId = current.businessId;
  const capturedSessionGeneration = current.sessionGeneration;

  useEffect(() => {
    activeProviders += 1;
    return () => {
      activeProviders = Math.max(0, activeProviders - 1);
      if (activeProviders === 0) {
        requestSeq += 1;
      }
    };
  }, []);

  useEffect(() => {
    if (businessId === '') return;

    // The render path only reads the cache. Clear a malformed entry after the
    // commit, where a storage write is allowed.
    pruneBusinessSettingsCache(businessId);

    const load = () => {
      // An auth listener can fire before React runs this effect's cleanup, so
      // its captured business may already be stale. Skip that duplicate; the
      // effect for the new business makes the one request that matters.
      fetchActiveBusinessProfile(businessId);
    };

    load();
    const unsubscribe = subscribeToAuth(load);

    return () => {
      unsubscribe();
    };
  }, [businessId]);

  const updateSettings = useCallback((next: BusinessSettingsInput, targetBusinessId: string) => {
    const auth = getAuth();
    // A sign out or a switch while the save was in flight must win.
    if (!auth || auth.businessId !== targetBusinessId) return;
    // Validate at the write path so every caller is protected, not each call site.
    const currentActor: LiveActorIdentity =
      liveSnapshot !== null && liveSnapshot.businessId === targetBusinessId
        ? {
            role: liveSnapshot.role,
            userName: liveSnapshot.userName,
            userEmail: liveSnapshot.userEmail,
            needsNameConfirmation: liveSnapshot.needsNameConfirmation,
          }
        : EMPTY_ACTOR;
    commitSettings(targetBusinessId, sanitizeSettings(next, getSnapshot()), currentActor);
  }, []);

  const confirmActorName = useCallback(
    (name: string, targetUserId: string | null, targetBusinessId: string) => {
      const trimmedName = name.trim();
      if (!trimmedName) return;

      const active = getAuth();
      if (!active) return;

      const activeUserId = getUserIdFromToken(active.accessToken);
      if (targetUserId !== null) {
        if (activeUserId !== targetUserId) return;
      } else if (
        getAuthSessionGeneration() !== capturedSessionGeneration ||
        active.businessId !== targetBusinessId
      ) {
        return;
      }

      // Advance requestSeq so older in-flight GET /api/business/me reads cannot
      // overwrite the confirmed name or flip needsNameConfirmation back on.
      requestSeq += 1;

      if (liveSnapshot !== null && liveSnapshot.businessId === active.businessId) {
        liveSnapshot = {
          ...liveSnapshot,
          userName: trimmedName,
          needsNameConfirmation: false,
        };
        emit();
        return;
      }

      // Same user switched to another business whose live profile has not loaded
      // yet (or whose in-flight read was just superseded): fetch fresh state now.
      fetchActiveBusinessProfile(active.businessId);
    },
    [capturedSessionGeneration],
  );

  const value = useMemo<BusinessSettingsContextValue>(
    () => ({
      currency: current.currency,
      timezone: current.timezone,
      name: current.name,
      logoUrl: current.logoUrl,
      businessId: current.businessId,
      role: current.role,
      userName: current.userName,
      userEmail: current.userEmail,
      needsNameConfirmation: current.needsNameConfirmation,
      mounted: current.mounted,
      updateSettings,
      confirmActorName,
    }),
    [
      confirmActorName,
      current.businessId,
      current.currency,
      current.logoUrl,
      current.mounted,
      current.name,
      current.needsNameConfirmation,
      current.role,
      current.timezone,
      current.userEmail,
      current.userName,
      updateSettings,
    ],
  );

  return (
    <BusinessSettingsContext.Provider value={value}>{children}</BusinessSettingsContext.Provider>
  );
}

export function useBusinessSettings(): BusinessSettingsContextValue {
  const context = useContext(BusinessSettingsContext);

  if (!context) {
    throw new Error('useBusinessSettings must be used within BusinessSettingsProvider');
  }

  return context;
}
