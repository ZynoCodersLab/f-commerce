import type { DashboardMetricDto, DashboardUrgentStockItemDto } from '@f-commerce/contracts';
import type { OrderSummary } from '../../domain/entities/order.entity.js';
import type { DashboardWindows } from '../../domain/dashboard-window.js';

export interface DashboardBusinessZone {
  businessId: string;
  timezone: string | null;
}

export interface DashboardSnapshotQuery {
  timeZone: string;
  today: string;
  windows: DashboardWindows;
}

export interface DashboardSnapshot {
  generatedAt: string;
  headline: {
    bookedSales: DashboardMetricDto;
    cashCollected: DashboardMetricDto;
    grossProfit: DashboardMetricDto;
    ordersPlaced: DashboardMetricDto;
    zeroCostLineCount: number;
  };
  orderQueue: {
    pending: number;
    toShip: number;
    shipped: number;
    overdue: number;
  };
  moneyDue: {
    totalDue: number;
    dueOrderCount: number;
    refundOwed: number;
    refundOwedOrderCount: number;
  };
  inventory: {
    lowStockCount: number;
    outOfStockCount: number;
    urgent: DashboardUrgentStockItemDto[];
  };
  recentOrders: OrderSummary[];
  gettingStarted: {
    hasAnyOrder: boolean;
    hasAnyActiveProduct: boolean;
  };
}

export interface IDashboardRepository {
  findBusinessTimeZone(): Promise<DashboardBusinessZone | null>;
  getSnapshot(query: DashboardSnapshotQuery): Promise<DashboardSnapshot>;
}
