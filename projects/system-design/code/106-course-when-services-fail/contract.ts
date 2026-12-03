// Course kernel file: keep identical in code/103-… to code/108-… (checked by test108.ts).
// The shop's shared language: ids, rows, requests, events and ports. Every step of the course
// speaks these names, so a step can swap how something is built without changing what it means.

// --- ids: plain strings at run time, but the type checker will not mix an order id with a product id
export type ProductId = string & { readonly __brand: "ProductId" };
export type CustomerId = string & { readonly __brand: "CustomerId" };
export type OrderId = string & { readonly __brand: "OrderId" };
export type PaymentId = string & { readonly __brand: "PaymentId" };
export type ShipmentId = string & { readonly __brand: "ShipmentId" };
export type EventId = string & { readonly __brand: "EventId" };
export type IdempotencyKey = string & { readonly __brand: "IdempotencyKey" };
export type CorrelationId = string & { readonly __brand: "CorrelationId" };

export const productId = (s: string) => s as ProductId;
export const customerId = (s: string) => s as CustomerId;
export const orderId = (s: string) => s as OrderId;
export const paymentId = (s: string) => s as PaymentId;
export const shipmentId = (s: string) => s as ShipmentId;
export const eventId = (s: string) => s as EventId;
export const idempotencyKey = (s: string) => s as IdempotencyKey;
export const correlationId = (s: string) => s as CorrelationId;

// whole cents, never floating-point dollars
export type Cents = number;

export class HttpError extends Error {
  status: number;
  retryAfterMs: number | undefined;
  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

// --- rows, as the tables store them
export interface ProductRow { id: ProductId; name: string; priceCents: Cents; sizes: number[] }
export interface StockRow { product: ProductId; size: number; onHand: number; reserved: number }
export type OrderStatus = "pending" | "confirmed" | "shipped" | "canceled";
export interface OrderRow { id: OrderId; customer: CustomerId; status: OrderStatus; totalCents: Cents; createdAt: number }
export interface OrderLineRow { order: OrderId; product: ProductId; size: number; quantity: number; unitCents: Cents }
export interface OutboxRow { id: EventId; type: ShopEventType; payload: string; createdAt: number; publishedAt: number | null }
export interface ProcessedEventRow { consumer: string; event: EventId; processedAt: number }
export interface IdempotencyRow { key: IdempotencyKey; status: "in-progress" | "done"; response: string | null; createdAt: number }
export interface OrderSummaryRow {
  order: OrderId;
  customer: CustomerId;
  status: OrderStatus;
  totalCents: Cents;
  itemCount: number;
  payment: "none" | "authorized" | "captured" | "refunded";
  shipment: "none" | "shipped";
  updatedAt: number;
}

// --- requests
export interface LineItem { product: ProductId; size: number; quantity: number; unitCents: Cents }
export interface OrderRequest { customer: CustomerId; items: { product: ProductId; size: number; quantity: number }[] }
export interface RequestContext { correlationId: CorrelationId; idempotencyKey?: IdempotencyKey }
export type PlaceOrderResult =
  | { status: "received"; order: OrderId; totalCents: Cents }
  | { status: "rejected"; reason: string };

// --- events: facts that already happened, named in the past tense
export interface EventMeta { id: EventId; at: number; correlationId: CorrelationId }
export type ShopEvent = EventMeta & (
  | { type: "OrderPlaced"; order: OrderId; customer: CustomerId; items: LineItem[]; totalCents: Cents }
  | { type: "StockReserved"; order: OrderId }
  | { type: "StockReservationFailed"; order: OrderId; reason: string }
  | { type: "StockReleased"; order: OrderId }
  | { type: "PaymentAuthorized"; order: OrderId; payment: PaymentId; amountCents: Cents }
  | { type: "PaymentFailed"; order: OrderId; reason: string }
  | { type: "PaymentCaptured"; order: OrderId; payment: PaymentId; amountCents: Cents }
  | { type: "PaymentVoided"; order: OrderId; payment: PaymentId }
  | { type: "RefundIssued"; order: OrderId; payment: PaymentId; amountCents: Cents }
  | { type: "ShipmentBooked"; order: OrderId; shipment: ShipmentId }
  | { type: "ShipmentCanceled"; order: OrderId; shipment: ShipmentId }
  | { type: "OrderShipped"; order: OrderId; shipment: ShipmentId } // the video's "parcel shipped"
  | { type: "OrderConfirmed"; order: OrderId }
  | { type: "OrderCanceled"; order: OrderId; reason: string }
  | { type: "PriceChanged"; product: ProductId; oldCents: Cents; newCents: Cents }
);
export type ShopEventType = ShopEvent["type"];
export type EventOf<T extends ShopEventType> = Extract<ShopEvent, { type: T }>;

// --- ports: what the order code needs from the world, not how the world provides it
export interface PlaceOrder { placeOrder(req: OrderRequest, ctx: RequestContext): Promise<PlaceOrderResult> }
export interface OrderRepository {
  save(order: OrderRow, lines: OrderLineRow[]): Promise<void>;
  get(id: OrderId): Promise<{ order: OrderRow; lines: OrderLineRow[] } | null>;
}
export interface CatalogPort { product(id: ProductId): Promise<ProductRow | null> }
export interface InventoryPort {
  available(product: ProductId, size: number): Promise<number>;
  reserve(order: OrderId, items: LineItem[]): Promise<boolean>;
  release(order: OrderId): Promise<void>;
}
export interface PaymentRequest { order: OrderId; customer: CustomerId; amountCents: Cents; idempotencyKey: IdempotencyKey }
export type PaymentResult = { status: "authorized"; payment: PaymentId } | { status: "declined"; reason: string };
export interface PaymentPort {
  authorize(r: PaymentRequest): Promise<PaymentResult>;
  capture(p: PaymentId, key: IdempotencyKey): Promise<void>;
  voidAuthorization(p: PaymentId, key: IdempotencyKey): Promise<void>;
  refund(p: PaymentId, amountCents: Cents, key: IdempotencyKey): Promise<void>;
}
export interface ShippingPort {
  bookDelivery(order: OrderId, items: LineItem[], key: IdempotencyKey): Promise<ShipmentId>;
  cancelDelivery(s: ShipmentId, key: IdempotencyKey): Promise<void>;
}
export type EmailTemplate = "order-received" | "order-confirmed" | "order-shipped" | "order-canceled";
export interface NotificationPort { send(to: CustomerId, template: EmailTemplate, order: OrderId): Promise<void> }
export interface RecommendationPort { forCustomer(c: CustomerId): Promise<ProductId[]> }
export interface LoyaltyPort { addPoints(c: CustomerId, order: OrderId, points: number): Promise<void> }
export interface Publisher { publish(e: ShopEvent): Promise<void> }
