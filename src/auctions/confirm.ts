/**
 * Which bids count, by the chain. A bid's time is the one its publisher
 * signed into the transaction, and Core accepts times up to a day old, so
 * someone signing their own transactions could date a bid before it was
 * placed (even before the end, after the auction closed). Its block can't be
 * backdated: a bid counts only if a block had it within CONFIRM_GRACE_MS of
 * the time it claims.
 *
 * Every bid that counts is checked, not only the leading one: one below it
 * can have moved the end, or set the least that the next had to reach. And
 * until the node has a block from CONFIRM_GRACE_MS after the end, it can
 * still get a bid that counts, so no result is final before that. Where the
 * node can't say, the result can't be told: nobody pays, or hands a name
 * over, on a guess.
 *
 * The Names app decides name auctions the same way, so both name the same
 * winner.
 *
 * Calls: each such bid's transaction (qdn/publishes.ts) and its block, once.
 */
import { fetchPublishTx } from "../qdn/publishes";
import { limiter } from "../utils/limiter";
import { within } from "../utils/within";
import { auctionState, type AuctionTerms, type Bid } from "./rules";

export const CONFIRM_GRACE_MS = 10 * 60_000;
/** A bid whose amount no node gives keeps the result open for this long after the end, and no longer. */
export const UNREAD_WAIT_MS = 86_400_000;
/** Core drops a transaction that no block took in 24 hours; an hour less here, as its last block is a little behind its clock. */
const DROPPED_AFTER_MS = 23 * 3_600_000;
/** The bids are shown without waiting longer for what the chain says of one. */
const CHECK_WAIT_MS = 5_000;

/** A bid whose amount the node hasn't got yet. */
export type UnreadBid = Omit<Bid, "amount">;

const blocks = new Map<number, Promise<number>>();
const queue = limiter(6);

/** For tests. */
export function resetConfirmCaches(): void {
  blocks.clear();
}

async function timeOf(block: string): Promise<number> {
  const response = await fetch(`/blocks/${block}`);
  const time = response.ok ? ((await response.json()) as { timestamp?: unknown } | null)?.timestamp : null;
  if (typeof time !== "number") throw new Error(`The node couldn't give a block (${response.status})`);
  return time;
}

/** When the node's last block was made: one that is behind doesn't have the later ones yet. Rejects when it can't say. */
export function lastBlockTime(): Promise<number> {
  return timeOf("last");
}

function blockTime(height: number): Promise<number> {
  let hit = blocks.get(height);
  if (!hit) {
    hit = queue(() => timeOf(`byheight/${height}`));
    blocks.set(height, hit);
    hit.catch(() => blocks.delete(height));
  }
  return hit;
}

/** Anyone can publish under an identifier, so a bid is its publisher's too. */
export function isSameBid(a: Pick<Bid, "id" | "bidder">, b: Pick<Bid, "id" | "bidder">): boolean {
  return a.id === b.id && a.bidder === b.bidder;
}

/** Whether a bid that is in no block up to `upTo` can still get into one in time. */
export function canStillCount(bid: Pick<Bid, "created">, upTo: number | null): boolean {
  return upTo === null || upTo < bid.created + CONFIRM_GRACE_MS;
}

/** Whether a block had it in time; null when that can't be told (yet). */
async function wasInTime(bid: Pick<Bid, "created" | "signature">, upTo: number | null): Promise<boolean | null> {
  if (!bid.signature) return null;
  try {
    const tx = await fetchPublishTx(bid.signature);
    if (typeof tx?.blockHeight === "number") return (await blockTime(tx.blockHeight)) <= bid.created + CONFIRM_GRACE_MS;
    if (!tx && (upTo === null || upTo < bid.created + DROPPED_AFTER_MS)) return null;
    return canStillCount(bid, upTo) ? null : false;
  } catch {
    return null;
  }
}

export interface CountedBids {
  /** Without those that no block had in time. */
  bids: Bid[];
  /** The ones left out for that. */
  late: Bid[];
  /** Those whose amounts the node hasn't got, and that could count. */
  unread: UnreadBid[];
  /** It ended, and each bid that counts was in time: no other one can count now. */
  final: boolean;
}

/**
 * What the chain says of an auction's bids. `upTo` is when the node's last
 * block was made, asked for before the bids were read, so that nothing from
 * up to then is missing in them; null when it couldn't say. Each bid left out
 * can let others in, so this goes on until every bid that counts is checked.
 */
export async function countBids(
  terms: AuctionTerms,
  seller: string,
  read: { bids: readonly Bid[]; unread: readonly UnreadBid[] },
  upTo: number | null
): Promise<CountedBids> {
  const answers = new Map<UnreadBid, boolean | null>();
  for (;;) {
    const bids = read.bids.filter((bid) => answers.get(bid) !== false);
    // The bids that count, and the end, are the same whatever the time is.
    const state = auctionState(terms, bids, 0, seller);
    const candidates = read.unread.filter((bid) => bid.created >= terms.start && bid.created <= state.end);
    const open = [...state.accepted, ...candidates].filter((bid) => !answers.has(bid));
    if (open.length === 0) {
      const unread = candidates.filter((bid) => answers.get(bid) !== false);
      const isPast = (ms: number) => upTo !== null && upTo >= state.end + ms;
      return {
        bids,
        late: read.bids.filter((bid) => answers.get(bid) === false),
        unread,
        final: isPast(CONFIRM_GRACE_MS) && state.accepted.every((bid) => answers.get(bid)) && (unread.length === 0 || isPast(UNREAD_WAIT_MS)),
      };
    }
    await Promise.all(open.map(async (bid) => answers.set(bid, await within(wasInTime(bid, upTo), CHECK_WAIT_MS, null))));
  }
}
