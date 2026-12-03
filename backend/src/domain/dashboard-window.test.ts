import { describe, expect, it } from 'vitest';
import { resolveDashboardWindows } from './dashboard-window.js';

describe('resolveDashboardWindows', () => {
  it('resolves today and yesterday across normal and year boundary dates', () => {
    expect(resolveDashboardWindows('today', '2026-04-14')).toEqual({
      from: '2026-04-14',
      to: '2026-04-14',
      previousFrom: '2026-04-13',
      previousTo: '2026-04-13',
    });

    expect(resolveDashboardWindows('today', '2026-01-01')).toEqual({
      from: '2026-01-01',
      to: '2026-01-01',
      previousFrom: '2025-12-31',
      previousTo: '2025-12-31',
    });
  });

  it('resolves 7d inclusive windows and previous 7 days', () => {
    expect(resolveDashboardWindows('7d', '2026-04-14')).toEqual({
      from: '2026-04-08',
      to: '2026-04-14',
      previousFrom: '2026-04-01',
      previousTo: '2026-04-07',
    });

    expect(resolveDashboardWindows('7d', '2026-01-03')).toEqual({
      from: '2025-12-28',
      to: '2026-01-03',
      previousFrom: '2025-12-21',
      previousTo: '2025-12-27',
    });
  });

  it('resolves month windows for mid month, first of month, and January year rollover', () => {
    expect(resolveDashboardWindows('month', '2026-04-14')).toEqual({
      from: '2026-04-01',
      to: '2026-04-14',
      previousFrom: '2026-03-01',
      previousTo: '2026-03-14',
    });

    expect(resolveDashboardWindows('month', '2026-05-01')).toEqual({
      from: '2026-05-01',
      to: '2026-05-01',
      previousFrom: '2026-04-01',
      previousTo: '2026-04-01',
    });

    expect(resolveDashboardWindows('month', '2026-01-19')).toEqual({
      from: '2026-01-01',
      to: '2026-01-19',
      previousFrom: '2025-12-01',
      previousTo: '2025-12-19',
    });
  });

  it('clamps March 31 previous month to February 28 in non leap years and 29 in leap years', () => {
    expect(resolveDashboardWindows('month', '2026-03-31')).toEqual({
      from: '2026-03-01',
      to: '2026-03-31',
      previousFrom: '2026-02-01',
      previousTo: '2026-02-28',
    });

    expect(resolveDashboardWindows('month', '2024-03-31')).toEqual({
      from: '2024-03-01',
      to: '2024-03-31',
      previousFrom: '2024-02-01',
      previousTo: '2024-02-29',
    });

    expect(resolveDashboardWindows('month', '2026-05-31')).toEqual({
      from: '2026-05-01',
      to: '2026-05-31',
      previousFrom: '2026-04-01',
      previousTo: '2026-04-30',
    });
  });
});
