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
  const [trackedRange, setTrackedRange] = useState<DashboardRange>(range);
  const [error, setError] = useState<string | null>(null);
  const [lastSuccessfulLoadAt, setLastSuccessfulLoadAt] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  if (trackedRange !== range) {
    setTrackedRange(range);
    if (businessId !== '' && data !== null) {
      setIsRefreshing(true);
    }
  }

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

  const applyFetchSuccess = useCallback(
    (snapshot: DashboardDto, seq: number, cancelled = false) => {
      if (cancelled || !mountedRef.current || seq !== requestSeqRef.current) return;
      const loadedAt = Date.now();
      dataRef.current = snapshot;
      lastSuccessfulLoadAtRef.current = loadedAt;
      setData(snapshot);
      setLastSuccessfulLoadAt(loadedAt);
      setNowMs(loadedAt);
      setError(null);
    },
    [],
  );

  const applyFetchError = useCallback((err: unknown, seq: number, cancelled = false) => {
    if (cancelled || !mountedRef.current || seq !== requestSeqRef.current) return;
    setError(err instanceof Error ? err.message : 'Could not load dashboard metrics.');
  }, []);

  const finishFetch = useCallback((seq: number, cancelled = false) => {
    if (!cancelled && mountedRef.current && seq === requestSeqRef.current) {
      inFlightRef.current = false;
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const runRefreshFetch = useCallback(
    (targetRange: DashboardRange) => {
      const seq = ++requestSeqRef.current;
      inFlightRef.current = true;
      if (dataRef.current !== null) {
        setIsRefreshing(true);
      }

      void fetchDashboard(targetRange)
        .then((snapshot) => applyFetchSuccess(snapshot, seq))
        .catch((err: unknown) => applyFetchError(err, seq))
        .finally(() => finishFetch(seq));
    },
    [applyFetchError, applyFetchSuccess, finishFetch],
  );

  useEffect(() => {
    if (businessId === '') return;

    const seq = ++requestSeqRef.current;
    inFlightRef.current = true;
    let cancelled = false;

    void fetchDashboard(range)
      .then((snapshot) => applyFetchSuccess(snapshot, seq, cancelled))
      .catch((err: unknown) => applyFetchError(err, seq, cancelled))
      .finally(() => finishFetch(seq, cancelled));

    return () => {
      cancelled = true;
    };
  }, [applyFetchError, applyFetchSuccess, businessId, finishFetch, range]);

  useEffect(() => {
    if (businessId === '') return;

    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
      if (inFlightRef.current) return;
      const lastLoaded = lastSuccessfulLoadAtRef.current;
      if (lastLoaded === null) return;
      if (Date.now() - lastLoaded < FOCUS_THROTTLE_MS) return;
      runRefreshFetch(rangeRef.current);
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
  }, [businessId, runRefreshFetch]);

  const handleRangeChange = useCallback(
    (nextRange: DashboardRange) => {
      const href = buildDashboardHref(pathname, searchParams, nextRange);
      router.replace(href);
    },
    [pathname, router, searchParams],
  );

  const handleRefresh = useCallback(() => {
    if (businessId === '') return;
    if (dataRef.current === null) {
      setError(null);
      setIsLoading(true);
    }
    runRefreshFetch(range);
  }, [businessId, range, runRefreshFetch]);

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
