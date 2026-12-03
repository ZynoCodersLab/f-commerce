import {
  DashboardQuerySchema,
  resolveTimeZone,
  type DashboardDto,
  type DashboardRange,
} from '@f-commerce/contracts';
import { resolveDashboardWindows, type DashboardWindows } from '../../domain/dashboard-window.js';
import { NotFoundError, ValidationError } from '../../domain/errors.js';
import { DEFAULT_TIME_ZONE, todayInTimeZone } from '../../domain/timezone.js';
import type { DashboardSnapshot, IDashboardRepository } from '../ports/dashboard.repository.js';
import { hasPostgresCode } from './database-errors.js';
import { toOrderSummaryDto } from './order-dto.js';

const PG_QUERY_CANCELED = '57014';
const PG_INVALID_PARAMETER_VALUE = '22023';
const SLOW_DASHBOARD_MS = 1_000;

export class DashboardService {
  constructor(private readonly repository: IDashboardRepository) {}

  async getDashboard(rawQuery: unknown, now: Date = new Date()): Promise<DashboardDto> {
    const parsed = DashboardQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new ValidationError(['range'], 'Range must be today, 7d, or month');
    }

    const range: DashboardRange = parsed.data.range;
    const business = await this.repository.findBusinessTimeZone();
    if (!business) {
      throw new NotFoundError('Business not found');
    }

    const startedAt = Date.now();
    const resolvedZone =
      business.timezone !== null
        ? (resolveTimeZone(business.timezone) ?? DEFAULT_TIME_ZONE)
        : DEFAULT_TIME_ZONE;

    let effectiveZone = resolvedZone;
    let effectiveToday = todayInTimeZone(effectiveZone, now);
    let effectiveWindows: DashboardWindows = resolveDashboardWindows(range, effectiveToday);
    let snapshot: DashboardSnapshot;

    try {
      snapshot = await this.repository.getSnapshot({
        timeZone: effectiveZone,
        today: effectiveToday,
        windows: effectiveWindows,
      });
    } catch (error) {
      if (
        hasPostgresCode(error, PG_INVALID_PARAMETER_VALUE) &&
        effectiveZone !== DEFAULT_TIME_ZONE
      ) {
        console.warn('Dashboard timezone fallback after PostgreSQL 22023 error', {
          businessId: business.businessId,
          range,
          durationMs: Date.now() - startedAt,
          fallbackTimeZone: DEFAULT_TIME_ZONE,
        });

        effectiveZone = DEFAULT_TIME_ZONE;
        effectiveToday = todayInTimeZone(effectiveZone, now);
        effectiveWindows = resolveDashboardWindows(range, effectiveToday);

        try {
          snapshot = await this.repository.getSnapshot({
            timeZone: effectiveZone,
            today: effectiveToday,
            windows: effectiveWindows,
          });
        } catch (retryError) {
          if (hasPostgresCode(retryError, PG_QUERY_CANCELED)) {
            console.warn('Dashboard query timed out', {
              businessId: business.businessId,
              range,
              durationMs: Date.now() - startedAt,
            });
          }
          throw retryError;
        }
      } else {
        if (hasPostgresCode(error, PG_QUERY_CANCELED)) {
          console.warn('Dashboard query timed out', {
            businessId: business.businessId,
            range,
            durationMs: Date.now() - startedAt,
          });
        }
        throw error;
      }
    }

    const durationMs = Date.now() - startedAt;
    if (durationMs > SLOW_DASHBOARD_MS) {
      console.warn('Slow dashboard query', {
        businessId: business.businessId,
        range,
        durationMs,
      });
    }

    return {
      range,
      timeZone: effectiveZone,
      today: effectiveToday,
      from: effectiveWindows.from,
      to: effectiveWindows.to,
      previousFrom: effectiveWindows.previousFrom,
      previousTo: effectiveWindows.previousTo,
      generatedAt: snapshot.generatedAt,
      headline: snapshot.headline,
      orderQueue: snapshot.orderQueue,
      moneyDue: snapshot.moneyDue,
      inventory: snapshot.inventory,
      recentOrders: snapshot.recentOrders.map(toOrderSummaryDto),
      gettingStarted: snapshot.gettingStarted,
    };
  }
}
