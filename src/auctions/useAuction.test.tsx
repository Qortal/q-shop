import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { makeChain } from "../test/chain";
import type { BidsRead } from "./bids";
import type { AuctionTerms, Bid } from "./rules";
import { useAuction } from "./useAuction";

const NOW = Date.now();
const HOUR = 3_600_000;
const ended: AuctionTerms = { v: 1, start: NOW - 2 * HOUR, end: NOW - HOUR, startingBid: 10, extendMinutes: 0 };
const live: AuctionTerms = { ...ended, end: NOW + HOUR };

const bidBy = (bidder: string, created = ended.start + 1000): Bid => ({ id: `bid-${bidder}`, bidder, amount: 20, created });
/** What the node said, the `nth` time it was asked. */
const readOf = (bids: Bid[], nth: number, more: Partial<BidsRead> = {}): BidsRead => ({ bids, late: [], unread: [], final: true, complete: true, upTo: NOW, nth, ...more });

/** Bids that come in when the test says so. */
function slowly() {
  const asked: ((read: BidsRead) => void)[] = [];
  const reader = () => new Promise<BidsRead>((resolve) => asked.push(resolve));
  return { asked, reader, answer: (n: number, read: BidsRead) => act(async () => asked[n](read)) };
}

describe("following an auction", () => {
  it("goes by the bids it asked for last, in whatever order they come in", async () => {
    const { asked, reader, answer } = slowly();
    const { result } = renderHook(() => useAuction("A", ended, "Seller", reader));
    act(() => void result.current.refresh());
    expect(asked).toHaveLength(2);
    await answer(1, readOf([bidBy("Second")], 2));
    expect(result.current.winner?.bidder).toBe("Second");
    await answer(0, readOf([bidBy("First")], 1));
    expect(result.current.winner?.bidder).toBe("Second");
  });

  it("goes by them too when this device's clock is set back in between", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    let names = ["First"];
    const chain = makeChain(NOW);
    vi.stubGlobal("fetch", async (url: string) => {
      const rows = names.map((name) => ({ name, service: "DOCUMENT", identifier: `q-store-bid-s-P-${name}`, created: ended.start + 1000, latestSignature: chain.publish(name, name, ended.start + 2000), metadata: { description: "bid:20;to:Seller" } }));
      return chain.answer(url) ?? { ok: true, status: 200, json: async () => rows };
    });
    const { result } = renderHook(() => useAuction("q-store-product-s-P", ended, "Seller"));
    await waitFor(() => expect(result.current.winner?.bidder).toBe("First"));
    vi.setSystemTime(NOW - HOUR / 2);
    names = ["Second"];
    await act(() => result.current.refresh());
    expect(result.current.winner?.bidder).toBe("Second");
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("says that it asks again only while it does", async () => {
    let fails = false;
    const reading = (final: boolean) => async () => (fails ? Promise.reject(new Error("no answer")) : readOf([bidBy("First")], 1, { final }));
    const [settled, open] = [reading(true), reading(false)];
    const over = renderHook(() => useAuction("A", ended, "Seller", settled));
    const running = renderHook(() => useAuction("B", live, "Seller", open));
    await waitFor(() => expect(over.result.current.final && running.result.current.status === "ready").toBe(true));
    fails = true;
    await act(() => over.result.current.refresh());
    await act(() => running.result.current.refresh());
    expect(over.result.current.stale).toBe(false);
    expect(running.result.current.stale).toBe(true);
  });

  it("starts over when the auction's terms change, whatever was read or is on its way by the old ones", async () => {
    const { asked, reader, answer } = slowly();
    const { result, rerender } = renderHook(({ terms }) => useAuction("A", terms, "Seller", reader), { initialProps: { terms: ended } });
    await answer(0, readOf([bidBy("First")], 1));
    expect(result.current.winner?.bidder).toBe("First");
    act(() => void result.current.refresh());
    rerender({ terms: { ...ended, voided: ["bid-First"] } });
    expect(result.current).toMatchObject({ status: "loading", winner: null, final: false });
    expect(asked).toHaveLength(3);
    // Both from one search, as its rows are kept.
    await answer(2, readOf([bidBy("Second")], 2));
    expect(result.current.winner?.bidder).toBe("Second");
    await answer(1, readOf([bidBy("First")], 2));
    expect(result.current.winner?.bidder).toBe("Second");
  });

  it("shows a bid placed here until the node lists it, or no block can have it in time any more", async () => {
    const { reader, answer } = slowly();
    const { result } = renderHook(() => useAuction("A", live, "Seller", reader));
    const open = { final: false };
    await answer(0, readOf([], 1, open));
    const mine = bidBy("Me", NOW);
    act(() => result.current.notePlaced(mine));
    expect(result.current.shown.high).toBe(mine);
    expect(result.current.pending.has(mine)).toBe(true);
    expect(result.current.state.high).toBeNull();
    // Someone else's under the same identifier isn't it.
    act(() => void result.current.refresh());
    await answer(1, readOf([{ ...bidBy("Other", NOW - 1), id: mine.id }], 2, open));
    expect(result.current.pending.has(mine)).toBe(true);
    act(() => void result.current.refresh());
    await answer(2, readOf([], 3, { ...open, upTo: NOW + 10 * 60_000 }));
    expect(result.current.pending.size).toBe(0);
    expect(result.current.shown.high).toBeNull();
  });
});
