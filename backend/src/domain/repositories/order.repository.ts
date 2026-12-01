import type { PaymentStatusFilterType } from '@f-commerce/contracts';
import { Customer } from '../entities/customer.entity.js';
import { PaymentMethod } from '../entities/financial.entity.js';
import { OrderDetail, OrderStatus, OrderSummary } from '../entities/order.entity.js';

/** The product fields an order line needs when the catalog is resolved. */
export interface OrderCatalogProduct {
  id: string;
  name: string;
  price: number;
  cost: number | null;
  isArchived: boolean;
  options: { name: string; values: string[] }[];
}

/** The variant fields an order line needs when the catalog is resolved. */
export interface OrderCatalogVariant {
  id: string;
  productId: string;
  price: number | null;
  cost: number | null;
  combination: Record<string, string>;
  archivedAt: Date | null;
}

/** The product and variant pair that identifies one merged order line. */
export interface OrderPair {
  productId: string;
  variantId: string | null;
}

/** Raw create line input resolved against locked catalog rows inside the transaction (AC-11). */
export interface OrderCreateLineInput {
  productId: string;
  variantId: string | null;
  quantity: number;
  unitPrice?: number;
}

/** Raw edit line input resolved against locked order and catalog rows inside the transaction (AC-11). */
export interface OrderEditLineInput {
  lineId?: string;
  productId: string;
  variantId: string | null;
  quantity: number;
  unitPrice?: number;
}

export interface OrderCreateOptions {
  /** Raw create line inputs to re-resolve against the locked catalog rows inside the transaction. */
  rawItems?: OrderCreateLineInput[];
}

export interface OrderCreateData {
  customerId: string;
  customerNameSnapshot: string;
  customerPhoneSnapshot: string;
  source: string;
  deliveryFee: number;
  discount: number;
  subtotal: number;
  total: number;
  paidAmount: number;
  dueAmount: number;
  shippingAddress: string | null;
  notes: string | null;
  deliveryDeadline: string | null;
  idempotencyKey: string | null;
}

/** Optional first payment written in the same transaction as order creation. */
export interface OrderInitialPaymentWrite {
  amount: number;
  method: PaymentMethod;
  paymentDate: string;
  referenceNumber: string | null;
  notes: string | null;
  recordedByUserId: string;
  recordedByName: string;
  auditAction: string;
}

/** A fully resolved line, ready to be written. `id` marks an existing line. */
export interface OrderWriteItem {
  id?: string;
  productId: string;
  variantId: string | null;
  productNameSnapshot: string;
  variantLabelSnapshot: string | null;
  priceSnapshot: number;
  costSnapshot: number;
  quantity: number;
  subtotal: number;
  position: number;
}

export interface OrderUpdateData {
  customerId?: string;
  customerNameSnapshot?: string;
  customerPhoneSnapshot?: string;
  source?: string;
  deliveryFee?: number;
  discount?: number;
  subtotal?: number;
  total?: number;
  dueAmount?: number;
  shippingAddress?: string | null;
  notes?: string | null;
  deliveryDeadline?: string | null;
}

export interface OrderUpdateOptions {
  /** Computed order total to validate against the locked `paidAmount`. */
  computedTotal?: number;
  /** When true, verify locks and guards under `FOR UPDATE` and return the fresh detail without writing. */
  noOp?: boolean;
  /** Deferred check (such as `CUSTOMER_ARCHIVED`) run under the lock after `ORDER_CHANGED`. */
  assertBeforeWrite?: () => void;
  /**
   * Unmerged new line references (entries sent without `lineId`) that must be
   * validated under `FOR SHARE` product locks inside the edit transaction
   * (AC-9, AC-11).
   */
  newLineRefs?: OrderPair[];
  /** Raw edit line inputs to re-resolve against locked order and catalog rows inside the transaction. */
  rawItems?: OrderEditLineInput[];
  /** Effective delivery fee (incoming or stored) used when recomputing totals under the lock. */
  effectiveDeliveryFee?: number;
  /** Effective discount (incoming or stored) used when recomputing totals under the lock. */
  effectiveDiscount?: number;
  /** Changed non-item field names so audit metadata stays accurate after locked line resolution. */
  nonItemChangedFields?: string[];
}

export interface OrderAuditEntry {
  businessId: string;
  userId: string;
  action: string;
  metadata?: string;
}

export interface OrderListQuery {
  statuses: OrderStatus[];
  paymentStatuses?: PaymentStatusFilterType[];
  /** Trimmed search text, matched as a contains across the allowed fields. */
  q: string;
  /** The digits of the search text, matched against the phone snapshot. */
  phoneDigits: string;
  limit: number;
  createdAt?: Date;
  id?: string;
}

export interface OrderListResult {
  items: OrderSummary[];
  hasMore: boolean;
}

export interface OrderHistoryWrite {
  changedByUserId: string;
  changedByName: string;
  note: string | null;
  /** The status the order moved from; null on the creation row. */
  fromStatus?: OrderStatus | null;
}

/**
 * One line's stock movement, applied in the same transaction as the status
 * change. A sale takes stock for a newly confirmed order; a restoration puts
 * the same units back when a confirmed order is cancelled or returned.
 */
export interface OrderStockMove {
  kind: 'sale' | 'restoration';
  productId: string;
  variantId: string | null;
  quantity: number;
}

export interface IOrderRepository {
  findDetailById(id: string): Promise<OrderDetail | null>;
  findDetailByIdempotencyKey(key: string): Promise<OrderDetail | null>;
  list(query: OrderListQuery): Promise<OrderListResult>;
  /** The most recent order within 24 hours with the same customer and item set. */
  findDuplicate(customerId: string, pairs: OrderPair[]): Promise<OrderSummary | null>;
  findCustomer(customerId: string): Promise<Customer | null>;
  findCatalogProducts(ids: string[]): Promise<OrderCatalogProduct[]>;
  findCatalogVariants(ids: string[]): Promise<OrderCatalogVariant[]>;
  findActorName(userId: string): Promise<string | null>;
  findBusinessPaymentSettings(): Promise<{ currency: string; timezone: string } | null>;
  create(
    data: OrderCreateData,
    items: OrderWriteItem[],
    history: OrderHistoryWrite,
    audit: OrderAuditEntry,
    initialPayment?: OrderInitialPaymentWrite | null,
    options?: OrderCreateOptions,
  ): Promise<OrderDetail>;
  update(
    id: string,
    expectedVersion: number,
    changes: OrderUpdateData,
    items: OrderWriteItem[] | null,
    audit: OrderAuditEntry,
    options?: OrderUpdateOptions,
  ): Promise<OrderDetail | null>;
  changeStatus(
    id: string,
    expectedVersion: number,
    status: OrderStatus,
    history: OrderHistoryWrite,
    stockMoves?: OrderStockMove[],
  ): Promise<OrderDetail | null>;
}
