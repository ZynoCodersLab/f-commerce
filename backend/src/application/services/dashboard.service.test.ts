import { describe, expect, it, vi } from 'vitest';
import { DashboardService } from './dashboard.service.js';
import { NotFoundError, ValidationError } from '../../domain/errors.js';
import { OrderStatus } from '../../domain/entities/order.entity.js';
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
  // covers: AC-2
  it('validates req.query directly and rejects invalid, non-object, or duplicate array ranges (AC-2)', async () => {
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
    await expect(service.getDashboard(null)).rejects.toMatchObject({
      name: ValidationError.name,
      fields: ['range'],
    });
    await expect(service.getDashboard('today')).rejects.toMatchObject({
      name: ValidationError.name,
      fields: ['range'],
    });
    expect(repo.findBusinessTimeZone).not.toHaveBeenCalled();
  });

  // covers: AC-17
  it('throws NotFoundError when business does not exist (AC-17)', async () => {
    const repo: IDashboardRepository = {
      findBusinessTimeZone: vi.fn().mockResolvedValue(null),
      getSnapshot: vi.fn(),
    };
    const service = new DashboardService(repo);

    await expect(service.getDashboard({})).rejects.toBeInstanceOf(NotFoundError);
  });

  // covers: AC-2
  it('canonicalizes timezone casing and whitespace and falls back to Asia/Dhaka on corrupt or null zones (AC-2)', async () => {
    const queries: DashboardSnapshotQuery[] = [];
    const repo: IDashboardRepository = {
      findBusinessTimeZone: vi
        .fn()
        .mockResolvedValueOnce({ businessId: 'biz-1', timezone: '  america/new_york  ' })
        .mockResolvedValueOnce({ businessId: 'biz-1', timezone: 'Mars/Olympus' })
        .mockResolvedValueOnce({ businessId: 'biz-1', timezone: null }),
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

    const missing = await service.getDashboard({}, fixedNow);
    expect(missing.timeZone).toBe('Asia/Dhaka');
    expect(queries[2]?.timeZone).toBe('Asia/Dhaka');
  });

  // covers: AC-2, AC-16
  it('retries in a fresh Asia/Dhaka transaction with recomputed windows when PostgreSQL throws wrapped 22023 (AC-2, AC-16)', async () => {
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

  // covers: AC-16
  it('logs a warning on wrapped 57014 statement timeout and rethrows (AC-16)', async () => {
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

  // covers: AC-16
  it('does not retry 22023 when already running in Asia/Dhaka and logs 57014 if a 22023 retry times out (AC-16)', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const wrappedZoneError = new Error('DrizzleQueryError', {
      cause: Object.assign(new Error('invalid parameter value'), { code: '22023' }),
    });
    const wrappedTimeout = new Error('DrizzleQueryError', {
      cause: Object.assign(new Error('statement timeout'), { code: '57014' }),
    });

    try {
      const alreadyDefaultRepo: IDashboardRepository = {
        findBusinessTimeZone: vi.fn().mockResolvedValue({
          businessId: 'biz-dhaka',
          timezone: 'Asia/Dhaka',
        }),
        getSnapshot: vi.fn().mockRejectedValue(wrappedZoneError),
      };
      const alreadyDefaultService = new DashboardService(alreadyDefaultRepo);
      await expect(alreadyDefaultService.getDashboard({ range: 'today' })).rejects.toBe(
        wrappedZoneError,
      );
      expect(alreadyDefaultRepo.getSnapshot).toHaveBeenCalledTimes(1);
      expect(warnSpy).not.toHaveBeenCalled();

      const retryTimeoutRepo: IDashboardRepository = {
        findBusinessTimeZone: vi.fn().mockResolvedValue({
          businessId: 'biz-retry-timeout',
          timezone: 'America/New_York',
        }),
        getSnapshot: vi
          .fn()
          .mockRejectedValueOnce(wrappedZoneError)
          .mockRejectedValueOnce(wrappedTimeout),
      };
      const retryTimeoutService = new DashboardService(retryTimeoutRepo);
      await expect(retryTimeoutService.getDashboard({ range: '7d' })).rejects.toBe(wrappedTimeout);
      expect(retryTimeoutRepo.getSnapshot).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledWith(
        'Dashboard query timed out',
        expect.objectContaining({ businessId: 'biz-retry-timeout', range: '7d' }),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  // covers: AC-10, AC-16
  it('logs a slow query warning above 1000 ms without leaking amounts or customer names and maps recentOrders DTOs (AC-10, AC-16)', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValueOnce(10_000).mockReturnValueOnce(11_250);

    const snapshot = emptySnapshot();
    snapshot.recentOrders = [
      {
        id: '00000000-0000-0000-0000-000000000099',
        orderNumber: 'ORD-0099',
        status: OrderStatus.CANCELLED,
        customerNameSnapshot: 'Secret Buyer Name',
        total: 4200,
        paidAmount: 1500,
        dueAmount: 0,
        source: 'FACEBOOK',
        deliveryDeadline: undefined,
        itemCount: 2,
        createdAt: new Date('2026-04-14T09:00:00.000Z'),
        updatedAt: new Date('2026-04-14T09:05:00.000Z'),
      },
    ];

    const repo: IDashboardRepository = {
      findBusinessTimeZone: vi.fn().mockResolvedValue({
        businessId: 'biz-slow-ok',
        timezone: 'Asia/Dhaka',
      }),
      getSnapshot: vi.fn().mockResolvedValue(snapshot),
    };

    try {
      const service = new DashboardService(repo);
      const result = await service.getDashboard(
        { range: '7d' },
        new Date('2026-04-14T10:00:00.000Z'),
      );

      expect(result.recentOrders).toHaveLength(1);
      expect(result.recentOrders[0]).toMatchObject({
        orderNumber: 'ORD-0099',
        customerName: 'Secret Buyer Name',
        paymentStatus: 'REFUND_OWED',
        refundOwed: 1500,
        source: 'FACEBOOK',
        createdAt: '2026-04-14T09:00:00.000Z',
      });

      expect(warnSpy).toHaveBeenCalledWith('Slow dashboard query', {
        businessId: 'biz-slow-ok',
        range: '7d',
        durationMs: 1250,
      });
      const serializedLog = JSON.stringify(warnSpy.mock.calls);
      expect(serializedLog).not.toContain('Secret Buyer Name');
      expect(serializedLog).not.toContain('4200');
    } finally {
      nowSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
