/**
 * Bids on QDN (auctions/rules.ts says which count). A bid is a DOCUMENT the
 * bidder publishes under their own name:
 *
 *   identifier `q-store-bid-<shortStoreId>-<productUid>-<uid6>` (the product
 *   id's own uid, so every bid on a product shares the prefix; at most 55
 *   characters), JSON `{v: 1, productId, storeId, seller, amount, coin:
 *   "QORT", created}`, `filename: "bid.json"`, metadata `title: "Bid"`,
 *   `description: "bid:<amount>;to:<seller, URI-encoded>"` (the amount in
 *   plain decimals).
 *
 * The amount and the seller are in the metadata, so one search (pages of
 * 100, every name) reads every bid without fetching each. A bid counts only
 * for the seller it names: another name's copy of the shop and product (short
 * shop ids aren't unique) never shares its bids. Who bid and when are the
 * search row's (the publishing name, Core's `created`), never the JSON's. A
 * bid republished later (`updated` after `created`, a change or a delete) is
 * marked `edited` and doesn't count, nor does one that no block had in time
 * (auctions/confirm.ts). Name auctions' bids are read the same way
 * (names/auctions.ts).
 */
import { BID_BASE, PRODUCT_BASE } from "../qdn/identifiers";
import { jsonToBase64 } from "../qdn/payloads";
import { fetchMetadata } from "../qdn/publishes";
import { QDN_SEARCH_TTL_MS, searchQdnAll, type QdnResourceSummary } from "../qdn/search";
import { countBids, lastBlockTime, type CountedBids, type UnreadBid } from "./confirm";
import { amountString, roundQort, type AuctionTerms, type Bid } from "./rules";

/** The prefix every bid on the product starts with, from its id `q-store-product-<short>-<uid>`. */
export function bidPrefix(productId: string): string {
  const rest = productId.startsWith(`${PRODUCT_BASE}-`) ? productId.slice(PRODUCT_BASE.length + 1) : productId;
  return `${BID_BASE}-${rest}-`;
}

export function buildBidPublish(args: { name: string; productId: string; storeId: string; seller: string; amount: number; uid: string; now: number }) {
  const amount = roundQort(args.amount);
  const identifier = `${bidPrefix(args.productId)}${args.uid}`;
  return {
    identifier,
    request: {
      action: "PUBLISH_QDN_RESOURCE" as const,
      name: args.name,
      service: "DOCUMENT",
      identifier,
      filename: "bid.json",
      data64: jsonToBase64({ v: 1, productId: args.productId, storeId: args.storeId, seller: args.seller, amount, coin: "QORT", created: args.now }),
      title: "Bid",
      description: bidDescription(amount, args.seller),
    },
  };
}

/** The metadata description of a bid: its amount, and the seller it is for. */
export function bidDescription(amount: number, seller: string): string {
  return `bid:${amountString(amount)};to:${encodeURIComponent(seller)}`;
}

const AMOUNT = /^bid:(\d{1,9}(?:\.\d{1,8})?);to:(\S{1,200})$/;

function decoded(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** Whether a row is published where bids are: under this exact prefix, then a uid. */
function isBidRow(row: QdnResourceSummary, prefix: string): boolean {
  return !!row?.name && typeof row.identifier === "string" && row.identifier.startsWith(prefix) && /^[A-Za-z0-9]{1,16}$/.test(row.identifier.slice(prefix.length));
}

/** The bids among search rows: this exact prefix, an amount and `seller` in the metadata (a product's seller, or a name auction's name). */
export function bidsFromRows(rows: readonly QdnResourceSummary[], prefix: string, seller: string): Bid[] {
  const bids: Bid[] = [];
  for (const row of rows) {
    if (!isBidRow(row, prefix)) continue;
    const match = AMOUNT.exec(row.metadata?.description?.trim() ?? "");
    const created = Number(row.created);
    if (!match || decoded(match[2]) !== seller || !Number.isFinite(created) || created <= 0) continue;
    const updated = Number(row.updated);
    bids.push({
      id: row.identifier,
      bidder: row.name,
      amount: Number(match[1]),
      created,
      ...(row.latestSignature && { signature: row.latestSignature }),
      ...(Number.isFinite(updated) && updated > created && { edited: true }),
    });
  }
  return bids;
}

export interface BidsRead extends CountedBids {
  /** At most 1,000 rows are read: false when there are more (bidding and paying stop then, as the result could be wrong). */
  complete: boolean;
  /** When the node's last block was made as the bids were read (null: it couldn't say). */
  upTo: number | null;
  /** Which read it is: one with a higher number asked the node later. */
  nth: number;
}

type BidRows = Pick<BidsRead, "complete" | "upTo"> & { rows: QdnResourceSummary[] };

interface KeptRows {
  nth: number;
  at: number;
  read: Promise<BidRows>;
}

/** Rows and `upTo` are kept together: with a newer `upTo`, bids missing in older rows would be taken for none. */
const kept = new Map<string, KeptRows>();
let reads = 0;

/** After a bid from here (and for tests): the next read asks the node. */
export function forgetBids(): void {
  kept.clear();
}

function rowsUnder(prefix: string, fresh = false): KeptRows {
  const hit = kept.get(prefix);
  // Either way: this device's clock can have been set back since.
  if (!fresh && hit && Math.abs(Date.now() - hit.at) < QDN_SEARCH_TTL_MS) return hit;
  const read = (async () => {
    // Before the bids: a node that is behind can catch up between the two.
    const upTo = await lastBlockTime().catch(() => null);
    const search = await searchQdnAll(
      { service: "DOCUMENT", identifier: prefix, prefix: true, includemetadata: true, reverse: false },
      { pageSize: 100, maxPages: 10, fresh: true }
    );
    return { ...search, upTo };
  })();
  const entry = { nth: ++reads, at: Date.now(), read };
  kept.set(prefix, entry);
  read.catch(() => kept.get(prefix) === entry && kept.delete(prefix));
  return entry;
}

/**
 * The rows dated while the auction can have run. A late bid moves the end, so
 * every row is taken for a bid here; whatever comes after that can't count.
 */
function datedWithin(rows: readonly QdnResourceSummary[], terms: AuctionTerms): Set<QdnResourceSummary> {
  const extendMs = terms.extendMinutes * 60_000;
  const dated = new Set<QdnResourceSummary>();
  let end = terms.end;
  for (const row of [...rows].sort((a, b) => Number(a.created) - Number(b.created))) {
    const at = Number(row.created);
    if (!(at >= terms.start && at <= end)) continue;
    dated.add(row);
    if (at >= end - extendMs) end = at + extendMs;
  }
  return dated;
}

/**
 * A search can list a bid before the node has its metadata. Such rows with it
 * where the node finds it, and those it doesn't: they could count, for an
 * amount nobody here knows yet.
 */
async function withMetadata(rows: readonly QdnResourceSummary[], terms: AuctionTerms, seller: string): Promise<{ rows: QdnResourceSummary[]; unread: UnreadBid[] }> {
  const dated = datedWithin(rows, terms);
  const unread: UnreadBid[] = [];
  const full = await Promise.all(
    rows.map(async (row) => {
      // One by the seller, changed since or voided never counts, whatever it says.
      if (row.metadata || !dated.has(row) || row.name === seller || Number(row.updated) > Number(row.created) || terms.voided?.includes(row.identifier)) return row;
      const metadata = await fetchMetadata(row);
      if (metadata === undefined) unread.push({ id: row.identifier, bidder: row.name, created: Number(row.created), signature: row.latestSignature });
      return metadata ? { ...row, metadata } : row;
    })
  );
  return { rows: full, unread };
}

/** The bids under an exact prefix that name `seller`, and what the chain says of them. Past the cache when `fresh`. */
export async function readBids(prefix: string, seller: string, terms: AuctionTerms, options: { fresh?: boolean } = {}): Promise<BidsRead> {
  const { nth, read } = rowsUnder(prefix, options.fresh);
  const { rows, complete, upTo } = await read;
  const listed = await withMetadata(rows.filter((row) => isBidRow(row, prefix)), terms, seller);
  const counted = await countBids(terms, seller, { bids: bidsFromRows(listed.rows, prefix, seller), unread: listed.unread }, upTo);
  return { ...counted, complete, upTo, nth };
}

/** Every bid on the seller's product (see BidsRead). */
export function fetchBids(productId: string, seller: string, terms: AuctionTerms, options: { fresh?: boolean } = {}): Promise<BidsRead> {
  return readBids(bidPrefix(productId), seller, terms, options);
}
