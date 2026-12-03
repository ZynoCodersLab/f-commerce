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

  const requestSeqRef = useRef(0);
  const dataRef = useRef<DashboardDto | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (needsRangeNormalization(rawRange)) {
      router.replace(buildDashboardHref(pathname, searchParams, 'today'));
    }
  }, [pathname, rawRange, router, searchParams]);

  const runFetch = useCallback(async (targetRange: DashboardRange, markBusy: boolean) => {
    const seq = ++requestSeqRef.current;
    if (markBusy && dataRef.current !== null) {
      setIsRefreshing(true);
    }

    try {
      const snapshot = await fetchDashboard(targetRange);
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      dataRef.current = snapshot;
      setData(snapshot);
      setError(null);
    } catch (err) {
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load dashboard metrics.');
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (businessId === '') return;

    const seq = ++requestSeqRef.current;
    let cancelled = false;

    void fetchDashboard(range)
      .then((snapshot) => {
        if (cancelled || !mountedRef.current || seq !== requestSeqRef.current) return;
        dataRef.current = snapshot;
        setData(snapshot);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || !mountedRef.current || seq !== requestSeqRef.current) return;
        setError(err instanceof Error ? err.message : 'Could not load dashboard metrics.');
      })
      .finally(() => {
        if (!cancelled && mountedRef.current && seq === requestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [businessId, range]);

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
