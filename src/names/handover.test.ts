import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installQortalMock, type QortalMock } from "../test/qortalMock";
import { decodeData64 } from "../test/fixtures/shop";
import { resetQdnCaches } from "../qdn/search";
import { base58Decode, base58Encode } from "../utils/base58";
import { pendingNames, resetPendingNames } from "./actions";
import type { NameAuction } from "./auctions";
import { resetNameCaches } from "./market";
import { decodeSellName, encodeSellName, toAtomic, TX_EXPIRY_MS } from "./sellNameTx";
import {
  buildNameSalePublish,
  buySignedSale,
  isLiveSale,
  nameSaleDescription,
  nameSaleFromRow,
  nameSaleIdentifier,
  SALE_MARGIN_MS,
  saleProblem,
  signSaleFor,
  type NameSaleDoc,
  type SaleStep,
} from "./handover";

const SELLER = "QSeLLerAddressxxxxxxxxxxxx9f3c2a";
const BUYER = "QBuyerAddressxxxxxxxxxxxxxx7b1d0e";
const SELLER_KEY = base58Encode(new Uint8Array(32).fill(0x22));
const BUYER_KEY = base58Encode(new Uint8Array(32).fill(0x33));
const REFERENCE = base58Encode(new Uint8Array(64).fill(0x11));
const NOW = 1_797_000_000_000;
const AUCTION: NameAuction = { name: "spare", uid: "AUCxxxx1", owner: SELLER, created: NOW - 5 * 86_400_000, terms: { v: 1, start: NOW - 5 * 86_400_000, end: NOW - 3_600_000, startingBid: 5, extendMinutes: 5 } };
const WINNER = { id: "q-store-namebid-AUCxxxx1-abc123", bidder: "Buyer", amount: 12.5, created: NOW - 4_000_000 };

let q: QortalMock;
/** The name as the stub node has it, and what was posted to it. */
let name: { owner: string; isForSale: boolean; salePrice: string | null };
let balances: Record<string, string>;
let processed: string[];
let processAnswer: { ok: boolean; status: number; body: string };
/** What the node has once it takes the sale (by default: on sale at the signed price, as in the next block). */
let afterProcess: () => void;

function stubNode() {
  name = { owner: SELLER, isForSale: false, salePrice: null };
  balances = { [BUYER]: "20.5", [SELLER]: "1" };
  processed = [];
  processAnswer = { ok: true, status: 200, body: "{}" };
  afterProcess = () => (name = { ...name, isForSale: true, salePrice: "12.50000000" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: { method?: string; body?: string }) => {
      const url = new URL(String(input), "http://node");
      const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
      if (url.pathname === "/transactions/process" && init?.method === "POST") {
        processed.push(String(init.body));
        if (processAnswer.ok || processAnswer.body.includes("TRANSACTION_ALREADY_EXISTS")) afterProcess();
        return { ok: processAnswer.ok, status: processAnswer.status, json: async () => JSON.parse(processAnswer.body), text: async () => processAnswer.body };
      }
      if (url.pathname === "/transactions/unitfee") return ok(1000000);
      if (url.pathname.startsWith("/addresses/balance/")) return ok(Number(balances[url.pathname.split("/").pop() as string] ?? 0));
      if (url.pathname === `/addresses/${SELLER}`) return ok({ address: SELLER, reference: REFERENCE, publicKey: SELLER_KEY });
      if (url.pathname === `/addresses/${BUYER}`) return ok({ address: BUYER, reference: REFERENCE, publicKey: BUYER_KEY });
      if (url.pathname === "/names/spare") return ok({ name: "spare", ...name });
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    })
  );
}

/** The seller's sale, signed: `at` is its time. */
function signedSale(over: { at?: number; amount?: number; name?: string; key?: Uint8Array } = {}): string {
  return base58Encode(
    encodeSellName({
      timestamp: over.at ?? NOW - 3_600_000,
      txGroupId: 0,
      reference: new Uint8Array(64).fill(0x11),
      ownerPublicKey: over.key ?? new Uint8Array(32).fill(0x22),
      name: over.name ?? "spare",
      amount: toAtomic(over.amount ?? 12.5),
      fee: 1_000_000n,
      signature: new Uint8Array(64).fill(9),
    })
  );
}

function doc(over: Partial<NameSaleDoc> = {}): NameSaleDoc {
  return { v: 1, name: "spare", auction: "AUCxxxx1", amount: 12.5, buyer: "Buyer", buyerAddress: BUYER, seller: SELLER, sale: signedSale(), until: NOW + 86_400_000, created: NOW - 3_600_000, ...over };
}

/** Hub hands over the sale document as the winner decrypts it. */
function hubWithSale(sale: NameSaleDoc) {
  q.on("FETCH_QDN_RESOURCE", async () => "ENCRYPTED");
  q.on("DECRYPT_DATA", async () => btoa(JSON.stringify(sale)));
}

beforeEach(() => {
  resetQdnCaches();
  resetNameCaches();
  resetPendingNames();
  stubNode();
  q = installQortalMock({
    GET_NAME_DATA: async (p) => (p.name === "Buyer" ? { name: "Buyer", owner: BUYER } : { name: p.name, owner: SELLER }),
    GET_ACCOUNT_DATA: async (p) => ({ address: p.address, publicKey: p.address === BUYER ? BUYER_KEY : SELLER_KEY }),
    // Hub signs: the bytes it was given, then a signature.
    SIGN_TRANSACTION: async (p) => base58Encode(new Uint8Array([...(base58Decode(String(p.unsignedBytes)) ?? []), ...new Uint8Array(64).fill(5)])),
    PUBLISH_MULTIPLE_QDN_RESOURCES: async () => true,
    BUY_NAME: async () => ({ signature: "BUYSIG" }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a name auction's signed sale: what it publishes", () => {
  it("says who it's for, at what bid and until when in its metadata, and reads that back for its auction only", () => {
    const description = nameSaleDescription({ auction: "AUCxxxx1", buyer: "Ann Smith+", amount: 12.5, until: NOW });
    expect(description).toBe(`namesale:AUCxxxx1;to:Ann%20Smith%2B;b:12.5;u:${NOW}`);
    const row = { name: "spare", service: "DOCUMENT_PRIVATE", identifier: nameSaleIdentifier("AUCxxxx1"), metadata: { title: "Name sale", description } };
    expect(nameSaleFromRow(row, AUCTION)).toEqual({ to: "Ann Smith+", amount: 12.5, until: NOW });
    expect(nameSaleFromRow({ ...row, name: "other" }, AUCTION)).toBeNull();
    expect(nameSaleFromRow({ ...row, identifier: "q-store-namesale-AUCxxxx2" }, AUCTION)).toBeNull();
    expect(nameSaleFromRow({ ...row, metadata: { title: "deleted", description: "deleted" } }, AUCTION)).toBeNull();
    expect(nameSaleFromRow({ ...row, metadata: { description: "namesale:AUCxxxx1;to:Ann;b:lots;u:1" } }, AUCTION)).toBeNull();
  });

  it("is live for the winner, at their bid, until its time", () => {
    const note = { to: "Buyer", amount: 12.5, until: NOW + 1 };
    expect(isLiveSale(note, WINNER, NOW)).toBe(true);
    expect(isLiveSale(note, WINNER, NOW + 1)).toBe(false);
    expect(isLiveSale({ ...note, to: "Other" }, WINNER, NOW)).toBe(false);
    expect(isLiveSale({ ...note, amount: 12 }, WINNER, NOW)).toBe(false);
    expect(isLiveSale(null, WINNER, NOW)).toBe(false);
  });

  it("goes out as one publish encrypted to the seller and the winner: the sale under the name, a Q-Mail under the seller's", () => {
    const request = buildNameSalePublish({ doc: doc(), sellerName: "Seller One", sellerPublicKey: SELLER_KEY, buyerPublicKey: BUYER_KEY, mailUid: "MAILUID1", now: NOW });
    expect(request).toMatchObject({ action: "PUBLISH_MULTIPLE_QDN_RESOURCES", encrypt: true, publicKeys: [SELLER_KEY, BUYER_KEY] });
    const [sale, mail] = request.resources;
    expect(sale).toMatchObject({ name: "spare", service: "DOCUMENT_PRIVATE", identifier: "q-store-namesale-AUCxxxx1", title: "Name sale", description: `namesale:AUCxxxx1;to:Buyer;b:12.5;u:${NOW + 86_400_000}` });
    expect(decodeData64(sale.data64)).toEqual(doc());
    expect(mail).toMatchObject({ name: "Seller One", service: "MAIL_PRIVATE", identifier: `qortal_qmail_Buyer_${BUYER.slice(-6)}_mail_MAILUID1` });
    const message = decodeData64(mail.data64);
    expect(message).toMatchObject({ recipient: "Buyer", subject: "spare is ready for you to buy", version: 1, attachments: [] });
    expect(message.htmlContent).toContain("Seller One has signed the sale over to you");
    expect(message.htmlContent).toContain("qortal://APP/Q-Shop/names/spare");
    // Nothing typed is taken as HTML.
    const odd = buildNameSalePublish({ doc: doc({ name: "<b>x</b>" }), sellerName: "A&B", sellerPublicKey: SELLER_KEY, buyerPublicKey: BUYER_KEY, mailUid: "M", now: NOW });
    expect(decodeData64(odd.resources[1].data64).htmlContent).not.toContain("<b>x</b>");
  });

  it("is refused unless it's the auction's name, at the winning bid, for the winner, signed and in time", () => {
    expect("tx" in saleProblem(doc(), AUCTION, WINNER, NOW)).toBe(true);
    const problem = (d: unknown, now = NOW) => {
      const checked = saleProblem(d, AUCTION, WINNER, now);
      return "problem" in checked ? checked.problem : null;
    };
    expect(problem(doc({ auction: "AUCxxxx2" }))).toBe("The signed sale isn't for this auction.");
    expect(problem(doc({ buyer: "Other" }))).toBe("The signed sale is for someone else.");
    expect(problem(doc({ sale: "not base58 0OIl" }))).toBe("The signed sale can't be read.");
    expect(problem(doc({ sale: signedSale({ name: "spare2" }) }))).toBe("The signed sale is for another name.");
    expect(problem(doc({ sale: signedSale({ amount: 1 }) }))).toBe("The signed sale isn't at your winning bid.");
    // Core takes it into a block within 24 hours of its time; the winner starts 10 minutes before.
    const at = NOW - TX_EXPIRY_MS + SALE_MARGIN_MS;
    expect(problem(doc({ sale: signedSale({ at }) }))).toBe("The signed sale has run out: the seller has to sign it again.");
    expect(problem(doc({ sale: signedSale({ at: at + 1 }) }))).toBeNull();
    const unsigned = base58Encode(encodeSellName({ ...decodeSellName(base58Decode(signedSale()) as Uint8Array)!, signature: undefined }));
    expect(problem(doc({ sale: unsigned }))).toBe("The signed sale can't be read.");
  });
});

describe("the seller signs the sale for the winner", () => {
  const seller = { address: SELLER, publicKey: SELLER_KEY, name: "Seller One" };

  it("signs a SELL_NAME at the winning bid without sending it, then publishes it for the winner", async () => {
    const result = await signSaleFor({ auction: AUCTION, winner: WINNER, seller, mailUid: "MAILUID1", now: () => NOW });
    expect(result).toEqual({ kind: "sent", until: NOW + TX_EXPIRY_MS - SALE_MARGIN_MS });
    const [sign] = q.callsFor("SIGN_TRANSACTION");
    expect(Object.keys(sign)).toEqual(["action", "unsignedBytes"]);
    const tx = decodeSellName(base58Decode(String(sign.unsignedBytes)) as Uint8Array);
    expect(tx).toEqual({ timestamp: NOW, txGroupId: 0, reference: base58Decode(REFERENCE), ownerPublicKey: base58Decode(SELLER_KEY), name: "spare", amount: 1_250_000_000n, fee: 1_000_000n });
    // Nothing went to the node: the winner sends it.
    expect(processed).toEqual([]);
    expect(q.callsFor("SELL_NAME")).toHaveLength(0);
    const [publish] = q.callsFor("PUBLISH_MULTIPLE_QDN_RESOURCES") as any[];
    expect(publish.publicKeys).toEqual([SELLER_KEY, BUYER_KEY]);
    const sent = decodeData64(publish.resources[0].data64);
    expect(sent).toMatchObject({ v: 1, name: "spare", auction: "AUCxxxx1", amount: 12.5, buyer: "Buyer", buyerAddress: BUYER, seller: SELLER, created: NOW });
    expect(decodeSellName(base58Decode(sent.sale) as Uint8Array)?.signature).toEqual(new Uint8Array(64).fill(5));
  });

  it("stops quietly when the seller declines in Hub, and says so when Hub's bytes aren't the sale", async () => {
    q.on("SIGN_TRANSACTION", async () => {
      throw new Error("User declined request");
    });
    expect(await signSaleFor({ auction: AUCTION, winner: WINNER, seller, mailUid: "M" })).toEqual({ kind: "declined" });
    q.on("SIGN_TRANSACTION", async () => signedSale({ amount: 1 }));
    expect(await signSaleFor({ auction: AUCTION, winner: WINNER, seller, mailUid: "M" })).toEqual({ kind: "failed", message: "Hub didn't give back the signed sale. Nothing was sent." });
    expect(q.callsFor("PUBLISH_MULTIPLE_QDN_RESOURCES")).toHaveLength(0);
  });

  it("signs nothing for a winner whose account can't be found, or who is the seller", async () => {
    q.on("GET_ACCOUNT_DATA", async () => ({}));
    expect(await signSaleFor({ auction: AUCTION, winner: WINNER, seller, mailUid: "M" })).toEqual({ kind: "failed", message: "Couldn't find the winner's account." });
    // A name that reads like a No in Hub's words is still an error, said out loud.
    expect(await signSaleFor({ auction: AUCTION, winner: { ...WINNER, bidder: "Cancel Culture" }, seller, mailUid: "M" })).toEqual({ kind: "failed", message: "Couldn't find the winner's account." });
    q.on("GET_NAME_DATA", async () => ({ owner: SELLER }));
    q.on("GET_ACCOUNT_DATA", async () => ({ publicKey: SELLER_KEY }));
    expect(await signSaleFor({ auction: AUCTION, winner: WINNER, seller, mailUid: "M" })).toEqual({ kind: "failed", message: "The winning bid is from your own account." });
    expect(q.callsFor("SIGN_TRANSACTION")).toHaveLength(0);
  });
});

describe("the winner buys the signed sale", () => {
  const run = (over: { now?: number; alive?: () => boolean } = {}) => {
    const steps: SaleStep[] = [];
    const result = buySignedSale({
      auction: AUCTION,
      winner: WINNER,
      buyerAddress: BUYER,
      onStep: (step) => steps.push(step),
      now: () => over.now ?? NOW,
      sleep: async () => undefined,
      isAlive: over.alive,
    });
    return { steps, result };
  };

  it("sends the seller's sale, waits for it to be on sale at the bid, then buys it through Hub", async () => {
    hubWithSale(doc());
    const { steps, result } = run();
    expect(await result).toEqual({ kind: "sent" });
    expect(steps).toEqual(["reading", "checking", "listing", "waiting", "buying"]);
    expect(processed).toEqual([doc().sale]);
    expect(q.callsFor("BUY_NAME")).toEqual([{ action: "BUY_NAME", nameForSale: "spare" }]);
    expect(pendingNames().get("spare")).toMatchObject({ kind: "buy", buyer: BUYER });
    expect(q.callsFor("DECRYPT_DATA")).toEqual([{ action: "DECRYPT_DATA", encryptedData: "ENCRYPTED" }]);
  });

  it("buys straight away when it's already on sale at the bid, and stops when it's on sale at another price", async () => {
    hubWithSale(doc());
    name = { owner: SELLER, isForSale: true, salePrice: "12.50000000" };
    expect(await run().result).toEqual({ kind: "sent" });
    expect(processed).toEqual([]);
    name = { owner: SELLER, isForSale: true, salePrice: "99.00000000" };
    expect(await run().result).toEqual({ kind: "failed", message: "It's on sale at another price now.", listed: false });
  });

  it("puts nothing on sale when the winner can't pay, the seller can't pay its fee, or it isn't the owner's", async () => {
    hubWithSale(doc());
    balances[BUYER] = "12.505";
    expect(await run().result).toEqual({ kind: "failed", message: "You don't have enough QORT for your bid and the fee yet.", listed: false });
    balances[BUYER] = "12.51";
    balances[SELLER] = "0.001";
    expect(await run().result).toEqual({ kind: "failed", message: "The seller doesn't have the QORT for the sale's fee right now. Try again later.", listed: false });
    balances[SELLER] = "1";
    hubWithSale(doc({ sale: signedSale({ key: new Uint8Array(32).fill(0x44) }) }));
    expect(await run().result).toEqual({ kind: "failed", message: "The signed sale isn't from the name's owner.", listed: false });
    name = { owner: "QSomeoneElsexxxxxxxxxxxxxxxxxx1", isForSale: false, salePrice: null };
    expect(await run().result).toEqual({ kind: "failed", message: "It has changed hands: it's no longer the seller's.", listed: false });
    hubWithSale(doc({ sale: signedSale({ at: NOW - TX_EXPIRY_MS }) }));
    expect(await run().result).toMatchObject({ kind: "failed", message: "The signed sale has run out: the seller has to sign it again." });
    expect(processed).toEqual([]);
    expect(q.callsFor("BUY_NAME")).toHaveLength(0);
  });

  it("says what the node said when it refuses the sale, and goes on when the node has it already", async () => {
    hubWithSale(doc());
    processAnswer = { ok: false, status: 400, body: JSON.stringify({ error: 312, message: "transaction invalid: name already for sale (NAME_ALREADY_FOR_SALE)" }) };
    expect(await run().result).toEqual({ kind: "failed", message: "Your node refused it: transaction invalid: name already for sale (NAME_ALREADY_FOR_SALE)", listed: false });
    expect(q.callsFor("BUY_NAME")).toHaveLength(0);
    // The node had it already (sent twice): it goes on waiting for it to be on sale.
    processAnswer = { ok: false, status: 400, body: JSON.stringify({ error: 312, message: "transaction invalid: transaction already exists (TRANSACTION_ALREADY_EXISTS)" }) };
    expect(await run().result).toEqual({ kind: "sent" });
    expect(processed).toHaveLength(2);
  });

  it("stops when someone else buys it first, when the dialog closes, and says when Hub's purchase is declined", async () => {
    hubWithSale(doc());
    // Someone buys it in the block it goes on sale in.
    afterProcess = () => (name = { owner: "QSomeoneElsexxxxxxxxxxxxxxxxxx1", isForSale: false, salePrice: null });
    expect(await run().result).toEqual({ kind: "failed", message: "Someone else bought it first.", listed: false });
    expect(processed).toHaveLength(1);

    name = { owner: SELLER, isForSale: false, salePrice: null };
    afterProcess = () => (name = { ...name, isForSale: true, salePrice: "12.50000000" });
    // Closed before it was sent: nothing goes to the node.
    expect(await run({ alive: () => false }).result).toEqual({ kind: "stopped" });
    expect(processed).toHaveLength(1);
    expect(q.callsFor("BUY_NAME")).toHaveLength(0);

    q.on("BUY_NAME", async () => {
      throw new Error("User declined request");
    });
    name = { owner: SELLER, isForSale: false, salePrice: null };
    expect(await run().result).toEqual({ kind: "declined", listed: true });
  });
});
