import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { makeChain, type Chain } from "../test/chain";
import { renderWithProviders } from "../test/renderWithProviders";
import { installQortalMock, type QortalMock } from "../test/qortalMock";
import { decodeData64 } from "../test/fixtures/shop";
import { resetQdnCaches } from "../qdn/search";
import { base58Decode, base58Encode } from "../utils/base58";
import { resetPendingNames, type PendingName } from "./actions";
import type { NameAuction } from "./auctions";
import { resetNameCaches } from "./market";
import { NameDialog, type NameViewer } from "./NameDialog";
import { nameSaleDescription, nameSaleIdentifier } from "./handover";
import { decodeSellName, encodeSellName, toAtomic } from "./sellNameTx";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 5_000 });

const SELLER = "QSeLLerAddressxxxxxxxxxxxx9f3c2a";
const BUYER = "QBuyerAddressxxxxxxxxxxxxxx7b1d0e";
const SELLER_KEY = base58Encode(new Uint8Array(32).fill(0x22));
const BUYER_KEY = base58Encode(new Uint8Array(32).fill(0x33));
const REFERENCE = base58Encode(new Uint8Array(64).fill(0x11));
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

let q: QortalMock;
let now: number;
let chain: Chain;
let auction: NameAuction;
/** The bids' search rows (null: the node doesn't answer). */
let bids: ReturnType<typeof bid>[] | null;
/** What the node finds for a bid's row that came without its metadata. */
let metadata: ReturnType<typeof bid>["metadata"];
let name: { owner: string; isForSale: boolean; salePrice: string | null };
/** The sale's search row (null: none published). */
let saleRow: Record<string, unknown> | null;
let processed: string[];

/** A bid placed at `created`, that a block had at `block` (null: none has it). */
function bid(bidder: string, uid: string, amount: number, created: number, block: number | null = created + MIN) {
  const identifier = `q-store-namebid-AUCxxxx1-${uid}`;
  return {
    name: bidder,
    service: "DOCUMENT",
    identifier,
    created,
    latestSignature: chain.publish(bidder, identifier, block),
    metadata: { title: "Bid", description: `bid:${amount};to:spare` } as { title: string; description: string } | undefined,
  };
}

function setup() {
  now = Date.now();
  chain = makeChain(now);
  auction = { name: "spare", uid: "AUCxxxx1", owner: SELLER, created: now - 2 * 86_400_000, terms: { v: 1, start: now - 2 * 86_400_000, end: now - 3_600_000, startingBid: 5, extendMinutes: 5 } };
  name = { owner: SELLER, isForSale: false, salePrice: null };
  saleRow = null;
  processed = [];
  metadata = undefined;
  bids = [bid("Buyer", "abc123", 12.5, now - DAY)];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: { method?: string; body?: string }) => {
      const url = new URL(String(input), "http://node");
      const p = url.searchParams;
      const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
      if (url.pathname === "/transactions/process" && init?.method === "POST") {
        processed.push(String(init.body));
        name = { ...name, isForSale: true, salePrice: "12.50000000" };
        return ok({});
      }
      if (url.pathname === "/arbitrary/resources/search") {
        if (p.get("identifier")?.startsWith("q-store-namebid-AUCxxxx1-")) return bids ? ok(bids) : { ok: false, status: 503, json: async () => null, text: async () => "" };
        if (p.get("service") === "DOCUMENT_PRIVATE" && p.get("identifier") === nameSaleIdentifier("AUCxxxx1")) return ok(saleRow ? [saleRow] : []);
        return ok([]);
      }
      if (url.pathname === "/transactions/unitfee") return ok(1000000);
      if (url.pathname.startsWith("/addresses/balance/")) return ok(50);
      if (url.pathname === `/addresses/${SELLER}`) return ok({ address: SELLER, reference: REFERENCE, publicKey: SELLER_KEY });
      if (url.pathname.startsWith("/names/primary/")) return ok({ name: url.pathname.endsWith(SELLER) ? "Seller One" : "Buyer" });
      if (url.pathname === "/names/spare") return ok({ name: "spare", ...name });
      if (url.pathname === "/names/Buyer") return ok({ name: "Buyer", owner: BUYER, isForSale: false });
      if (url.pathname.startsWith("/arbitrary/metadata/") && metadata) return ok(metadata);
      return chain.answer(String(input)) ?? { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    })
  );
}

/** A sale the seller published: its search row, and what the winner decrypts. */
function publishSale(until: number) {
  saleRow = {
    name: "spare",
    service: "DOCUMENT_PRIVATE",
    identifier: nameSaleIdentifier("AUCxxxx1"),
    created: now - 60_000,
    metadata: { title: "Name sale", description: nameSaleDescription({ auction: "AUCxxxx1", buyer: "Buyer", amount: 12.5, until }) },
  };
  const sale = base58Encode(
    encodeSellName({
      timestamp: now - 60_000,
      txGroupId: 0,
      reference: new Uint8Array(64).fill(0x11),
      ownerPublicKey: new Uint8Array(32).fill(0x22),
      name: "spare",
      amount: toAtomic(12.5),
      fee: 1_000_000n,
      signature: new Uint8Array(64).fill(9),
    })
  );
  q.on("FETCH_QDN_RESOURCE", async () => "ENCRYPTED");
  q.on("DECRYPT_DATA", async () => btoa(JSON.stringify({ v: 1, name: "spare", auction: "AUCxxxx1", amount: 12.5, buyer: "Buyer", buyerAddress: BUYER, seller: SELLER, sale, until, created: now - 60_000 })));
  return sale;
}

const sellerViewer = (): NameViewer => ({ address: SELLER, name: "Seller One", publicKey: SELLER_KEY, names: new Set(["Seller One", "spare"]), signIn: () => undefined });
const winnerViewer = (): NameViewer => ({ address: BUYER, name: "Buyer", publicKey: BUYER_KEY, names: new Set(["Buyer"]), signIn: () => undefined });

function openDialog(viewer: NameViewer, pending?: PendingName) {
  const onChanged = vi.fn();
  renderWithProviders(<NameDialog item={{ name: "spare", price: null, owner: SELLER, auction, listedAt: auction.created }} viewer={viewer} pending={pending} onClose={() => undefined} onChanged={onChanged} />);
  return { dialog: screen.getByRole("dialog", { name: "spare" }), onChanged };
}

beforeEach(() => {
  resetQdnCaches();
  resetNameCaches();
  resetPendingNames();
  setup();
  q = installQortalMock({
    GET_NAME_DATA: async (p) => ({ name: p.name, owner: p.name === "Buyer" ? BUYER : SELLER }),
    GET_ACCOUNT_DATA: async (p) => ({ address: p.address, publicKey: p.address === BUYER ? BUYER_KEY : SELLER_KEY }),
    SIGN_TRANSACTION: async (p) => base58Encode(new Uint8Array([...(base58Decode(String(p.unsignedBytes)) ?? []), ...new Uint8Array(64).fill(5)])),
    PUBLISH_MULTIPLE_QDN_RESOURCES: async () => true,
    SELL_NAME: async () => ({ signature: "SELLSIG" }),
    BUY_NAME: async () => ({ signature: "BUYSIG" }),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a name auction's end", () => {
  it("lets the seller sign the sale for the winner: nothing goes on sale, the winner gets it privately with a Q-Mail", async () => {
    const { dialog } = openDialog(sellerViewer());
    expect(await within(dialog).findByText(/Buyer won at 12\.50 QORT\. Sign the sale for them/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sign the sale" }));
    expect(await within(dialog).findByText("Signed and sent to Buyer, with a Q-Mail.")).toBeInTheDocument();
    expect(within(dialog).getByText(/Signed for Buyer at 12\.50 QORT\. They have until .+ to buy it; you're paid when they do\./)).toBeInTheDocument();
    // A SELL_NAME of the name at the winning bid, signed by the seller's key and not sent.
    const tx = decodeSellName(base58Decode(String(q.callsFor("SIGN_TRANSACTION")[0].unsignedBytes)) as Uint8Array);
    expect(tx).toMatchObject({ name: "spare", amount: 1_250_000_000n, fee: 1_000_000n, ownerPublicKey: base58Decode(SELLER_KEY) });
    expect(q.callsFor("SELL_NAME")).toHaveLength(0);
    expect(processed).toEqual([]);
    const publish = q.callsFor("PUBLISH_MULTIPLE_QDN_RESOURCES")[0] as any;
    expect(publish.publicKeys).toEqual([SELLER_KEY, BUYER_KEY]);
    expect(publish.resources.map((r: any) => [r.name, r.service, r.identifier.replace(/_mail_.+$/, "_mail_")])).toEqual([
      ["spare", "DOCUMENT_PRIVATE", "q-store-namesale-AUCxxxx1"],
      ["Seller One", "MAIL_PRIVATE", `qortal_qmail_Buyer_${BUYER.slice(-6)}_mail_`],
    ]);
    expect(decodeData64(publish.resources[0].data64)).toMatchObject({ name: "spare", buyer: "Buyer", amount: 12.5 });
  });

  it("still lets the seller list it publicly at the winning bid, as before", async () => {
    const { dialog } = openDialog(sellerViewer());
    fireEvent.click(await within(dialog).findByRole("button", { name: "List publicly" }));
    await waitFor(() => expect(q.callsFor("SELL_NAME")).toEqual([{ action: "SELL_NAME", nameForSale: "spare", salePrice: 12.5 }]));
    expect(await within(dialog).findByText("Sent. Once the next block confirms it, Buyer can buy it.")).toBeInTheDocument();
  });

  it("asks the seller to sign again once the winner's 24 hours have run out", async () => {
    publishSale(now - 1);
    const { dialog } = openDialog(sellerViewer());
    expect(await within(dialog).findByText(/Buyer didn't buy it in time\. Sign the sale again, or list it publicly/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Sign again" })).toBeInTheDocument();
  });

  it("lets the winner buy a signed sale in one press: it goes on sale with the seller's signature, then Hub buys it", async () => {
    const sale = publishSale(now + 86_000_000);
    const { dialog, onChanged } = openDialog(winnerViewer());
    expect(await within(dialog).findByText(/You won\. Seller One has signed the sale over to you: buy it by /)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Buy for 12.50 QORT" }));
    expect(await within(dialog).findByText("Sent. spare is yours once the next block confirms it.")).toBeInTheDocument();
    expect(processed).toEqual([sale]);
    expect(q.callsFor("BUY_NAME")).toEqual([{ action: "BUY_NAME", nameForSale: "spare" }]);
    expect(onChanged).toHaveBeenCalled();
  });

  it("tells the winner what they're waiting for: the seller's signature, or a new one when it ran out", async () => {
    const { dialog } = openDialog(winnerViewer());
    expect(await within(dialog).findByText("You won at 12.50 QORT. Waiting for Seller One to sign the sale over to you; then buy it here.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /^Buy/ })).toBeNull();
  });

  it("tells the winner when the seller's signed sale ran out", async () => {
    publishSale(now - 1);
    const { dialog } = openDialog(winnerViewer());
    expect(await within(dialog).findByText(/Seller One's signed sale ran out\. Waiting for them to sign it again or list it at your bid/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /^Buy/ })).toBeNull();
  });

  it("waits for the next block once the winner's purchase is sent, and the seller's sale", async () => {
    publishSale(now + 86_000_000);
    const { dialog } = openDialog(winnerViewer(), { name: "spare", kind: "buy", buyer: BUYER, at: now });
    const button = await within(dialog).findByRole("button", { name: "Waiting for the next block…" });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(processed).toEqual([]);
    expect(q.callsFor("BUY_NAME")).toHaveLength(0);
  });

  it("lets the seller do nothing more while their public listing waits for the next block", async () => {
    const { dialog } = openDialog(sellerViewer(), { name: "spare", kind: "sell", price: 12.5, at: now });
    expect(await within(dialog).findByRole("button", { name: "Waiting for the next block…" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "List publicly" })).toBeDisabled();
  });

  it("shows anyone else only who won", async () => {
    const other: NameViewer = { address: "QOtherAddressxxxxxxxxxxxxxx5c4d3e", name: "Other", publicKey: "OtherKey", names: new Set(["Other"]), signIn: () => undefined };
    const { dialog } = openDialog(other);
    expect(await within(dialog).findByText("Won by Buyer at 12.50 QORT.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /Sign|Buy/ })).toBeNull();
  });
});

describe("who won a name auction", () => {
  const SETTLING = "The last bids are still being checked: the result is final about ten minutes after the end.";
  const UNTOLD = "Your node can't tell the result yet: it is behind, or one of the bids hasn't reached it. Q-Shop keeps trying.";
  const UNREAD = "The bids couldn't be loaded from your node.";
  const someone = (): NameViewer => ({ address: "QOtherAddressxxxxxxxxxxxxxx5c4d3e", name: "Someone", publicKey: "OtherKey", names: new Set(["Someone"]), signIn: () => undefined });
  const ending = (end: number) => {
    auction = { ...auction, terms: { ...auction.terms, end } };
  };

  it("leaves out every bid that no block had in time, however many there are", async () => {
    for (let n = 1; n <= 6; n++) bids!.push(bid(`Late${n}`, `LATE0${n}`, 10 + n * 10, now - DAY + n * MIN, now - 30 * MIN));
    const { dialog } = openDialog(someone());
    expect(await within(dialog).findByText("Won by Buyer at 12.50 QORT.")).toBeInTheDocument();
    expect(within(dialog).getByText("6 bids don't count: no block had them within ten minutes of the time they claim.")).toBeInTheDocument();
  });

  it("names nobody before the node has every block a bid can be in", async () => {
    ending(now - 5 * MIN);
    const { dialog } = openDialog(sellerViewer());
    expect(await within(dialog).findByText(SETTLING)).toBeInTheDocument();
    expect(within(dialog).queryByText(/won at/)).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /Sign the sale|List publicly|Close it/ })).toBeNull();
  });

  it.each(["Sign the sale", "List publicly"])("lets the seller send nothing to someone who no longer wins: %s", async (label) => {
    const { dialog } = openDialog(sellerViewer());
    const button = await within(dialog).findByRole("button", { name: label });
    bids!.push(bid("Other", "BBB222", 20, now - 2 * HOUR));
    fireEvent.click(button);
    expect(await within(dialog).findByText("The winning bid has changed meanwhile, so nothing was sent.")).toBeInTheDocument();
    expect(await within(dialog).findByText(/^Other won at 20\.00 QORT/)).toBeInTheDocument();
    expect(q.callsFor("SIGN_TRANSACTION")).toHaveLength(0);
    expect(q.callsFor("SELL_NAME")).toHaveLength(0);
  });

  it.each(["Sign the sale", "List publicly"])("lets the seller send nothing while the node can't confirm it: %s", async (label) => {
    const { dialog } = openDialog(sellerViewer());
    const button = await within(dialog).findByRole("button", { name: label });
    chain.last = now - 2 * HOUR;
    fireEvent.click(button);
    expect(await within(dialog).findByText("Couldn't read the latest bids from your node, so nothing was sent. Try again in a moment.")).toBeInTheDocument();
    expect(q.callsFor("SIGN_TRANSACTION")).toHaveLength(0);
    expect(q.callsFor("SELL_NAME")).toHaveLength(0);
  });

  it("doesn't end an auction someone has bid on meanwhile", async () => {
    ending(now + DAY);
    bids = [];
    q.on("PUBLISH_QDN_RESOURCE", async () => ({ signature: "sig" }));
    const { dialog, onChanged } = openDialog(sellerViewer());
    const end = await within(dialog).findByRole("button", { name: "End auction" });
    bids = [bid("Buyer", "abc123", 12.5, now - MIN)];
    fireEvent.click(end);
    expect(await within(dialog).findByText("Someone bid meanwhile, so the auction wasn't ended.")).toBeInTheDocument();
    expect(await within(dialog).findByText("It has bids, so it runs to its end.")).toBeInTheDocument();
    expect(q.callsFor("PUBLISH_QDN_RESOURCE")).toHaveLength(0);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it.each([
    ["while it runs", () => now + DAY, "It has bids, so it runs to its end."],
    ["once it ended", () => now - HOUR, /^Buyer won at 12\.50 QORT/],
  ])("doesn't take bids it couldn't read for none %s", async (_when, end, then) => {
    ending(end());
    const listed = bids;
    bids = null;
    const { dialog } = openDialog(sellerViewer());
    expect(await within(dialog).findByText(UNREAD)).toBeInTheDocument();
    expect(within(dialog).queryByText("It ended without bids.")).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /End auction|Close it/ })).toBeNull();
    bids = listed;
    fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    expect(await within(dialog).findByText(then)).toBeInTheDocument();
  });

  it("can't tell while the node hasn't got what a bid says", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now });
    const other = bid("Other", "BBB222", 20, now - 2 * HOUR);
    const says = other.metadata;
    bids!.push({ ...other, metadata: undefined });
    const { dialog } = openDialog(someone());
    expect(await within(dialog).findByText(UNTOLD)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Won by/)).toBeNull();
    metadata = says;
    await act(() => vi.advanceTimersByTimeAsync(95_000));
    expect(await within(dialog).findByText("Won by Other at 20.00 QORT.")).toBeInTheDocument();
  });

  it("says when a bid was left out because no node gave its amount", async () => {
    auction = { ...auction, terms: { ...auction.terms, start: now - 5 * DAY, end: now - 25 * HOUR } };
    bids = [bid("Buyer", "abc123", 12.5, now - 2 * DAY), { ...bid("Other", "BBB222", 20, now - 2 * DAY), metadata: undefined }];
    const { dialog } = openDialog(someone());
    expect(await within(dialog).findByText("Won by Buyer at 12.50 QORT.")).toBeInTheDocument();
    expect(within(dialog).getByText("1 bid was left out: your node couldn't get its amount within a day of the end.")).toBeInTheDocument();
  });

  it("closes one without a winner, once that is final", async () => {
    bids = [];
    chain.last = now - 2 * HOUR;
    q.on("PUBLISH_QDN_RESOURCE", async () => ({ signature: "sig" }));
    const { dialog, onChanged } = openDialog(sellerViewer());
    expect(await within(dialog).findByText(UNTOLD)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Close it" })).toBeNull();
    chain.last = now;
    fireEvent.click(within(dialog).getByRole("button", { name: "Check again" }));
    expect(await within(dialog).findByText("It ended without bids.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close it" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(q.callsFor("PUBLISH_QDN_RESOURCE")).toEqual([expect.objectContaining({ name: "spare", identifier: "q-store-nameauction", title: "deleted" })]);
  });

  it.each([
    ["closes one that ended below its reserve", false],
    ["doesn't close it when it turns out that someone won", true],
  ])("%s", async (_what, won) => {
    auction = { ...auction, terms: { ...auction.terms, reserve: 20 } };
    q.on("PUBLISH_QDN_RESOURCE", async () => ({ signature: "sig" }));
    const { dialog, onChanged } = openDialog(sellerViewer());
    expect(await within(dialog).findByText("It ended below the reserve: no winner.")).toBeInTheDocument();
    if (won) bids!.push(bid("Other", "BBB222", 20, now - 2 * HOUR));
    fireEvent.click(within(dialog).getByRole("button", { name: "Close it" }));
    if (won) expect(await within(dialog).findByText("Someone bid meanwhile, so the auction wasn't ended.")).toBeInTheDocument();
    else await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(q.callsFor("PUBLISH_QDN_RESOURCE")).toHaveLength(won ? 0 : 1);
  });
});
