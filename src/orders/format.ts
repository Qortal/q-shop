/**
 * What the order screens show, read from an order as the original stores it
 * (https://github.com/SJQortal/Q-Apps-Plus/blob/main/docs/apps/Q-Shop%2B.md → Data contract). Display only: amounts are the
 * order's own numbers, never recomputed (money code lives in src/money).
 */
import type { Order } from "../state/features/orderSlice";
import { formatDate } from "../i18n/format";
import { msg, t, tn } from "../i18n/i18n";
import { assetIdOf, type ShopCoinSettings } from "../money/coins";
import { isDigitalOnly, type CartLine } from "../money/order";
import { isDeliveryLine } from "../delivery/model";
import { shownDeliveryTitle } from "../pages/Cart/delivery";
import { discountTitle, isDiscountLine, shownDiscountTitle } from "../discounts/model";

const asText = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/**
 * An order as the screens use it: the fields that should be text are text
 * (or missing), so an order written wrongly, or on purpose to break the
 * seller's list (anyone can encrypt an order to a seller), can't crash a
 * render. Display only: orders are never republished.
 */
export function displaySafeOrder(order: Order): Order {
  const raw = order as any;
  const payment = raw.payment && typeof raw.payment === "object" ? raw.payment : {};
  return {
    ...order,
    storeName: asText(raw.storeName),
    sellerName: asText(raw.sellerName),
    details: raw.details && typeof raw.details === "object" ? raw.details : undefined,
    delivery: raw.delivery && typeof raw.delivery === "object" ? raw.delivery : undefined,
    payment: {
      ...payment,
      total: typeof payment.total === "string" || typeof payment.total === "number" ? payment.total : undefined,
      currency: asText(payment.currency) ?? "",
      transactionSignature: asText(payment.transactionSignature) ?? null,
      arrrAddressUsed: asText(payment.arrrAddressUsed),
      foreignAddressUsed: asText(payment.foreignAddressUsed),
      foreignTxid: asText(payment.foreignTxid),
      assetId: typeof payment.assetId === "number" ? payment.assetId : undefined,
      assetName: asText(payment.assetName),
    },
  };
}

export interface OrderItem {
  productId: string;
  title: string;
  quantity: number;
  pricePerUnit: number | undefined;
  totalProductPrice: number | undefined;
  catalogueId: string;
  image: string | undefined;
  product: any;
}

function num(value: unknown): number | undefined {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

/** The order's product lines, in the order they were written (its delivery fee and discount aren't: orderDelivery, orderDiscount). */
export function orderItems(order: Order | null | undefined): OrderItem[] {
  const details = (order?.details ?? {}) as Record<string, any>;
  return Object.keys(details)
    .filter((key) => key !== "totalPrice" && details[key] && typeof details[key] === "object" && !isDeliveryLine(key, details[key]) && !isDiscountLine(key, details[key]))
    .map((key) => {
      const line = details[key];
      const product = line.product ?? {};
      const images: unknown[] = Array.isArray(product.images) ? product.images : [];
      const main = images[num(product.mainImageIndex) ?? 0] ?? images[0];
      return {
        productId: key,
        title: typeof product.title === "string" && product.title ? product.title : "Product",
        quantity: num(line.quantity) ?? 0,
        pricePerUnit: num(line.pricePerUnit),
        totalProductPrice: num(line.totalProductPrice),
        catalogueId: typeof line.catalogueId === "string" ? line.catalogueId : "",
        image: typeof main === "string" && main ? main : undefined,
        product,
      };
    });
}

/** An item's title on screen. The same as `title`, but for the word used when the order has none. */
export function shownItemTitle(item: OrderItem): string {
  return typeof item.product?.title === "string" && item.product.title ? item.title : t("Product");
}

/** The order's delivery fee line (delivery/model.ts), when it has one: "Delivery to Poland" and what it cost. */
export function orderDelivery(order: Order | null | undefined): { title: string; total: number | undefined } | null {
  const details = (order?.details ?? {}) as Record<string, any>;
  const key = Object.keys(details).find((k) => k !== "totalPrice" && details[k] && typeof details[k] === "object" && isDeliveryLine(k, details[k]));
  if (!key) return null;
  const title: unknown = details[key].product?.title;
  return { title: typeof title === "string" && title ? title : "Delivery", total: num(details[key].totalProductPrice) };
}

/** The delivery fee line's title on screen: the order has it in English, the country included. */
export function shownOrderDelivery(order: Order, title: string): string {
  const details = (order.details ?? {}) as Record<string, any>;
  const line = Object.keys(details).find((k) => k !== "totalPrice" && isDeliveryLine(k, details[k]));
  const country: unknown = (order.delivery?.shippingAddress as Record<string, unknown> | undefined)?.country;
  return shownDeliveryTitle({ product: { ...details[line ?? ""]?.product, title } } as CartLine, typeof country === "string" ? country : "");
}

/**
 * The order's discount line (discounts/apply.ts), when it has one: "Discount
 * SPRING10: 10% off", what it took off (a positive number), and the code and
 * discount it names, for the seller's check (discounts/verify.ts).
 */
export function orderDiscount(
  order: Order | null | undefined
): { title: string; amount: number | undefined; code?: string; id?: string; percent?: number; freeDelivery?: boolean } | null {
  const details = (order?.details ?? {}) as Record<string, any>;
  const key = Object.keys(details).find((k) => k !== "totalPrice" && details[k] && typeof details[k] === "object" && isDiscountLine(k, details[k]));
  if (!key) return null;
  const product = details[key].product ?? {};
  const info = (product.discount ?? {}) as Record<string, unknown>;
  const total = num(details[key].totalProductPrice);
  return {
    title: typeof product.title === "string" && product.title ? product.title : "Discount",
    amount: total === undefined ? undefined : Math.abs(total),
    ...(typeof info.code === "string" && info.code && { code: info.code }),
    ...(typeof info.id === "string" && info.id && { id: info.id }),
    ...(typeof info.percent === "number" && { percent: info.percent }),
    ...(info.freeDelivery === true && { freeDelivery: true }),
  };
}

/** The discount line's title on screen: in the app's language when it is the one the app writes, else as the order has it. */
export function shownOrderDiscount({ title, code, percent = 0, freeDelivery }: { title: string; code?: string; percent?: number; freeDelivery?: boolean }): string {
  if (title === "Discount") return t("Discount");
  const discount = { percent, ...(freeDelivery && { freeDelivery }) };
  return title === discountTitle(discount, code) ? shownDiscountTitle(discount, code) : title;
}

/** "Mug × 2, Poster", or "Mug × 2 and 3 more". */
export function itemSummary(items: OrderItem[], max = 2): string {
  if (items.length === 0) return t("No items");
  const part = items.slice(0, max).map((i) => (i.quantity > 1 ? `${shownItemTitle(i)} × ${i.quantity}` : shownItemTitle(i)));
  const rest = items.length - part.length;
  return rest > 0 ? tn(rest, "{items} and {n} more", "{items} and {n} more", { items: part.join(", ") }) : part.join(", ");
}

export function itemCount(items: OrderItem[]): number {
  return items.reduce((sum, i) => sum + (i.quantity || 0), 0);
}

/** The order total as written (`payment.total`, else `details.totalPrice`). */
export function orderTotal(order: Order | null | undefined): number | string | undefined {
  return order?.payment?.total ?? order?.details?.totalPrice;
}

/** The coin the order was paid in: a ticker, or ASSET:<id>. */
export function orderCoin(order: Order | null | undefined): string {
  return order?.payment?.currency || "QORT";
}

/** Lets AmountTag name an asset the order was paid in. */
export function orderCoinSettings(order: Order | null | undefined): ShopCoinSettings | null {
  const assetId = assetIdOf(orderCoin(order)) ?? order?.payment?.assetId ?? null;
  if (assetId === null || assetId === undefined) return null;
  return { acceptedAssets: [{ id: assetId, name: order?.payment?.assetName || t("Asset #{id}", { id: assetId }) }] };
}

/** Every product digital: no delivery address (the original's check). */
export function isDigitalOrder(order: Order | null | undefined): boolean {
  const lines: CartLine[] = orderItems(order).map((i) => ({
    productId: i.productId,
    catalogueId: i.catalogueId,
    quantity: i.quantity,
    product: i.product,
  }));
  return isDigitalOnly(lines);
}

export function formatOrderDate(timestamp: number | undefined): string {
  if (!timestamp) return "";
  try {
    return formatDate(new Date(timestamp), { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return "";
  }
}

export interface AddressLine {
  /** In English, for addressLabelText and other checks; tr(label) on screen. */
  label: string;
  value: string;
}

/** The delivery address as labelled lines (state for the United States, region elsewhere). */
/** The address as a label wants it: name, street, "city, region postcode", country (no delivery note). */
export function addressLabelText(lines: readonly AddressLine[]): string {
  const of = (label: string) => lines.find((l) => l.label === label)?.value ?? "";
  const town = [of("City"), [of("State") || of("Region"), of("Postcode")].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [of("Name"), of("Street address"), town, of("Country")].filter(Boolean).join("\n");
}

export function deliveryLines(order: Order | null | undefined): AddressLine[] {
  const delivery = order?.delivery;
  if (!delivery) return [];
  const a = (delivery.shippingAddress ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const lines: AddressLine[] = [
    { label: msg("Name"), value: text(delivery.customerName) },
    { label: msg("Street address"), value: text(a.streetAddress) },
    { label: msg("City"), value: text(a.city) },
    { label: a.state !== undefined ? msg("State") : msg("Region"), value: text(a.state ?? a.region) },
    { label: msg("Country"), value: text(a.country) },
    { label: msg("Postcode"), value: text(a.zipCode) },
    { label: msg("Delivery note"), value: text(a.deliveryNote) },
  ];
  return lines.filter((l) => l.value);
}
