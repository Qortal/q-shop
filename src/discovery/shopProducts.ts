/**
 * Whether a shop has anything for sale, for the home page's "Hide shops
 * without products", ticked by default (Simon, 2026-12-19: that day 45 of
 * the 121 shops a mainnet node listed had nothing a buyer could see).
 *
 * Most shops are settled by the search of the product indexes the home page
 * already makes for its sorts (discovery/activity.ts): a shop without an
 * index, or with one too small to hold a product, has none. The rest are
 * settled by reading the index when the shop's card comes into view, counting
 * what the shop page would list before its catalogues load (pages/Store/
 * shopData isListed): retired products don't count, and deleted ones are no
 * longer in the index. A shop whose index can't be read stays listed.
 */
import { useSyncExternalStore } from "react";
import { dataContainerIdentifier } from "../qdn/identifiers";
import { QdnDeletedError, fetchQdnJson } from "../qdn/search";
import { isListed, productRowsFromContainer } from "../pages/Store/shopData";
import type { ActivityIndex } from "./activity";
import { shopKey, type ShopEntry } from "./shopIndex";

/**
 * Below this an index has no room for a product: one product's entry alone
 * is about 160 bytes. On a mainnet node on 2026-12-19, every index without a
 * product was 176 bytes or less (one of 1 kB kept a record of deleted
 * products), and the smallest with one was 496.
 */
export const EMPTY_INDEX_MAX_BYTES = 200;

/** One read of a shop's index, for the version (its QDN `updated`) the search reported. */
export type ProductsRead =
  | { status: "loading"; updated: number }
  | { status: "ready"; updated: number; listed: boolean }
  | { status: "failed"; updated: number };

/** "none" hides the shop; "unknown" keeps it listed until its index is read. */
export type ShopProducts = "some" | "none" | "unknown";

const reads = new Map<string, ProductsRead>();
const listeners = new Set<() => void>();
let version = 0;
/** Bumped by resetShopProducts (between tests): a read begun before it writes nothing. */
let generation = 0;

/** A lookup that is a new object whenever any read changes, for memo dependencies. */
export interface ShopProductsSnapshot {
  version: number;
  get: (key: string) => ProductsRead | undefined;
}

const lookup = (key: string) => reads.get(key);
let snapshot: ShopProductsSnapshot = { version, get: lookup };

function changed(): void {
  version += 1;
  snapshot = { version, get: lookup };
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The last read of a shop's index. */
export function getShopProductsRead(key: string): ProductsRead | undefined {
  return reads.get(key);
}

/** Whether an index lists a product the shop page would show. */
export function listsProducts(index: unknown): boolean {
  const container = index && typeof index === "object" && !Array.isArray(index) ? (index as { products?: unknown }) : null;
  return productRowsFromContainer(container).some((row) => isListed(row, {}));
}

/** What the home page knows of a shop's products: its index once read, else what the search says. */
export function shopProducts(shop: Pick<ShopEntry, "key">, activity: ActivityIndex, read: ProductsRead | undefined): ShopProducts {
  const index = activity.byShop.get(shop.key);
  // Past 500 indexes the search stops short: a shop it didn't reach could have any.
  if (!index) return activity.complete ? "none" : "unknown";
  if (read?.status === "ready" && read.updated >= index.updated) return read.listed ? "some" : "none";
  return index.size < EMPTY_INDEX_MAX_BYTES ? "none" : "unknown";
}

/** The index version a card reads to settle its shop, or undefined when the search settles it. */
export function indexToRead(shop: Pick<ShopEntry, "key">, activity: ActivityIndex): number | undefined {
  const index = activity.byShop.get(shop.key);
  return index && index.size >= EMPTY_INDEX_MAX_BYTES ? index.updated : undefined;
}

/**
 * Reads a shop's index, once per version: a newer `updated` reads it again
 * (bypassing the cache), and a read that failed isn't repeated for the same
 * version until a pull to refresh.
 */
export async function requestShopProducts(owner: string, storeId: string, updated: number): Promise<void> {
  const key = shopKey(owner, storeId);
  const current = reads.get(key);
  if (current && current.updated >= updated) return;
  const born = generation;
  reads.set(key, { status: "loading", updated });
  changed();
  let next: ProductsRead;
  try {
    const index = await fetchQdnJson<unknown>("DOCUMENT", owner, dataContainerIdentifier(storeId), { fresh: Boolean(current) });
    next = { status: "ready", updated, listed: listsProducts(index) };
  } catch (error) {
    next = error instanceof QdnDeletedError ? { status: "ready", updated, listed: false } : { status: "failed", updated };
  }
  if (generation !== born) return;
  reads.set(key, next);
  changed();
}

/** Pull to refresh: indexes that couldn't be read get another chance. */
export function forgetFailedShopProducts(): void {
  let dropped = false;
  for (const [key, read] of reads) {
    if (read.status === "failed") {
      reads.delete(key);
      dropped = true;
    }
  }
  if (dropped) changed();
}

/** Every read so far, re-rendering whenever one changes. */
export function useShopProductsSnapshot(): ShopProductsSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** For tests. */
export function resetShopProducts(): void {
  generation += 1;
  reads.clear();
  changed();
}
