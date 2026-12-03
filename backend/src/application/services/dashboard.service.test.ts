import { describe, expect, it, vi } from 'vitest';
import { DashboardService } from './dashboard.service.js';
import { NotFoundError, ValidationError } from '../../domain/errors.js';
import type {
  DashboardSnapshot,
  DashboardSnapshotQuery,
  IDashboardRepository,
} from '../ports/dashboard.repository.js';

function emptySnapshot(): DashboardSnapshot {
  return {
    generatedAt: '2026-04-14T10:00:00.000Z',
    headline: {
      bookedSales: { current: 1000, previous: 500 },
      cashCollected: { current: 800, previous: 400 },
      grossProfit: { current: 300, previous: 150 },
      ordersPlaced: { current: 2, previous: 1 },
      zeroCostLineCount: 0,
    },
    orderQueue: { pending: 1, toShip: 0, shipped: 0, overdue: 0 },
    moneyDue: { totalDue: 200, dueOrderCount: 1, refundOwed: 0, refundOwedOrderCount: 0 },
    inventory: { lowStockCount: 0, outOfStockCount: 0, urgent: [] },
    recentOrders: [],
    gettingStarted: { hasAnyOrder: true, hasAnyActiveProduct: true },
  };
}

describe('DashboardService', () => {
  it('validates req.query directly and rejects invalid or duplicate array ranges', async () => {
    const repo: IDashboardRepository = {
      findBusinessTimeZone: vi.fn(),
      getSnapshot: vi.fn(),
    };
    const service = new DashboardService(repo);

    await expect(service.getDashboard({ range: 'year' })).rejects.toMatchObject({
      name: ValidationError.name,
      fields: ['range'],
    });
    await expect(service.getDashboard({ range: '' })).rejects.toMatchObject({
      name: ValidationError.name,
      fields: ['range'],
    });
    await expect(service.getDashboard({ range: ['today', '7d'] })).rejects.toMatchObject({
      name: ValidationError.name,
      fields: ['range'],
    });
    expect(repo.findBusinessTimeZone).not.toHaveBeenCalled();
  });

  it('throws NotFoundError when business does not exist', async () => {
    const repo: IDashboardRepository = {
      findBusinessTimeZone: vi.fn().mockResolvedValue(null),
      getSnapshot: vi.fn(),
    };
    const service = new DashboardService(repo);

    await expect(service.getDashboard({})).rejects.toBeInstanceOf(NotFoundError);
  });

  it('canonicalizes timezone casing and whitespace and falls back to Asia/Dhaka on corrupt zones', async () => {
    const queries: DashboardSnapshotQuery[] = [];
    const repo: IDashboardRepository = {
      findBusinessTimeZone: vi
        .fn()
        .mockResolvedValueOnce({ businessId: 'biz-1', timezone: '  america/new_york  ' })
        .mockResolvedValueOnce({ businessId: 'biz-1', timezone: 'Mars/Olympus' }),
      getSnapshot: vi.fn(async (query) => {
        queries.push(query);
        return emptySnapshot();
      }),
    };
    const service = new DashboardService(repo);
    const fixedNow = new Date('2026-04-14T12:00:00.000Z');

    const canonical = await service.getDashboard({ range: 'today' }, fixedNow);
    expect(canonical.timeZone).toBe('America/New_York');
    expect(queries[0]?.timeZone).toBe('America/New_York');

    const corrupt = await service.getDashboard({}, fixedNow);
    expect(corrupt.timeZone).toBe('Asia/Dhaka');
    expect(queries[1]?.timeZone).toBe('Asia/Dhaka');
  });

  it('retries in a fresh Asia/Dhaka transaction with recomputed windows when PostgreSQL throws wrapped 22023', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const queries: DashboardSnapshotQuery[] = [];
    const wrappedZoneError = new Error('DrizzleQueryError', {
      cause: Object.assign(new Error('time zone not recognized'), { code: '22023' }),
    });

    const repo: IDashboardRepository = {
      findBusinessTimeZone: vi.fn().mockResolvedValue({
        businessId: 'biz-tz',
        timezone: 'Pacific/Kiritimati',
      }),
      getSnapshot: vi.fn(async (query) => {
        queries.push(query);
        if (queries.length === 1) throw wrappedZoneError;
        return emptySnapshot();
      }),
    };

    try {
      const service = new DashboardService(repo);
      // 2026-04-14 15:00Z is 2026-04-15 in Pacific/Kiritimati (UTC+14)
      // and 2026-04-14 in Asia/Dhaka (UTC+6).
      const result = await service.getDashboard(
        { range: 'today' },
        new Date('2026-04-14T15:00:00.000Z'),
      );

      expect(queries).toHaveLength(2);
      expect(queries[0]).toMatchObject({
        timeZone: 'Pacific/Kiritimati',
        today: '2026-04-15',
      });
      expect(queries[1]).toMatchObject({
        timeZone: 'Asia/Dhaka',
        today: '2026-04-14',
      });

      expect(result.timeZone).toBe('Asia/Dhaka');
      expect(result.today).toBe('2026-04-14');
      expect(result.from).toBe('2026-04-14');
      expect(result.to).toBe('2026-04-14');
      expect(result.previousFrom).toBe('2026-04-13');
      expect(result.previousTo).toBe('2026-04-13');

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const loggedMeta = JSON.stringify(warnSpy.mock.calls[0]);
      expect(loggedMeta).toContain('biz-tz');
      expect(loggedMeta).toContain('today');
      expect(loggedMeta).not.toContain('1000');
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('logs a warning on wrapped 57014 statement timeout and rethrows', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const wrappedTimeout = new Error('DrizzleQueryError', {
      cause: Object.assign(new Error('canceling statement due to statement timeout'), {
        code: '57014',
      }),
    });

    const repo: IDashboardRepository = {
      findBusinessTimeZone: vi.fn().mockResolvedValue({
        businessId: 'biz-slow',
        timezone: 'Asia/Dhaka',
      }),
      getSnapshot: vi.fn().mockRejectedValue(wrappedTimeout),
    };

    try {
      const service = new DashboardService(repo);
      await expect(service.getDashboard({ range: 'month' })).rejects.toBe(wrappedTimeout);
      expect(warnSpy).toHaveBeenCalledWith(
        'Dashboard query timed out',
        expect.objectContaining({ businessId: 'biz-slow', range: 'month' }),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });
});
