import {
  OrderCreateRequest,
  OrderDto,
  OrderItemInput,
  OrderItemUpdateInput,
  OrderPageDto,
  OrderStatusChangeRequest,
  OrderUpdateRequest,
  PAYMENT_STATUS_FILTER_VALUES,
  PaymentAuditAction,
  PaymentStatusFilterType,
} from '@f-commerce/contracts';
import { PaymentMethod } from '../../domain/entities/financial.entity.js';
import {
  EDITABLE_ORDER_STATUSES,
  getStockMovement,
  ORDER_TRANSITIONS,
  OrderItem,
  OrderStatus,
} from '../../domain/entities/order.entity.js';
import { toOrderDto, toOrderSummaryDto } from './order-dto.js';
import { validatePaymentAgainstBusiness } from './payment.service.js';
import {
  IOrderRepository,
  OrderCreateLineInput,
  OrderEditLineInput,
  OrderInitialPaymentWrite,
  OrderUpdateData,
  OrderWriteItem,
} from '../../domain/repositories/order.repository.js';
import {
  decodeOrderListCursor,
  encodeOrderListCursor,
  ORDER_DEFAULT_PAGE_SIZE,
  ORDER_MAX_PAGE_SIZE,
  orderPaymentStatusKey,
  orderStatusKey,
} from '../../domain/order-cursor.js';
import {
  computeOrderTotals,
  OrderCatalogMap,
  orderItemsChanged,
  resolveCreateOrderLines,
  ResolvedOrderLinesResult,
  resolveEditOrderLines,
} from '../../domain/order-lines.js';
import { isUniqueViolation } from './database-errors.js';
import {
  CustomerArchivedError,
  DuplicateOrderError,
  InvalidStatusTransitionError,
  NotFoundError,
  OrderChangedError,
  OrderLockedError,
  ValidationError,
  VariantArchivedError,
} from '../../domain/errors.js';

export interface OrderActor {
  businessId: string;
  userId: string;
}

const MAX_SEARCH_LENGTH = 100;

export class OrderService {
  constructor(private readonly repository: IOrderRepository) {}

  /** Look up an existing create by its Idempotency-Key, before any body work. */
  async findIdempotent(key: string): Promise<OrderDto | null> {
    const existing = await this.repository.findDetailByIdempotencyKey(key);
    return existing ? toOrderDto(existing) : null;
  }

  async create(
    input: OrderCreateRequest,
    actor: OrderActor,
    idempotencyKey: string | null,
  ): Promise<{ order: OrderDto; replayed: boolean }> {
    const customer = await this.requireCustomer(input.customerId);
    const rawItems: OrderCreateLineInput[] = input.items.map((item) => ({
      productId: item.productId,
      variantId: item.variantId ?? null,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    }));
    const { items, archivedError } = await this.resolveCreateLines(input.items);
    const totals = computeOrderTotals(items, input.deliveryFee, input.discount);
    if (archivedError) throw archivedError;

    let resolvedInitialPaymentDate: string | null = null;
    if (input.initialPayment != null) {
      const settings = await this.repository.findBusinessPaymentSettings();
      if (!settings) {
        throw new NotFoundError('Business not found');
      }
      const checked = validatePaymentAgainstBusiness(
        input.initialPayment,
        settings,
        'initialPayment.',
      );
      resolvedInitialPaymentDate = checked.paymentDate;
      if (input.initialPayment.amount > totals.total) {
        throw new ValidationError(
          ['initialPayment.amount'],
          'Initial payment cannot exceed the order total',
        );
      }
    }

    if (!input.confirmDuplicate) {
      const duplicate = await this.repository.findDuplicate(
        customer.id,
        items.map((item) => ({ productId: item.productId, variantId: item.variantId })),
      );
      if (duplicate) {
        throw new DuplicateOrderError({
          id: duplicate.id,
          orderNumber: duplicate.orderNumber,
          status: duplicate.status,
          total: duplicate.total,
          createdAt: duplicate.createdAt,
        });
      }
    }

    const actorName = await this.actorName(actor.userId);
    const paidAmount = input.initialPayment != null ? input.initialPayment.amount : 0;
    const dueAmount = totals.total - paidAmount;
    const initialPaymentWrite: OrderInitialPaymentWrite | null =
      input.initialPayment != null && resolvedInitialPaymentDate !== null
        ? {
            amount: input.initialPayment.amount,
            method: input.initialPayment.method as PaymentMethod,
            paymentDate: resolvedInitialPaymentDate,
            referenceNumber: input.initialPayment.referenceNumber,
            notes: input.initialPayment.notes,
            recordedByUserId: actor.userId,
            recordedByName: actorName,
            auditAction: PaymentAuditAction.RECORDED,
          }
        : null;

    try {
      const detail = await this.repository.create(
        {
          customerId: customer.id,
          customerNameSnapshot: customer.name,
          customerPhoneSnapshot: customer.phone,
          source: input.source,
          deliveryFee: input.deliveryFee,
          discount: input.discount,
          subtotal: totals.subtotal,
          total: totals.total,
          paidAmount,
          dueAmount,
          shippingAddress: input.shippingAddress,
          notes: input.notes,
          deliveryDeadline: input.deliveryDeadline,
          idempotencyKey,
        },
        items,
        {
          changedByUserId: actor.userId,
          changedByName: actorName,
          note: null,
          fromStatus: null,
        },
        {
          businessId: actor.businessId,
          userId: actor.userId,
          action: 'ORDER_CREATED',
        },
        initialPaymentWrite,
        { rawItems },
      );
      return { order: toOrderDto(detail), replayed: false };
    } catch (error) {
      // Two creates raced on one key: the winner exists, so return it.
      if (idempotencyKey !== null && isUniqueViolation(error)) {
        const existing = await this.repository.findDetailByIdempotencyKey(idempotencyKey);
        if (existing) return { order: toOrderDto(existing), replayed: true };
      }
      throw error;
    }
  }

  async get(id: string): Promise<OrderDto> {
    const detail = await this.repository.findDetailById(id);
    if (!detail) throw new NotFoundError('Order not found');
    return toOrderDto(detail);
  }

  async list(
    rawStatus: string | undefined,
    rawQ: string | undefined,
    rawLimit: string | undefined,
    rawCursor: string | undefined,
    rawPaymentStatus?: string,
  ): Promise<OrderPageDto> {
    const statuses = this.parseStatuses(rawStatus);
    const paymentStatuses = this.parsePaymentStatuses(rawPaymentStatus);
    const q = (rawQ ?? '').trim();
    if (q.length > MAX_SEARCH_LENGTH) {
      throw new ValidationError(['q']);
    }
    const limit = this.parseLimit(rawLimit);
    const statusKey = orderStatusKey(statuses);
    const paymentStatusKey = orderPaymentStatusKey(paymentStatuses);

    let anchor: { createdAt: Date; id: string } | undefined;
    if (rawCursor !== undefined && rawCursor !== '') {
      const decoded = decodeOrderListCursor(rawCursor, statusKey, paymentStatusKey, q, limit);
      if (!decoded) throw new ValidationError(['cursor']);
      anchor = { createdAt: decoded.createdAt, id: decoded.id };
    }

    const result = await this.repository.list({
      statuses,
      paymentStatuses,
      q,
      phoneDigits: q.replace(/[^0-9]/g, ''),
      limit,
      createdAt: anchor?.createdAt,
      id: anchor?.id,
    });

    const last = result.items[result.items.length - 1];
    const nextCursor =
      result.hasMore && last
        ? encodeOrderListCursor({
            createdAt: last.createdAt,
            id: last.id,
            statuses: statusKey,
            paymentStatuses: paymentStatusKey,
            q,
            limit,
          })
        : null;

    return { items: result.items.map(toOrderSummaryDto), nextCursor };
  }

  async update(id: string, input: OrderUpdateRequest, actor: OrderActor): Promise<OrderDto> {
    const detail = await this.repository.findDetailById(id);
    if (!detail) throw new NotFoundError('Order not found');
    const order = detail.order;

    // AC-9 check order: ORDER_LOCKED -> resolve lines & compute totals ->
    // TOTAL_BELOW_PAID -> ORDER_CHANGED -> CUSTOMER_ARCHIVED.
    if (!EDITABLE_ORDER_STATUSES.includes(order.status)) {
      throw new OrderLockedError();
    }

    const changes: OrderUpdateData = {};

    let nextItems: OrderWriteItem[] | null = null;
    let resolvedEditItems: OrderWriteItem[] | null = null;
    let archivedError: VariantArchivedError | null = null;
    let itemsDidChange = false;
    const rawItems: OrderEditLineInput[] | undefined = input.items?.map((entry) => ({
      lineId: entry.lineId,
      productId: entry.productId,
      variantId: entry.variantId ?? null,
      quantity: entry.quantity,
      unitPrice: entry.unitPrice,
    }));
    if (input.items !== undefined) {
      const resolved = await this.resolveEditLines(detail.items, input.items);
      resolvedEditItems = resolved.items;
      archivedError = resolved.archivedError;
      if (orderItemsChanged(detail.items, resolved.items)) {
        nextItems = resolved.items;
        itemsDidChange = true;
      }
    }

    const deliveryFee = input.deliveryFee ?? order.deliveryFee;
    const discount = input.discount ?? order.discount;

    const effectiveLines =
      resolvedEditItems ??
      detail.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId ?? null,
        productNameSnapshot: item.productNameSnapshot,
        variantLabelSnapshot: item.variantLabelSnapshot ?? null,
        priceSnapshot: item.priceSnapshot,
        costSnapshot: item.costSnapshot,
        quantity: item.quantity,
      }));
    const totals = computeOrderTotals(
      effectiveLines.map((line, index) => ({ ...line, position: index })),
      deliveryFee,
      discount,
    );
    if (archivedError) throw archivedError;

    const nonItemChangedFields: string[] = [];
    let deferredCustomerError: Error | null = null;
    if (input.customerId !== undefined && input.customerId !== order.customerId) {
      const customer = await this.repository.findCustomer(input.customerId);
      if (!customer) {
        deferredCustomerError = new NotFoundError('Customer not found');
      } else if (customer.archivedAt !== undefined) {
        deferredCustomerError = new CustomerArchivedError();
      } else {
        changes.customerId = customer.id;
        changes.customerNameSnapshot = customer.name;
        changes.customerPhoneSnapshot = customer.phone;
        nonItemChangedFields.push('customerId');
      }
    }

    if (input.deliveryFee !== undefined && input.deliveryFee !== order.deliveryFee) {
      changes.deliveryFee = input.deliveryFee;
      nonItemChangedFields.push('deliveryFee');
    }
    if (input.discount !== undefined && input.discount !== order.discount) {
      changes.discount = input.discount;
      nonItemChangedFields.push('discount');
    }
    if (input.source !== undefined && input.source !== order.source) {
      changes.source = input.source;
      nonItemChangedFields.push('source');
    }
    if (
      input.shippingAddress !== undefined &&
      input.shippingAddress !== (order.shippingAddress ?? null)
    ) {
      changes.shippingAddress = input.shippingAddress;
      nonItemChangedFields.push('shippingAddress');
    }
    if (input.notes !== undefined && input.notes !== (order.notes ?? null)) {
      changes.notes = input.notes;
      nonItemChangedFields.push('notes');
    }
    if (
      input.deliveryDeadline !== undefined &&
      input.deliveryDeadline !== (order.deliveryDeadline ?? null)
    ) {
      changes.deliveryDeadline = input.deliveryDeadline;
      nonItemChangedFields.push('deliveryDeadline');
    }

    const changedFields = [...(itemsDidChange ? ['items'] : []), ...nonItemChangedFields];
    if (changedFields.length > 0) {
      changes.subtotal = totals.subtotal;
      changes.total = totals.total;
    }

    const newLineRefs = (input.items ?? [])
      .filter((entry) => entry.lineId === undefined)
      .map((entry) => ({ productId: entry.productId, variantId: entry.variantId ?? null }));

    const noOp = changedFields.length === 0 && deferredCustomerError === null;
    const updated = await this.repository.update(
      order.id,
      input.version,
      changes,
      nextItems,
      {
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'ORDER_UPDATED',
        metadata: JSON.stringify({
          changedFields,
          previousTotal: order.total,
          newTotal: totals.total,
        }),
      },
      {
        computedTotal: totals.total,
        noOp,
        newLineRefs,
        rawItems,
        effectiveDeliveryFee: deliveryFee,
        effectiveDiscount: discount,
        nonItemChangedFields,
        assertBeforeWrite: deferredCustomerError
          ? () => {
              throw deferredCustomerError;
            }
          : undefined,
      },
    );

    if (!updated) throw new OrderChangedError();
    return toOrderDto(updated);
  }

  async changeStatus(
    id: string,
    input: OrderStatusChangeRequest,
    actor: OrderActor,
  ): Promise<OrderDto> {
    const detail = await this.repository.findDetailById(id);
    if (!detail) throw new NotFoundError('Order not found');
    const order = detail.order;
    const nextStatus = input.status as OrderStatus;

    // Checks run in order: existence, transition validity, then version.
    if (!ORDER_TRANSITIONS[order.status].includes(nextStatus)) {
      throw new InvalidStatusTransitionError(order.status, input.status);
    }
    if (input.version !== order.version) {
      throw new OrderChangedError();
    }

    const actorName = await this.actorName(actor.userId);
    const stockMovement = getStockMovement(order.status, nextStatus);
    const updated = await this.repository.changeStatus(
      order.id,
      order.version,
      nextStatus,
      {
        changedByUserId: actor.userId,
        changedByName: actorName,
        note: input.note,
        fromStatus: order.status,
      },
      stockMovement
        ? detail.items.map((item) => ({
            kind: stockMovement,
            productId: item.productId,
            variantId: item.variantId ?? null,
            quantity: item.quantity,
          }))
        : [],
    );

    if (!updated) throw new OrderChangedError();
    return toOrderDto(updated);
  }

  private async requireCustomer(customerId: string) {
    const customer = await this.repository.findCustomer(customerId);
    if (!customer) throw new ValidationError(['customerId']);
    if (customer.archivedAt !== undefined) throw new CustomerArchivedError();
    return customer;
  }

  private async loadCatalog(
    items: { productId: string; variantId?: string | null }[],
  ): Promise<OrderCatalogMap> {
    const productIds = [...new Set(items.map((item) => item.productId))];
    const variantIds = [
      ...new Set(
        items.map((item) => item.variantId ?? null).filter((id): id is string => id !== null),
      ),
    ];
    const [productRows, variantRows] = await Promise.all([
      this.repository.findCatalogProducts(productIds),
      this.repository.findCatalogVariants(variantIds),
    ]);
    return {
      productById: new Map(productRows.map((row) => [row.id, row])),
      variantById: new Map(variantRows.map((row) => [row.id, row])),
    };
  }

  private async resolveCreateLines(items: OrderItemInput[]): Promise<ResolvedOrderLinesResult> {
    const catalog = await this.loadCatalog(items);
    return resolveCreateOrderLines(
      items.map((item) => ({
        productId: item.productId,
        variantId: item.variantId ?? null,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })),
      catalog,
    );
  }

  private async resolveEditLines(
    current: OrderItem[],
    inputs: OrderItemUpdateInput[],
  ): Promise<ResolvedOrderLinesResult> {
    const newLineInputs = inputs.filter((input) => input.lineId === undefined);
    const catalog = await this.loadCatalog(newLineInputs);
    return resolveEditOrderLines(
      current,
      inputs.map((input) => ({
        lineId: input.lineId,
        productId: input.productId,
        variantId: input.variantId ?? null,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
      })),
      catalog,
    );
  }

  private parseStatuses(raw: string | undefined): OrderStatus[] {
    if (raw === undefined || raw.trim() === '') return [];
    const statuses: OrderStatus[] = [];
    for (const part of raw.split(',')) {
      const value = part.trim();
      if (value === '') continue;
      if (!(Object.values(OrderStatus) as string[]).includes(value)) {
        throw new ValidationError(['status']);
      }
      const status = value as OrderStatus;
      if (!statuses.includes(status)) statuses.push(status);
    }
    return statuses;
  }

  private parsePaymentStatuses(raw: string | undefined): PaymentStatusFilterType[] {
    if (raw === undefined || raw.trim() === '') return [];
    const result: PaymentStatusFilterType[] = [];
    for (const part of raw.split(',')) {
      const value = part.trim();
      if (value === '') continue;
      if (!(PAYMENT_STATUS_FILTER_VALUES as readonly string[]).includes(value)) {
        throw new ValidationError(['paymentStatus']);
      }
      const status = value as PaymentStatusFilterType;
      if (!result.includes(status)) result.push(status);
    }
    return result;
  }

  private parseLimit(raw: string | undefined): number {
    if (raw === undefined || raw === '') return ORDER_DEFAULT_PAGE_SIZE;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > ORDER_MAX_PAGE_SIZE) {
      throw new ValidationError(['limit']);
    }
    return value;
  }

  private async actorName(userId: string): Promise<string> {
    const name = await this.repository.findActorName(userId);
    return name ?? 'Unknown user';
  }
}
