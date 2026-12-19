import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../test/renderWithProviders";
import { installQortalMock, type QortalMock } from "../test/qortalMock";
import { decodeData64 } from "../test/fixtures/shop";
import { resetQdnCaches } from "../qdn/search";
import { resetConfirmCaches } from "../auctions/confirm";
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

let q: QortalMock;
let now: number;
let auction: NameAuction;
let name: { owner: string; isForSale: boolean; salePrice: string | null };
/** The sale's search row (null: none published). */
let saleRow: Record<string, unknown> | null;
let processed: string[];

function setup() {
  now = Date.now();
  auction = { name: "spare", uid: "AUCxxxx1", owner: SELLER, created: now - 2 * 86_400_000, terms: { v: 1, start: now - 2 * 86_400_000, end: now - 3_600_000, startingBid: 5, extendMinutes: 5 } };
  name = { owner: SELLER, isForSale: false, salePrice: null };
  saleRow = null;
  processed = [];
  const bid = { name: "Buyer", service: "DOCUMENT", identifier: "q-store-namebid-AUCxxxx1-abc123", created: now - 86_400_000, metadata: { title: "Bid", description: "bid:12.5;to:spare" } };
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
        if (p.get("identifier")?.startsWith("q-store-namebid-AUCxxxx1-")) return ok([bid]);
        if (p.get("service") === "DOCUMENT_PRIVATE" && p.get("identifier") === nameSaleIdentifier("AUCxxxx1")) return ok(saleRow ? [saleRow] : []);
        return ok([]);
      }
      if (url.pathname === "/transactions/search") return ok([]);
      if (url.pathname === "/transactions/unitfee") return ok(1000000);
      if (url.pathname.startsWith("/addresses/balance/")) return ok(50);
      if (url.pathname === `/addresses/${SELLER}`) return ok({ address: SELLER, reference: REFERENCE, publicKey: SELLER_KEY });
      if (url.pathname.startsWith("/names/primary/")) return ok({ name: url.pathname.endsWith(SELLER) ? "Seller One" : "Buyer" });
      if (url.pathname === "/names/spare") return ok({ name: "spare", ...name });
      if (url.pathname === "/names/Buyer") return ok({ name: "Buyer", owner: BUYER, isForSale: false });
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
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
  resetConfirmCaches();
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
