/**
 * A shop's cart as the cart page shows it: each line with its product (from
 * the catalogue it was added from) and whether it can be bought. Pure, so the
 * rules are tested on their own. Prices are never computed here: the page
 * uses money/pricing.ts and money/checkout.ts for every amount.
 */
import type { Cart } from "../../state/features/cartSlice";
import type { Catalogue } from "../../state/features/globalSlice";
import type { Product } from "../../state/features/storeSlice";
import type { CartLine, OrderDetails } from "../../money/order";
import { priceCheckout, type CheckoutShop } from "../../money/checkout";
import { unitPrice } from "../../money/pricing";
import { shopAssets, type ShopAsset } from "../../money/coins";
import type { LoadPhase } from "./useRetryingLoads";
import { t, tn } from "../../i18n/i18n";

export type LineState =
  /** Loaded and for sale: goes to checkout. */
  | "ready"
  /** The seller marked it out of stock or retired it. */
  | "unavailable"
  /** Its catalogue no longer lists it. */
  | "gone"
  /** Its catalogue is on its way. */
  | "loading"
  /** Its catalogue isn't on this node yet; asking again (2, 4, 8 s). */
  | "fetching"
  /** Its catalogue couldn't be fetched after the retries. */
  | "failed";

export interface CartViewLine {
  productId: string;
  catalogueId: string;
  quantity: number;
  /** The product as its catalogue holds it (stored in the order as is); null until loaded. */
  product: Product | null;
  state: LineState;
  /** Units left of a counted product (stock/model.ts), once read. */
  stockLeft?: number;
  /** Counted and none left: left out of checkout as Sold out. */
  soldOut?: boolean;
}

/** The shop as checkout needs it, plus what the cart shows. */
export interface CartShop extends CheckoutShop {
  logo?: string;
  /** Where it ships (constants/shipping.ts): checked against the delivery country, and in the US its state. */
  shippingCountries?: string[];
  shippingStates?: string[];
  shipsTo?: string;
  /** Dispatch time, returns and terms, shown before paying (shop/policies.ts reads it safely). */
  policies?: unknown;
  /** Away until a day (shop/away.ts reads it safely). */
  away?: unknown;
  /** The languages its seller answers in (shop/languages.ts reads them safely). */
  languages?: unknown;
}

/** Only products the seller marks AVAILABLE can be bought, as in the original's product card. */
export function isForSale(product: Product | null | undefined): boolean {
  return product?.status === "AVAILABLE";
}

/**
 * The catalogue for a line, if it is loaded and belongs to the shop's owner.
 * The map is keyed by identifier only, and another name can publish the same
 * identifier (https://github.com/SJQortal/Q-Apps-Plus/blob/main/docs/QORTAL.md → pitfall 15): such a copy never prices a line.
 */
export function catalogueFor(
  catalogues: Record<string, Catalogue>,
  catalogueId: string,
  owner: string | null
): Catalogue | null {
  const catalogue = catalogues[catalogueId];
  if (!catalogue || typeof catalogue.products !== "object" || !catalogue.products) return null;
  if (catalogue.user && owner && catalogue.user !== owner) return null;
  return catalogue;
}

/**
 * The cart's lines in the cart's order, which is also the order's line order.
 * `catalogues` is a map by identifier (checked against the cart's owner), or
 * a lookup that already returns the owner's own copy.
 */
export function cartViewLines(
  cart: Cart,
  catalogues: Record<string, Catalogue> | ((catalogueId: string) => Catalogue | null),
  phaseOf: (catalogueId: string) => LoadPhase
): CartViewLine[] {
  return Object.keys(cart.orders).map((key) => {
    const order = cart.orders[key];
    const base = { productId: order.productId, catalogueId: order.catalogueId, quantity: order.quantity };
    const catalogue =
      typeof catalogues === "function"
        ? catalogues(order.catalogueId)
        : catalogueFor(catalogues, order.catalogueId, cart.storeOwner);
    if (!catalogue) {
      const phase = cart.storeOwner ? phaseOf(order.catalogueId) : "failed";
      const state: LineState =
        phase === "gone" ? "gone" : phase === "failed" ? "failed" : phase === "retrying" ? "fetching" : "loading";
      return { ...base, product: null, state };
    }
    const product = catalogue.products[order.productId] ?? null;
    if (!product) return { ...base, product: null, state: "gone" };
    return { ...base, product, state: isForSale(product) ? "ready" : "unavailable" };
  });
}

/** The lines with what's left of their counted products (`left` by product id, stock/notes.ts): none left is out of checkout. */
export function withLineStock(lines: CartViewLine[], left: ReadonlyMap<string, number>): CartViewLine[] {
  if (left.size === 0) return lines;
  return lines.map((line) => {
    const units = line.state === "ready" ? left.get(line.productId) : undefined;
    if (units === undefined) return line;
    return units <= 0 ? { ...line, state: "unavailable", stockLeft: 0, soldOut: true } : { ...line, stockLeft: units };
  });
}

/** A line asking for more than is left of its counted product. */
export function isOverStock(line: CartViewLine): boolean {
  return line.state === "ready" && line.stockLeft !== undefined && line.quantity > line.stockLeft;
}

/** What goes to checkout: the lines that are for sale, in the cart's order. */
export function checkoutLinesOf(lines: CartViewLine[]): CartLine[] {
  return lines
    .filter((line) => line.state === "ready" && line.product)
    .map((line) => ({
      productId: line.productId,
      catalogueId: line.catalogueId,
      quantity: line.quantity,
      product: line.product,
    }));
}

/** Lines still on their way (checkout waits for them). */
export function isLoadingLine(line: CartViewLine): boolean {
  return line.state === "loading" || line.state === "fetching";
}

/** Lines that can't be bought now and are left out of checkout. */
export function isLeftOut(line: CartViewLine): boolean {
  return line.state === "unavailable" || line.state === "gone" || line.state === "failed";
}

export function itemCount(lines: { quantity: number }[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

/**
 * A store as Redux or QDN holds it, as checkout's shop (the fields the
 * original passed, plus assets). Anyone can publish a STORE, so fields of the
 * wrong type are dropped here rather than rendered or paid to.
 */
export function cartShopFrom(storeId: string, owner: string, store: any): CartShop {
  const assets: ShopAsset[] | undefined = Array.isArray(store?.acceptedAssets) ? shopAssets(store) : undefined;
  const foreign: unknown = store?.foreignCoins;
  return {
    id: storeId,
    title: typeof store?.title === "string" ? store.title : undefined,
    owner,
    supportedCoins: Array.isArray(store?.supportedCoins)
      ? store.supportedCoins.filter((coin: unknown): coin is string => typeof coin === "string")
      : undefined,
    foreignCoins:
      foreign && typeof foreign === "object" && !Array.isArray(foreign)
        ? Object.fromEntries(Object.entries(foreign).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
        : undefined,
    acceptedAssets: assets,
    logo: typeof store?.logo === "string" ? store.logo : undefined,
    ...(Array.isArray(store?.shippingCountries) && { shippingCountries: store.shippingCountries.filter((c: unknown): c is string => typeof c === "string") }),
    ...(Array.isArray(store?.shippingStates) && { shippingStates: store.shippingStates.filter((c: unknown): c is string => typeof c === "string") }),
    ...(typeof store?.shipsTo === "string" && { shipsTo: store.shipsTo }),
    ...(store?.policies && typeof store.policies === "object" && { policies: store.policies }),
    ...(store?.away && typeof store.away === "object" && { away: store.away }),
    ...(Array.isArray(store?.languages) && { languages: store.languages }),
  };
}

export type PricedLines =
  | { ok: true; amount: string; details: OrderDetails }
  /**
   * empty: nothing to buy; rate: the coin's rate is on its way; no-rate: the
   * node has no rate for the coin; price: a line has no price in the coin.
   */
  | { ok: false; reason: "empty" | "rate" | "no-rate" | "price"; missing: string[] };

/**
 * The total checkout would charge for `lines` in `coin`, from the checkout
 * service itself (money/checkout.ts priceCheckout: the amount Hub is asked
 * to send). When a line has no price in the coin, says which ones, and
 * whether the coin's rate is still on its way or not to be had.
 */
export function priceLines(
  lines: CartLine[],
  coin: string,
  rate: number | null,
  rateLoading: boolean,
  rateError = false
): PricedLines {
  if (lines.length === 0) return { ok: false, reason: "empty", missing: [] };
  const missing = lines
    // Checkout stops on a missing or zero price (money/order.ts buildOrderDetails); name those lines.
    .filter((line) => !unitPrice(line.product, coin, rate))
    .map((line) => String(line.product?.title ?? t("An item")));
  if (missing.length > 0) return { ok: false, reason: rateLoading ? "rate" : rateError ? "no-rate" : "price", missing };
  try {
    const { amount, details } = priceCheckout(lines, coin, rate);
    return { ok: true, amount, details };
  } catch {
    return { ok: false, reason: "price", missing: [] };
  }
}

/**
 * Why a shop's cart can't be checked out right now (the reason shown under
 * its Check out), or undefined when it can: signed out or without a name
 * (`gateReason`), the shop not loaded or deleted, items still loading, or
 * nothing in it for sale.
 */
export function checkoutBlock(
  view: { shop: CartShop | null; shopPhase: LoadPhase; lines: CartViewLine[] },
  gateReason?: string
): string | undefined {
  if (gateReason) return gateReason;
  if (!view.shop) {
    if (view.shopPhase === "gone") return t("This shop was deleted.");
    if (view.shopPhase === "failed") return t("This shop couldn't be loaded.");
    return t("Waiting for the shop to load…");
  }
  if (view.lines.some(isLoadingLine)) return t("Loading your items…");
  if (checkoutLinesOf(view.lines).length === 0) return t("Nothing here can be bought right now.");
  const over = view.lines.find(isOverStock);
  if (over) {
    return tn(over.stockLeft ?? 0, "Only {n} of {item} is left: lower its quantity.", "Only {n} of {item} are left: lower its quantity.", {
      item: over.product?.title?.trim() || t("an item"),
    });
  }
  return undefined;
}

/** Which items have no price in the coin: "Mug, Poster have no price in ARRR." */
export function noPriceText(missing: string[], coin: string): string {
  if (missing.length === 0) return t("An item has no price in {coin}.", { coin });
  const items = missing.join(", ");
  return missing.length === 1 ? t("{item} has no price in {coin}.", { item: items, coin }) : t("{items} have no price in {coin}.", { items, coin });
}

/** A sentence to go inside another one: without its full stop. */
export function withoutFullStop(sentence: string): string {
  return sentence.replace(/[.。]\s*$/, "");
}

/** `ab12cd…9f3c2a`: enough of an address to recognise it. */
export function shortAddress(address: string): string {
  return address.length > 18 ? `${address.slice(0, 8)}…${address.slice(-6)}` : address;
}
