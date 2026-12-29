/**
 * An auction on its product page against the mock node: where it stands,
 * placing a bid (the bidder's publish), a bid that came in meanwhile, the
 * winner's checkout at the winning bid in QORT only, the seller's view, and
 * who wins by the chain.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { renderWithProviders } from "../test/renderWithProviders";
import { installMockNode, makeWorld, type World } from "../test/mockNode";
import { makeChain, type Chain } from "../test/chain";
import { addUser } from "../state/features/authSlice";
import { createAppStore } from "../state/store";
import { base64ToJson } from "../qdn/payloads";
import { resetQdnCaches } from "../qdn/search";
import { ProductPage } from "../pages/Product/ProductPage";
import { AUCTIONS_PAID_STORAGE_KEY } from "./paid";

/** "Highest bidder: <avatar> Cy", the line as a whole (BidList.tsx Bidder). */
const highestBidder = (name: string) => (_: string, el: Element | null) =>
  el?.tagName === "LI" && !!el.textContent?.startsWith("Highest bidder:") && el.textContent.trim().endsWith(name);

const STORE_ID = "q-store-general-my-shop";
const P11 = "q-store-product-my-shop-P000000011";
const CAT1 = "q-store-catalogue-my-shop-CAT0000001";
const PATH = `/Seller%20Name/${STORE_ID}/${P11}/${CAT1}`;
const PREFIX = "q-store-bid-my-shop-P000000011-";
const MIN = 60_000;
const DAY = 86_400_000;

let chain: Chain;
beforeEach(() => {
  chain = makeChain();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetQdnCaches();
  localStorage.clear();
});

interface BidRow {
  name: string;
  identifier: string;
  created: number;
  description: string;
  latestSignature: string;
}

function auctionWorld(auction: Record<string, unknown>) {
  const world = makeWorld();
  const product = world.shops[0].products[11];
  world.shops[0].products[11] = { ...product, title: "Old clock", status: "OUT_OF_STOCK", price: [{ currency: "qort", value: 10 }], auction };
  return world;
}

/** A bid placed at `created`, that a block had at `block` (null: none has it). */
const bid = (name: string, uid: string, amount: number, created: number, block: number | null = created + MIN): BidRow => {
  const identifier = `${PREFIX}${uid}`;
  return { name, identifier, created, description: `bid:${amount};to:Seller%20Name`, latestSignature: chain.publish(name, identifier, block) };
};

/** The product page as `me` sees it; `bids` null: the node doesn't answer. */
function renderAuction(world: World, bids: () => BidRow[] | null, me: string | null = "Buyer+One") {
  const node = installMockNode(world);
  const nodeFetch = globalThis.fetch;
  const bidSearches: string[] = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/arbitrary/resources/search") && url.includes(`identifier=${PREFIX}`)) {
      bidSearches.push(url);
      const listed = bids();
      if (!listed) return { ok: false, status: 503, text: async () => "", json: async () => null };
      const rows = listed.map((b) => ({ ...b, service: "DOCUMENT", updated: b.created, size: 150, metadata: b.description ? { title: "Bid", description: b.description } : undefined }));
      return { ok: true, status: 200, text: async () => JSON.stringify(rows), json: async () => rows };
    }
    return chain.answer(url) ?? nodeFetch(input, init);
  });
  const store = createAppStore();
  if (me) store.dispatch(addUser({ address: "QAddr", publicKey: "pk", name: me }));
  const view = renderWithProviders(
    <Routes>
      <Route path="/:user/:store/:product/:catalogue" element={<ProductPage />} />
    </Routes>,
    { initialEntries: [PATH], store }
  );
  return { node, bidSearches, ...view };
}

describe("an auction on its product page", { timeout: 20_000 }, () => {
  it("shows where it stands from one search of its bids, instead of a price and Add to cart", async () => {
    const now = Date.now();
    const { bidSearches } = renderAuction(auctionWorld({ v: 1, start: now - DAY, end: now + 2 * DAY + 30 * MIN, startingBid: 10, reserve: 30, extendMinutes: 5 }), () => [
      bid("Ann", "AAA111", 12, now - 60 * MIN),
      bid("Cy", "CCC333", 15.5, now - 30 * MIN),
      // Under the step after Cy's: doesn't count.
      bid("Bob", "BBB222", 15.6, now - 20 * MIN),
    ]);
    const panel = await screen.findByRole("region", { name: "Auction" });
    expect(await within(panel).findByText("2 bids")).toBeInTheDocument();
    expect(within(panel).getByText(/^Ends in 2d/)).toBeInTheDocument();
    expect(within(panel).getByText("Current bid")).toBeInTheDocument();
    expect(within(panel).getByText("15.50")).toBeInTheDocument();
    expect(within(panel).getByText(highestBidder("Cy"))).toBeInTheDocument();
    expect(within(panel).getByText("The reserve price isn't met yet.")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Bid 16.00 QORT" })).toBeInTheDocument();
    expect(within(panel).getByText("At least 16.00 QORT")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to cart" })).toBeNull();
    expect(screen.queryByText(/Out of stock/)).toBeNull();
    expect(bidSearches).toHaveLength(1);
    expect(bidSearches[0]).toContain("prefix=true");
    expect(bidSearches[0]).toContain("limit=100");

    fireEvent.click(within(panel).getByRole("button", { name: "Show bids (2)" }));
    const list = within(panel).getByRole("list", { name: "Bids, newest first" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringMatching(/^Cy15\.50 QORT/), expect.stringMatching(/^Ann12\.00 QORT/)]);
    expect(within(panel).getByText(/1 more bid doesn't count/)).toBeInTheDocument();
  });

  it("places a bid as a document under the bidder's name, after reading the latest bids", async () => {
    const now = Date.now();
    const world = auctionWorld({ v: 1, start: now - DAY, end: now + DAY, startingBid: 10, extendMinutes: 5 });
    const { node, bidSearches } = renderAuction(world, () => [bid("Ann", "AAA111", 12, now - 60 * MIN)]);
    node.q.on("PUBLISH_QDN_RESOURCE", async () => ({ signature: "sig" }));
    const panel = await screen.findByRole("region", { name: "Auction" });
    fireEvent.change(await within(panel).findByRole("textbox", { name: "Your bid" }), { target: { value: "14" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Bid 14.00 QORT" }));
    expect(await within(panel).findByText("Bid placed: 14.00 QORT.")).toBeInTheDocument();
    expect(within(panel).getByText(/Your bid of 14\.00 QORT is on its way/)).toBeInTheDocument();
    // It shows at once, before the node lists it: the current bid, the lead and the list.
    expect(within(panel).getByText(/^You're the highest bidder \(your bid is on its way/)).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: /^Show bids/ }));
    const list = await within(panel).findByRole("list", { name: "Bids, newest first" });
    expect(within(within(list).getAllByRole("listitem")[0]).getByText("On its way to your node")).toBeInTheDocument();
    // The page's read, then a fresh one just before the publish.
    expect(bidSearches).toHaveLength(2);
    const [publish] = node.q.callsFor("PUBLISH_QDN_RESOURCE");
    expect(publish).toMatchObject({ name: "Buyer+One", service: "DOCUMENT", filename: "bid.json", title: "Bid", description: "bid:14;to:Seller%20Name" });
    expect(String(publish.identifier)).toMatch(new RegExp(`^${PREFIX}[A-Za-z0-9]{6}$`));
    expect(base64ToJson(String(publish.data64))).toMatchObject({ v: 1, productId: P11, storeId: STORE_ID, seller: "Seller Name", amount: 14, coin: "QORT" });
  });

  it("doesn't publish a bid someone has beaten meanwhile, and says the least it can be now", async () => {
    const now = Date.now();
    const rows = [bid("Ann", "AAA111", 12, now - 60 * MIN)];
    const { node } = renderAuction(auctionWorld({ v: 1, start: now - DAY, end: now + DAY, startingBid: 10, extendMinutes: 5 }), () => rows);
    const panel = await screen.findByRole("region", { name: "Auction" });
    const button = await within(panel).findByRole("button", { name: "Bid 12.50 QORT" });
    rows.push(bid("Cy", "CCC333", 20, now - MIN));
    fireEvent.click(button);
    expect(await within(panel).findByText("Someone bid meanwhile: the least you can bid now is 20.50 QORT.")).toBeInTheDocument();
    expect(node.q.callsFor("PUBLISH_QDN_RESOURCE")).toHaveLength(0);
    expect(await within(panel).findByText(highestBidder("Cy"))).toBeInTheDocument();
  });

  it("lets the winner pay the winning bid through checkout, in QORT only, once the result is confirmed", async () => {
    const now = Date.now();
    renderAuction(auctionWorld({ v: 1, start: now - 3 * DAY, end: now - DAY, startingBid: 10, extendMinutes: 5 }), () => [
      bid("Ann", "AAA111", 12, now - 2 * DAY),
      bid("Buyer+One", "MINE01", 15.5, now - 2 * DAY + MIN),
    ]);
    const panel = await screen.findByRole("region", { name: "Auction" });
    expect(await within(panel).findByText(/You won! Pay 15\.50 QORT to Seller Name/)).toBeInTheDocument();
    expect(within(panel).getByText("Winning bid")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Pay 15.50 QORT" }));
    const dialog = await screen.findByRole("dialog", { name: "Review your order" });
    expect(within(dialog).getByText("Old clock")).toBeInTheDocument();
    // The shop also takes ARRR; an auction is paid in QORT.
    expect(within(dialog).queryByText("ARRR")).toBeNull();
    await waitFor(() => expect(within(dialog).getAllByText("15.50").length).toBeGreaterThan(0));
  });

  it("warns a winner who ordered at the shop after it ended (paid from another device, likely)", async () => {
    const now = Date.now();
    const world = auctionWorld({ v: 1, start: now - 3 * DAY, end: now - DAY, startingBid: 10, extendMinutes: 5 });
    world.orders.push({ identifier: "q-store-order-my-shop-ORDERxxxx9", buyer: "Buyer+One", created: now - 3_600_000, json: {} });
    renderAuction(world, () => [bid("Buyer+One", "MINE01", 15.5, now - 2 * DAY)]);
    expect(await screen.findByText(/You placed an order at this shop after the auction ended/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pay 15.50 QORT" })).toBeEnabled();
  });

  it("tells a winner who paid from here where the order is, and others who won", async () => {
    const now = Date.now();
    const rows = [bid("Buyer+One", "MINE01", 15.5, now - 2 * DAY)];
    localStorage.setItem(AUCTIONS_PAID_STORAGE_KEY, JSON.stringify({ [P11]: { bid: `${PREFIX}MINE01`, at: now } }));
    const terms = { v: 1, start: now - 3 * DAY, end: now - DAY, startingBid: 10, extendMinutes: 5 };
    const first = renderAuction(auctionWorld(terms), () => rows);
    expect(await screen.findByText("You won this auction and paid for it. Follow the order in My orders.")).toBeInTheDocument();
    first.unmount();
    resetQdnCaches();
    renderAuction(auctionWorld(terms), () => rows, "Someone Else");
    expect(await screen.findByText("Won by Buyer+One for 15.50 QORT.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Pay/ })).toBeNull();
  });

  it("shows the seller who won, with a message link, and never a bid form", async () => {
    const now = Date.now();
    renderAuction(auctionWorld({ v: 1, start: now - 3 * DAY, end: now - DAY, startingBid: 10, extendMinutes: 5 }), () => [bid("Ann", "AAA111", 12, now - 2 * DAY)], "Seller Name");
    expect(await screen.findByText(/Ann won it for 12\.00 QORT/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Message" })).toHaveAttribute("href", "qortal://APP/Q-Mail/to/Ann");
    expect(screen.queryByRole("textbox", { name: "Your bid" })).toBeNull();
  });

  it("prices Buy now at the least bid allowed once a bid just under it leads", async () => {
    const now = Date.now();
    renderAuction(auctionWorld({ v: 1, start: now - DAY, end: now + DAY, startingBid: 10, buyNow: 80, extendMinutes: 5 }), () => [bid("Ann", "AAA111", 79.8, now - MIN)]);
    const panel = await screen.findByRole("region", { name: "Auction" });
    expect(await within(panel).findByRole("button", { name: "Buy now for 80.30 QORT" })).toBeInTheDocument();
    // A typed bid over it buys it at that price.
    fireEvent.change(within(panel).getByRole("textbox", { name: "Your bid" }), { target: { value: "95" } });
    expect(within(panel).getByRole("button", { name: "Bid 80.30 QORT" })).toBeInTheDocument();
  });

  it("says when an upcoming auction opens, and takes no bids before", async () => {
    const now = Date.now();
    renderAuction(auctionWorld({ v: 1, start: now + 3 * 3_600_000 + 5 * MIN, end: now + 2 * DAY, startingBid: 10, extendMinutes: 5 }), () => []);
    const panel = await screen.findByRole("region", { name: "Auction" });
    expect(within(panel).getByText(/^Starts in 3h/)).toBeInTheDocument();
    expect(within(panel).getByText("Bidding opens when the auction starts.")).toBeInTheDocument();
    expect(await within(panel).findByText("No bids yet")).toBeInTheDocument();
    expect(within(panel).getByText("Starting bid")).toBeInTheDocument();
    expect(within(panel).queryByRole("textbox", { name: "Your bid" })).toBeNull();
  });
});

describe("who won an auction", { timeout: 20_000 }, () => {
  const now = Date.now();
  const end = now - DAY;
  const terms = { v: 1, start: now - 3 * DAY, end, startingBid: 10, extendMinutes: 5 };
  const HOUR = 60 * MIN;
  const SETTLING = "The last bids are still being checked: the result is final about ten minutes after the end.";
  const UNTOLD = "Your node can't tell the result yet: it is behind, or one of the bids hasn't reached it. Q-Shop keeps trying.";
  /** The auction as someone who hasn't bid sees it. */
  const watch = async (bids: () => BidRow[] | null, auction: Record<string, unknown> = terms, me = "Someone Else") => {
    const view = renderAuction(auctionWorld(auction), bids, me);
    return { ...view, panel: await screen.findByRole("region", { name: "Auction" }) };
  };

  it("leaves out every bid that no block had in time, however many there are", async () => {
    // Dated inside the auction, and sent once it was over.
    const late = [1, 2, 3, 4, 5, 6].map((n) => bid(`Late${n}`, `LATE0${n}`, 10 + n * 10, end - DAY + n * MIN, end + HOUR));
    const rows = [bid("Ann", "AAA111", 12, end - DAY), ...late];
    const { panel } = await watch(() => rows);
    expect(await within(panel).findByText("Won by Ann for 12.00 QORT.")).toBeInTheDocument();
    expect(within(panel).getByText("6 bids don't count: no block had them within ten minutes of the time they claim.")).toBeInTheDocument();
  });

  it("doesn't let one of them move the end", async () => {
    const rows = [bid("Ann", "AAA111", 12, end - DAY), bid("Late", "LATE01", 13, end - MIN, end + HOUR), bid("Late", "LATE02", 14, end + 3 * MIN)];
    const { panel } = await watch(() => rows);
    expect(await within(panel).findByText("Won by Ann for 12.00 QORT.")).toBeInTheDocument();
  });

  it("doesn't let one of them keep out a bid that was in time", async () => {
    // Under the step after the late one, Ann's seemed too low, and Cy's just enough.
    const rows = [bid("Late", "LATE01", 19.9, end - DAY, end + HOUR), bid("Ann", "AAA111", 20.2, end - HOUR), bid("Cy", "CCC333", 20.4, end - 30 * MIN)];
    const { panel } = await watch(() => rows);
    expect(await within(panel).findByText("Won by Ann for 20.20 QORT.")).toBeInTheDocument();
  });

  it("tells bids under one identifier apart by who published them", async () => {
    const rows = [bid("Ann", "AAA111", 12, end - DAY), bid("Late", "AAA111", 20, end - HOUR, end + HOUR)];
    const { panel } = await watch(() => rows);
    expect(await within(panel).findByText("Won by Ann for 12.00 QORT.")).toBeInTheDocument();
  });

  it("names no winner before the node has every block a bid can be in, and looks again until it has", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now });
    const ended = now - 5 * MIN;
    const rows = [bid("Ann", "AAA111", 12, ended - DAY)];
    const { panel, bidSearches } = await watch(() => rows, { ...terms, end: ended });
    expect(await within(panel).findByText(SETTLING)).toBeInTheDocument();
    expect(within(panel).queryByText(/Won by/)).toBeNull();
    // One placed in the last seconds, in the next block.
    rows.push(bid("Cy", "CCC333", 20, ended - 10_000, ended + 6 * MIN));
    chain.last = ended + 6 * MIN;
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(await within(panel).findByText("20.00")).toBeInTheDocument();
    expect(within(panel).queryByText(/Won by/)).toBeNull();
    // It moved the end by five minutes: ten after that, nothing can change it.
    chain.last = ended + 15 * MIN;
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(await within(panel).findByText("Won by Cy for 20.00 QORT.")).toBeInTheDocument();
    const reads = bidSearches.length;
    await act(() => vi.advanceTimersByTimeAsync(5 * MIN));
    expect(bidSearches).toHaveLength(reads);
  });

  it("can't tell while the node can't say whether a bid was in time", async () => {
    const rows = [bid("Ann", "AAA111", 12, end - DAY), bid("Late", "LATE01", 20, end - HOUR, end + HOUR)];
    chain.away.add(rows[1].latestSignature);
    const { panel } = await watch(() => rows);
    expect(await within(panel).findByText(UNTOLD)).toBeInTheDocument();
    expect(within(panel).queryByText(/Won by/)).toBeNull();
    chain.away.clear();
    fireEvent.click(within(panel).getByRole("button", { name: "Check again" }));
    expect(await within(panel).findByText("Won by Ann for 12.00 QORT.")).toBeInTheDocument();
  });

  it.each(["Someone Else", "Seller Name"])("doesn't take bids it couldn't read for none (%s)", async (me) => {
    let rows: BidRow[] | null = null;
    const { panel } = await watch(() => rows, terms, me);
    // Nor while it reads them.
    expect(within(panel).queryByText(/ended without a sale/)).toBeNull();
    expect(await within(panel).findByText("The bids couldn't be loaded from your node.")).toBeInTheDocument();
    expect(within(panel).queryByText(/ended without a sale/)).toBeNull();
    rows = [bid("Ann", "AAA111", 12, end - DAY)];
    fireEvent.click(within(panel).getByRole("button", { name: "Try again" }));
    expect(await within(panel).findByText(/^(Won by Ann|Ann won it) for 12\.00 QORT/)).toBeInTheDocument();
  });

  it("doesn't say that the reserve wasn't met while a bid can still come in", async () => {
    const { panel } = await watch(() => [bid("Ann", "AAA111", 12, end - DAY)], { ...terms, end: now - 5 * MIN, reserve: 30 });
    expect(await within(panel).findByText(SETTLING)).toBeInTheDocument();
    expect(within(panel).getByText("The reserve price isn't met yet.")).toBeInTheDocument();
  });

  it("doesn't say so either when it couldn't read the bids", async () => {
    let rows: BidRow[] | null = null;
    const { panel } = await watch(() => rows, { ...terms, reserve: 30 });
    expect(await within(panel).findByText("The bids couldn't be loaded from your node.")).toBeInTheDocument();
    expect(within(panel).getByText("There is a reserve price.")).toBeInTheDocument();
    rows = [bid("Ann", "AAA111", 12, end - DAY)];
    fireEvent.click(within(panel).getByRole("button", { name: "Try again" }));
    expect(await within(panel).findByText("The reserve price wasn't met.")).toBeInTheDocument();
  });

  it("says when a bid was left out because no node gave its amount", async () => {
    const lost = { ...bid("Bo", "BBB222", 20, end - 2 * DAY), description: "" };
    const { panel } = await watch(() => [bid("Ann", "AAA111", 12, end - 2 * DAY), lost], { ...terms, start: now - 5 * DAY });
    expect(await within(panel).findByText("Won by Ann for 12.00 QORT.")).toBeInTheDocument();
    expect(within(panel).getByText("1 bid was left out: your node couldn't get its amount within a day of the end.")).toBeInTheDocument();
  });

  it("names nobody when there are more bids than can be read", async () => {
    const rows = Array.from({ length: 100 }, (_, i) => bid(`Bidder${i}`, `BID${100 + i}`, 10 + i, end - DAY + i * 1000));
    const { panel } = await watch(() => rows);
    expect(await within(panel).findByText(/more bids than the app can read/)).toBeInTheDocument();
    expect(within(panel).queryByText(/Won by/)).toBeNull();
  });

  it("lets nobody pay for a bid that no longer wins", async () => {
    const rows = [bid("Buyer+One", "MINE01", 15.5, end - DAY)];
    const { panel } = await watch(() => rows, terms, "Buyer+One");
    const pay = await within(panel).findByRole("button", { name: "Pay 15.50 QORT" });
    // Someone else's, under the same identifier.
    rows.push(bid("Cy", "MINE01", 20, end - HOUR));
    fireEvent.click(pay);
    expect(await within(panel).findByText("The result changed with the latest bids. Check it again.")).toBeInTheDocument();
    expect(within(panel).getByText("Won by Cy for 20.00 QORT.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lets nobody pay while the node can't confirm the result", async () => {
    const rows = [bid("Buyer+One", "MINE01", 15.5, end - DAY)];
    const { panel } = await watch(() => rows, terms, "Buyer+One");
    const pay = await within(panel).findByRole("button", { name: "Pay 15.50 QORT" });
    chain.last = end - HOUR;
    fireEvent.click(pay);
    expect(await within(panel).findByText("Couldn't confirm the result with your node. Try again in a moment.")).toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Pay 15.50 QORT" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lets nobody pay by terms the seller has changed since the page was opened", async () => {
    const mine = bid("Buyer+One", "MINE01", 15.5, end - HOUR);
    const rows = [bid("Cy", "CCC333", 12, end - DAY), mine];
    const world = auctionWorld(terms);
    renderAuction(world, () => rows);
    const panel = await screen.findByRole("region", { name: "Auction" });
    const pay = await within(panel).findByRole("button", { name: "Pay 15.50 QORT" });
    const { products } = world.shops[0];
    products[11] = { ...products[11], auction: { ...terms, voided: [mine.identifier] } } as (typeof products)[number];
    fireEvent.click(pay);
    expect(await within(panel).findByText("The seller has changed this auction since you opened it. Check it again.")).toBeInTheDocument();
    expect(await within(panel).findByText("Won by Cy for 12.00 QORT.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lets nobody pay when the node can't give the auction's terms as they are now", async () => {
    const world = auctionWorld(terms);
    renderAuction(world, () => [bid("Buyer+One", "MINE01", 15.5, end - DAY)]);
    const panel = await screen.findByRole("region", { name: "Auction" });
    const pay = await within(panel).findByRole("button", { name: "Pay 15.50 QORT" });
    world.shops = [];
    fireEvent.click(pay);
    expect(await within(panel).findByText("Couldn't confirm the result with your node. Try again in a moment.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("still lets the winner pay when only a late bid came in since", async () => {
    const rows = [bid("Buyer+One", "MINE01", 15.5, end - DAY)];
    const { panel } = await watch(() => rows, terms, "Buyer+One");
    const pay = await within(panel).findByRole("button", { name: "Pay 15.50 QORT" });
    rows.push(bid("Late", "LATE01", 20, end - HOUR, end + HOUR));
    fireEvent.click(pay);
    expect(await screen.findByRole("dialog", { name: "Review your order" })).toBeInTheDocument();
  });
});
