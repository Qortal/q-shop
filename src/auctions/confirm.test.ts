import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeChain, type Chain } from "../test/chain";
import { CONFIRM_GRACE_MS, countBids, UNREAD_WAIT_MS, type UnreadBid } from "./confirm";
import { auctionState, type AuctionTerms, type Bid } from "./rules";

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const GRACE = CONFIRM_GRACE_MS / MIN;
/** The auction's end, in minutes; the node has blocks up to the two hundredth. */
const END = 60;
const NOW = T0 + 200 * MIN;
const terms: AuctionTerms = { v: 1, start: T0, end: T0 + END * MIN, startingBid: 10, extendMinutes: 0 };

let chain: Chain;
beforeEach(() => {
  chain = makeChain(NOW);
  vi.stubGlobal("fetch", async (url: string) => chain.answer(url));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** A bid of `amount`, dated `at` minutes in, that a block had at `block` (null: none has it). */
function bid(bidder: string, amount: number, at: number, block: number | null = at + 1, uid = bidder): Bid {
  const id = `q-store-bid-s-P-${uid}`;
  return { id, bidder, amount, created: T0 + at * MIN, signature: chain.publish(bidder, id, block === null ? null : T0 + block * MIN) };
}

/** Who counts, who was left out for being late, and who wins; null when that isn't final. */
async function result(bids: Bid[], { rules = terms, unread = [], upTo = NOW }: { rules?: AuctionTerms; unread?: UnreadBid[]; upTo?: number | null } = {}) {
  const read = await countBids(rules, "Seller", { bids, unread }, upTo);
  if (!read.final) return null;
  const { winner } = auctionState(rules, read.bids, Infinity, "Seller");
  return { counted: read.bids.map((b) => b.bidder), late: read.late.map((b) => b.bidder), winner: winner?.bidder ?? null };
}

describe("the bids of an auction, by the chain", () => {
  it("count when a block had them within ten minutes", async () => {
    expect(await result([bid("Ann", 12, 10), bid("Bo", 20, 50, 50 + GRACE)])).toEqual({ counted: ["Ann", "Bo"], late: [], winner: "Bo" });
  });

  it("don't count when the chain had them later than they claim", async () => {
    // Dated inside the auction, in a block two hours after it ended.
    expect(await result([bid("Ann", 12, 10), bid("Late", 20, 50, 180)])).toEqual({ counted: ["Ann"], late: ["Late"], winner: "Ann" });
  });

  it("are told apart by who published them: anyone can take an identifier", async () => {
    const bids = [bid("Ann", 12, 10, 11, "AAA111"), bid("Late", 20, 50, 180, "AAA111")];
    expect(await result(bids)).toEqual({ counted: ["Ann"], late: ["Late"], winner: "Ann" });
  });

  it("are left out however many are late", async () => {
    const late = [1, 2, 3, 4, 5, 6].map((n) => bid(`Late${n}`, 10 + n * 10, 40 + n, 180));
    expect(await result([bid("Ann", 12, 10), ...late])).toMatchObject({ counted: ["Ann"], winner: "Ann" });
  });

  it("don't win after the end because a late one had moved it", async () => {
    const bids = [
      bid("Ann", 12, 10),
      // Dated just before the end, so that the next one, three minutes after it, seemed to be in time.
      bid("Late", 13, END - 1, 180),
      bid("Late", 14, END + 3, END + 4, "LATE02"),
    ];
    expect(await result(bids, { rules: { ...terms, extendMinutes: 5 } })).toMatchObject({ winner: "Ann" });
  });

  it("aren't kept from the reserve by a late one", async () => {
    expect(await result([bid("Late", 19.9, 30, 180), bid("Ann", 20, 40)], { rules: { ...terms, reserve: 20 } })).toMatchObject({ winner: "Ann" });
  });

  it("go on counting after a late one that seemed to buy it at once", async () => {
    const bids = [bid("Late", 100, 20, 180), bid("Ann", 12, 30)];
    expect(await result(bids, { rules: { ...terms, buyNow: 100 } })).toMatchObject({ winner: "Ann" });
  });

  it("aren't checked when they don't count anyway", async () => {
    // Too low, the seller's own, changed, voided, outside the auction's times: the node has none of their transactions.
    const other = (bidder: string, amount: number, at: number, more: Partial<Bid> = {}): Bid => ({ id: bidder, bidder, amount, created: T0 + at * MIN, signature: bidder, ...more });
    const bids = [bid("Ann", 12, 10), other("Low", 12.1, 20), other("Seller", 30, 20), other("Changed", 30, 20, { edited: true }), other("Voided", 30, 20), other("Before", 30, -1), other("After", 30, END + 1)];
    expect(await result(bids, { rules: { ...terms, voided: ["Voided"] } })).toMatchObject({ late: [], winner: "Ann" });
  });

  it("aren't final before the node has every block one can be in", async () => {
    const bids = [bid("Ann", 12, 10)];
    const last = T0 + (END + GRACE) * MIN;
    expect(await result(bids, { upTo: last - 1 })).toBeNull();
    expect(await result(bids, { upTo: null })).toBeNull();
    expect(await result(bids, { upTo: last })).toMatchObject({ winner: "Ann" });
    // One in the last minutes had moved the end.
    const rules = { ...terms, extendMinutes: 5 };
    bids.push(bid("Bo", 20, END - 1));
    expect(await result(bids, { rules, upTo: last + 4 * MIN - 1 })).toBeNull();
    expect(await result(bids, { rules, upTo: last + 4 * MIN })).toMatchObject({ winner: "Bo" });
  });

  it("count while they wait for a block that can still be in time", async () => {
    const read = { bids: [bid("Bo", 20, 30, null)], unread: [] };
    const counted = async (minute: number) => (await countBids(terms, "Seller", read, T0 + minute * MIN)).bids.length;
    expect(await counted(30 + GRACE - 0.1)).toBe(1);
    expect(await counted(30 + GRACE)).toBe(0);
  });

  it("are looked up again until a block has them", async () => {
    expect(await result([bid("Ann", 12, 10, null)], { upTo: T0 + 15 * MIN })).toBeNull();
    expect(await result([bid("Ann", 12, 10)])).toMatchObject({ winner: "Ann" });
  });

  it("can't be told when the node can't say, and are asked for again", async () => {
    const bids = [bid("Ann", 12, 10), bid("Late", 20, 50, 180)];
    chain.away.add(bids[1].signature!);
    expect(await result(bids)).toBeNull();
    chain.away.clear();
    expect(await result(bids)).toMatchObject({ winner: "Ann" });
    // A search row that names no transaction (Core before 6.1).
    expect(await result([{ ...bid("Bo", 30, 20), signature: undefined }])).toBeNull();
  });

  it("are waited for five seconds at most when the node doesn't answer", async () => {
    vi.useFakeTimers();
    const bids = [bid("Ann", 12, 10)];
    chain.silent.add(bids[0].signature!);
    const read = countBids(terms, "Seller", { bids, unread: [] }, NOW);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await read).toMatchObject({ bids, final: false });
    vi.useRealTimers();
  });

  it("are left out once the node has dropped them, as it does after a day in no block", async () => {
    const dropped = bid("Bo", 20, 50, null);
    const bids = [bid("Ann", 12, 10), dropped];
    chain.txs.delete(dropped.signature!);
    const after = (hours: number) => ({ upTo: dropped.created + hours * 60 * MIN });
    // Sooner than that, it is odd that the node doesn't know it.
    expect(await result(bids, after(22))).toBeNull();
    expect(await result(bids, after(24))).toEqual({ counted: ["Ann"], late: ["Bo"], winner: "Ann" });
  });

  describe("one whose amount the node hasn't got", () => {
    const missing = (at: number, block: number | null = at + 1): UnreadBid[] => {
      const { id, bidder, created, signature } = bid("Bo", 1, at, block);
      return [{ id, bidder, created, signature }];
    };
    const bids = () => [bid("Ann", 12, 10)];

    it("keeps the result open for a day", async () => {
      const unread = missing(50);
      expect(await result(bids(), { unread })).toBeNull();
      expect(await result(bids(), { unread, upTo: terms.end + UNREAD_WAIT_MS - 1 })).toBeNull();
      expect(await result(bids(), { unread, upTo: terms.end + UNREAD_WAIT_MS })).toMatchObject({ winner: "Ann" });
    });

    it("doesn't when it can't count, whatever it is", async () => {
      expect(await result(bids(), { unread: missing(-1) })).toMatchObject({ winner: "Ann" });
      expect(await result(bids(), { unread: missing(END + 1) })).toMatchObject({ winner: "Ann" });
      expect(await result(bids(), { unread: missing(50, 180) })).toMatchObject({ winner: "Ann" });
    });
  });
});
