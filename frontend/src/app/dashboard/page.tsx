'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { DashboardDto, DashboardRange } from '@f-commerce/contracts';
import { AppShell } from '@/components/shell/shell';
import { DashboardView } from '@/components/dashboard/dashboard-view';
import { useBusinessSettings } from '@/components/business/business-settings-provider';
import { useRequireAuth } from '@/lib/auth-guard';
import { fetchDashboard } from '@/lib/dashboard-client';
import {
  buildDashboardHref,
  needsRangeNormalization,
  parseDashboardRange,
} from '@/lib/dashboard-format';

const FOCUS_THROTTLE_MS = 60_000;
const LABEL_TICK_MS = 30_000;

function DashboardContent({ businessId }: { businessId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const rawRange = searchParams.get('range');
  const range = parseDashboardRange(rawRange);

  const [data, setData] = useState<DashboardDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSuccessfulLoadAt, setLastSuccessfulLoadAt] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const requestSeqRef = useRef(0);
  const inFlightRef = useRef(false);
  const dataRef = useRef<DashboardDto | null>(null);
  const lastSuccessfulLoadAtRef = useRef<number | null>(null);
  const rangeRef = useRef<DashboardRange>(range);
  const mountedRef = useRef(true);

  useEffect(() => {
    rangeRef.current = range;
  }, [range]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      inFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (needsRangeNormalization(rawRange)) {
      router.replace(buildDashboardHref(pathname, searchParams, 'today'));
    }
  }, [pathname, rawRange, router, searchParams]);

  useEffect(() => {
    if (lastSuccessfulLoadAt === null) return;
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, LABEL_TICK_MS);
    return () => clearInterval(interval);
  }, [lastSuccessfulLoadAt]);

  const runFetch = useCallback(async (targetRange: DashboardRange, markBusy: boolean) => {
    const seq = ++requestSeqRef.current;
    inFlightRef.current = true;

    if (markBusy && dataRef.current !== null) {
      setIsRefreshing(true);
    }

    try {
      const snapshot = await fetchDashboard(targetRange);
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      const loadedAt = Date.now();
      dataRef.current = snapshot;
      lastSuccessfulLoadAtRef.current = loadedAt;
      setData(snapshot);
      setLastSuccessfulLoadAt(loadedAt);
      setNowMs(loadedAt);
      setError(null);
    } catch (err) {
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load dashboard metrics.');
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        inFlightRef.current = false;
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (businessId === '') return;

    const seq = ++requestSeqRef.current;
    inFlightRef.current = true;
    let cancelled = false;

    void fetchDashboard(range)
      .then((snapshot) => {
        if (cancelled || !mountedRef.current || seq !== requestSeqRef.current) return;
        const loadedAt = Date.now();
        dataRef.current = snapshot;
        lastSuccessfulLoadAtRef.current = loadedAt;
        setData(snapshot);
        setLastSuccessfulLoadAt(loadedAt);
        setNowMs(loadedAt);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || !mountedRef.current || seq !== requestSeqRef.current) return;
        setError(err instanceof Error ? err.message : 'Could not load dashboard metrics.');
      })
      .finally(() => {
        if (!cancelled && mountedRef.current && seq === requestSeqRef.current) {
          inFlightRef.current = false;
          setIsLoading(false);
          setIsRefreshing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [businessId, range]);

  useEffect(() => {
    if (businessId === '') return;

    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
      if (inFlightRef.current) return;
      const lastLoaded = lastSuccessfulLoadAtRef.current;
      if (lastLoaded === null) return;
      if (Date.now() - lastLoaded < FOCUS_THROTTLE_MS) return;
      void runFetch(rangeRef.current, true);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleResume();
      }
    };

    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [businessId, runFetch]);

  const handleRangeChange = useCallback(
    (nextRange: DashboardRange) => {
      if (nextRange !== range && dataRef.current !== null) {
        setIsRefreshing(true);
      }
      const href = buildDashboardHref(pathname, searchParams, nextRange);
      router.replace(href);
    },
    [pathname, range, router, searchParams],
  );

  const handleRefresh = useCallback(() => {
    if (businessId === '') return;
    if (dataRef.current === null) {
      setError(null);
      setIsLoading(true);
    }
    void runFetch(range, true);
  }, [businessId, range, runFetch]);

  return (
    <DashboardView
      data={data}
      error={error}
      isLoading={isLoading}
      isRefreshing={isRefreshing}
      lastSuccessfulLoadAt={lastSuccessfulLoadAt}
      nowMs={nowMs}
      onRangeChange={handleRangeChange}
      onRefresh={handleRefresh}
      range={range}
    />
  );
}

export default function DashboardPage() {
  const ready = useRequireAuth();
  const { businessId } = useBusinessSettings();
  if (!ready) return null;

  return (
    <AppShell>
      <Suspense fallback={null}>
        <DashboardContent businessId={businessId} key={businessId} />
      </Suspense>
    </AppShell>
  );
}
