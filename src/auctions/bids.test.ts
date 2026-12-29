import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { base64ToJson } from "../qdn/payloads";
import type { QdnResourceSummary } from "../qdn/search";
import { makeChain, type Chain } from "../test/chain";
import { bidDescription, bidPrefix, bidsFromRows, buildBidPublish, fetchBids, forgetBids } from "./bids";
import { auctionState, type AuctionTerms } from "./rules";

const PRODUCT = "q-store-product-my-shop-AbCdEf1234";

describe("bids on QDN", () => {
  it("are documents of the bidder's, under the product's own prefix, with the amount in the metadata", () => {
    expect(bidPrefix(PRODUCT)).toBe("q-store-bid-my-shop-AbCdEf1234-");
    const longest = buildBidPublish({ name: "Ann", productId: `q-store-product-${"s".repeat(25)}-AbCdEf1234`, storeId: "x", seller: "S", amount: 1, uid: "UID123", now: 1 });
    expect(longest.identifier.length).toBeLessThanOrEqual(64);
    const built = buildBidPublish({ name: "Ann", productId: PRODUCT, storeId: "q-store-general-my-shop", seller: "Seller", amount: 12.123456789, uid: "UID123", now: 1_800_000_000_000 });
    expect({ ...built.request, data64: undefined }).toEqual({
      action: "PUBLISH_QDN_RESOURCE",
      name: "Ann",
      service: "DOCUMENT",
      identifier: "q-store-bid-my-shop-AbCdEf1234-UID123",
      filename: "bid.json",
      data64: undefined,
      title: "Bid",
      description: "bid:12.12345679;to:Seller",
    });
    expect(base64ToJson(built.request.data64)).toEqual({
      v: 1,
      productId: PRODUCT,
      storeId: "q-store-general-my-shop",
      seller: "Seller",
      amount: 12.12345679,
      coin: "QORT",
      created: 1_800_000_000_000,
    });
  });

  it("write their amount in plain decimals and name the seller, so the app can always read them back", () => {
    expect(bidDescription(1e-7, "Seller Name")).toBe("bid:0.0000001;to:Seller%20Name");
    expect(bidDescription(10, "Zoë+Co")).toBe("bid:10;to:Zo%C3%AB%2BCo");
    const built = buildBidPublish({ name: "Ann", productId: PRODUCT, storeId: "s", seller: "Seller Name", amount: 12.5, uid: "UID123", now: 1 });
    expect(bidsFromRows([{ name: "Ann", service: "DOCUMENT", identifier: built.identifier, created: 5, metadata: { description: built.request.description } } as never], bidPrefix(PRODUCT), "Seller Name")).toEqual([
      { id: built.identifier, bidder: "Ann", amount: 12.5, created: 5 },
    ]);
  });

  it("are read from search rows: the publisher and Core's time, this product's exact prefix, and a changed bid marked", () => {
    const row = (name: string, identifier: string, description: string, created = 100, updated?: number) => ({
      name,
      service: "DOCUMENT",
      identifier,
      created,
      ...(updated !== undefined && { updated }),
      metadata: { title: "Bid", description },
    });
    const bids = bidsFromRows(
      [
        row("Ann", "q-store-bid-my-shop-AbCdEf1234-AAA111", "bid:12.5;to:Seller"),
        row("Bob", "q-store-bid-my-shop-AbCdEf1234-BBB222", "bid:13;to:Seller", 200, 300),
        // Another product whose uid starts the same, another shop whose id goes on, Core's case-blind match, junk amounts.
        row("Cy", "q-store-bid-my-shop-AbCdEf12345-CCC333", "bid:99;to:Seller"),
        row("Dee", "q-store-bid-my-shop-AbCdEf1234-x-DDD444", "bid:99;to:Seller"),
        row("Eve", "Q-STORE-BID-MY-SHOP-ABCDEF1234-EEE555", "bid:99;to:Seller"),
        row("Fay", "q-store-bid-my-shop-AbCdEf1234-FFF666", "bid:-3;to:Seller"),
        row("Gus", "q-store-bid-my-shop-AbCdEf1234-GGG777", "a lot"),
        // For another name's copy of the shop (short shop ids aren't unique), an exponent, no seller at all.
        row("Hal", "q-store-bid-my-shop-AbCdEf1234-HHH888", "bid:99;to:Copycat"),
        row("Ivy", "q-store-bid-my-shop-AbCdEf1234-III999", "bid:1e+30;to:Seller"),
        row("Jo", "q-store-bid-my-shop-AbCdEf1234-JJJ000", "bid:99"),
      ],
      bidPrefix(PRODUCT),
      "Seller"
    );
    expect(bids).toEqual([
      { id: "q-store-bid-my-shop-AbCdEf1234-AAA111", bidder: "Ann", amount: 12.5, created: 100 },
      { id: "q-store-bid-my-shop-AbCdEf1234-BBB222", bidder: "Bob", amount: 13, created: 200, edited: true },
    ]);
  });
});

describe("reading an auction's bids", () => {
  const PREFIX = bidPrefix(PRODUCT);
  const T0 = 1_800_000_000_000;
  const at = (minutes: number) => T0 + minutes * 60_000;
  /** It runs for an hour. */
  const terms: AuctionTerms = { v: 1, start: at(0), end: at(60), startingBid: 10, extendMinutes: 0 };
  let chain: Chain;
  /** What the search lists (null: the node doesn't answer), and what the node has of a row's metadata. */
  let rows: QdnResourceSummary[] | null;
  let metadataOf: (identifier: string) => Promise<string | null> | string | null;
  let calls: string[];

  /** A bid dated `minute` minutes in, that a block had at `block`. */
  const row = (name: string, amount: number, minute: number, block = minute + 1, uid = name): QdnResourceSummary => {
    const identifier = `${PREFIX}${uid}`;
    return { name, service: "DOCUMENT", identifier, created: at(minute), latestSignature: chain.publish(name, identifier, at(block)), metadata: { title: "Bid", description: `bid:${amount};to:Seller` } };
  };
  /** The same, as a search lists it before the node has its metadata. */
  const bare = (bid: QdnResourceSummary): QdnResourceSummary => ({ ...bid, metadata: undefined });
  const read = (options: { fresh?: boolean } = { fresh: true }, rules = terms) => fetchBids(PRODUCT, "Seller", rules, options);
  const winner = async () => {
    const latest = await read();
    return latest.final ? (auctionState(terms, latest.bids, Infinity, "Seller").winner?.bidder ?? "nobody") : null;
  };
  const answered = (body: unknown) => ({ ok: body !== null, status: body === null ? 503 : 200, json: async () => body, text: async () => JSON.stringify(body) });

  beforeEach(() => {
    chain = makeChain(at(300));
    rows = [];
    metadataOf = () => null;
    calls = [];
    vi.stubGlobal("fetch", async (input: string) => {
      const { pathname } = new URL(input, "http://node");
      calls.push(pathname);
      if (pathname === "/arbitrary/resources/search") return answered(rows);
      if (pathname.startsWith("/arbitrary/metadata/")) {
        const description = await metadataOf(pathname.split("/").pop() ?? "");
        return answered(description && { title: "Bid", description });
      }
      return chain.answer(input);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const searches = () => calls.filter((path) => path === "/arbitrary/resources/search").length;

  it("says who won once the node has every block a bid can be in, and what it left out", async () => {
    rows = [row("Ann", 100, 20), row("Late", 200, 30, 90)];
    const latest = await read();
    expect(latest).toMatchObject({ bids: [{ bidder: "Ann" }], late: [{ bidder: "Late" }], unread: [], final: true, complete: true });
    chain.last = at(70) - 1;
    expect(await winner()).toBeNull();
    chain.last = at(70);
    expect(await winner()).toBe("Ann");
  });

  it("takes the node at what it had before it gave the bids: it can catch up in between", async () => {
    chain.last = at(40);
    const listed = [row("Ann", 100, 20)];
    vi.stubGlobal("fetch", async (input: string) => {
      if (!input.startsWith("/arbitrary/resources/search")) return chain.answer(input);
      chain.last = at(300);
      return answered(listed);
    });
    expect(await winner()).toBeNull();
  });

  it("keeps bids for a while with the block they were read at, until a bid is placed here", async () => {
    chain.last = at(65);
    rows = [row("Ann", 100, 20)];
    expect((await read({})).final).toBe(false);
    // The last bids are in the next blocks: what was read before them stays unfinished.
    chain.last = at(300);
    rows = [...rows, row("Bo", 200, 59)];
    expect(await read({})).toMatchObject({ bids: [{ bidder: "Ann" }], final: false });
    expect(searches()).toBe(1);
    forgetBids();
    expect(await read({})).toMatchObject({ bids: [{ bidder: "Ann" }, { bidder: "Bo" }], final: true });
    // Other terms (a bid voided, say) need no new search.
    expect(await read({}, { ...terms, voided: [`${PREFIX}Bo`] })).toMatchObject({ final: true });
    expect(searches()).toBe(2);
    // Nor are they kept for longer when this device's clock is set back.
    vi.useFakeTimers({ now: Date.now() - 60 * 60_000, toFake: ["Date"] });
    await read({});
    expect(searches()).toBe(3);
    vi.useRealTimers();
    // A read that failed isn't kept.
    rows = null;
    await expect(read()).rejects.toThrow();
    rows = [];
    expect(await read({})).toMatchObject({ bids: [], final: true });
  });

  it("asks the node for what a bid says when the search doesn't have it", async () => {
    rows = [row("Ann", 100, 20), bare(row("Bo", 0, 30))];
    // Nobody can tell yet whether Bo won.
    expect(await read()).toMatchObject({ bids: [{ bidder: "Ann" }], unread: [{ bidder: "Bo" }], final: false });
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    metadataOf = () => "bid:200;to:Seller";
    expect(await winner()).toBe("Bo");
    vi.useRealTimers();
    // Published without a title and description: not a bid.
    rows = [row("Ann", 100, 20), bare(row("Cy", 0, 30))];
    chain.publish("Cy", rows[1].identifier, at(31), { metadataHash: undefined });
    expect(await winner()).toBe("Ann");
  });

  it("doesn't wait for what a bid says once the node has dropped it, as no block took it in a day", async () => {
    rows = [row("Ann", 100, 20), bare(row("Bo", 0, 30))];
    chain.txs.delete(rows[1].latestSignature!);
    expect(await winner()).toBeNull();
    chain.last = at(30 + 24 * 60);
    expect(await winner()).toBe("Ann");
  });

  it("doesn't take an answer that is no list for no bids", async () => {
    rows = { message: "busy" } as never;
    await expect(read()).rejects.toThrow();
  });

  it("asks for few of those at once, and only for bids that can count", async () => {
    let open = 0;
    let most = 0;
    const asked: string[] = [];
    metadataOf = async (identifier) => {
      asked.push(identifier.slice(PREFIX.length));
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open--;
      return "bid:12;to:Seller";
    };
    const names = ["A", "B", "C", "D", "E", "F"];
    rows = [
      ...names.map((name, i) => bare(row(name, 0, 20 + i))),
      bare(row("Before", 0, -1)),
      bare(row("After", 0, 61)),
      bare(row("Seller", 0, 30)),
      bare(row("Voided", 0, 30)),
      { ...bare(row("Changed", 0, 30)), updated: at(31) },
      { ...bare(row("Odd", 0, 30)), identifier: `${PREFIX}x-1` },
    ];
    const latest = await read({ fresh: true }, { ...terms, voided: [`${PREFIX}Voided`] });
    expect(latest.bids.map((bid) => bid.bidder)).toEqual(names);
    expect(asked).toEqual(names);
    expect(most).toBe(2);
  });
});
