/**
 * A name auction ends with a private sale to its winner (Simon, 2026-12-18,
 * after Q-Assets' name transfers: gitea.qortal.link/crowetic/Q-Assets,
 * src/utils/nbaTransfers.ts).
 *
 * Core sells a name to whoever buys it first: SELL_NAME names no buyer. Listed
 * for the winner (names/auctions.ts), the name stays on open sale at the
 * winning bid until they come back. Instead, the seller signs the SELL_NAME
 * without sending it and publishes it encrypted to the winner and themselves.
 * The winner's Q-Shop sends it when they are ready, waits for the next block
 * (Core takes a BUY_NAME only once the sale is in one), then asks Hub to buy
 * it. The name is on sale for about one block: someone else could still buy
 * it in that block, paying the seller the same.
 *
 * - DOCUMENT_PRIVATE `q-store-namesale-<auction uid>` under the name for
 *   auction (only its owner can publish there), encrypted to the seller and
 *   the winner: JSON `{v: 1, name, auction, amount, buyer, buyerAddress,
 *   seller, sale, until, created}`, `sale` the signed SELL_NAME in base58
 *   (names/sellNameTx.ts). Metadata `title: "Name sale"`, `description:
 *   "namesale:<uid>;to:<winner, URI-encoded>;b:<amount>;u:<until>"`, so one
 *   search tells both sides where it stands.
 * - In the same publish, a Q-Mail to the winner (MAIL_PRIVATE under the
 *   seller's name, in the identifier and JSON an order's mail uses).
 * - Core takes a signed transaction into a block within 24 hours of its time
 *   or never, so the winner has until 10 minutes before that (`until`). Then
 *   the seller signs again (over the same identifier) or lists it publicly.
 *
 * New data, additive only: Q-Shop 1 and Q-Shop+ never read it.
 */
import { PUBLISH_TIMEOUT_MS } from "../money/checkout";
import { escapeHtml, formatLlll } from "../money/order";
import { orderMailIdentifier } from "../qdn/identifiers";
import { errorMessage, isHubDecline } from "../qdn/hubErrors";
import { isDeletedRow } from "../qdn/deleted";
import { nameLink } from "../qdn/links";
import { base64ToJson, jsonToBase64 } from "../qdn/payloads";
import { invalidateQdnSearches, searchQdn, type QdnResourceSummary } from "../qdn/search";
import { amountString, roundQort, type Bid } from "../auctions/rules";
import { APP_NAME } from "../constants/plus";
import { base58Decode, base58Encode } from "../utils/base58";
import { buyName, sendSignedSale } from "./actions";
import type { NameAuction } from "./auctions";
import { fetchNameState } from "./market";
import { t } from "../i18n/i18n";
import { decodeSellName, encodeSellName, PUBLIC_KEY_LENGTH, REFERENCE_LENGTH, SIGNATURE_LENGTH, toAtomic, TX_EXPIRY_MS, type SellNameTx } from "./sellNameTx";

export const NAME_SALE_BASE = "q-store-namesale";
export const NAME_SALE_TITLE = "Name sale";
/** The winner starts by this long before Core's 24 hours run out, so the sale is in a block in time. */
export const SALE_MARGIN_MS = 10 * 60_000;
/** How often the winner's Q-Shop looks whether the sale is in a block yet, and for how long. */
export const SALE_POLL_MS = 4_000;
export const SALE_WAIT_MS = 10 * 60_000;

export function nameSaleIdentifier(uid: string): string {
  return `${NAME_SALE_BASE}-${uid}`;
}

/** The encrypted document. */
export interface NameSaleDoc {
  v: 1;
  /** The name for sale. */
  name: string;
  /** The auction's uid. */
  auction: string;
  /** The winning bid, in QORT. */
  amount: number;
  /** The winner's name and address. */
  buyer: string;
  buyerAddress: string;
  /** The seller's address. */
  seller: string;
  /** The signed SELL_NAME, base58. */
  sale: string;
  /** The winner sends it before then (ms). */
  until: number;
  created: number;
}

/** What its search row says, without decrypting it. */
export interface NameSaleNote {
  /** The winner it was signed for. */
  to: string;
  amount: number;
  until: number;
}

export function nameSaleDescription(doc: Pick<NameSaleDoc, "auction" | "buyer" | "amount" | "until">): string {
  return `namesale:${doc.auction};to:${encodeURIComponent(doc.buyer)};b:${amountString(doc.amount)};u:${doc.until}`;
}

const NOTE = /^namesale:([A-Za-z0-9]{6,16});to:(\S{1,200});b:(\d{1,9}(?:\.\d{1,8})?);u:(\d{1,15})$/;

/** The sale's row for this auction, or null when the row isn't one (another identifier or name, a tombstone, bad metadata). */
export function nameSaleFromRow(row: QdnResourceSummary, auction: Pick<NameAuction, "name" | "uid">): NameSaleNote | null {
  if (!row || row.name !== auction.name || row.identifier !== nameSaleIdentifier(auction.uid) || isDeletedRow(row)) return null;
  const match = NOTE.exec(row.metadata?.description?.trim() ?? "");
  if (!match || match[1] !== auction.uid) return null;
  let to: string;
  try {
    to = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  return { to, amount: Number(match[3]), until: Number(match[4]) };
}

/** The auction's signed sale as its search row says, or null when there is none. */
export async function fetchNameSale(auction: Pick<NameAuction, "name" | "uid">, options: { fresh?: boolean } = {}): Promise<NameSaleNote | null> {
  const rows = await searchQdn(
    { service: "DOCUMENT_PRIVATE", name: auction.name, identifier: nameSaleIdentifier(auction.uid), prefix: true, exactmatchnames: true, includemetadata: true, limit: 20 },
    { fresh: options.fresh }
  );
  for (const row of rows) {
    const note = nameSaleFromRow(row, auction);
    if (note) return note;
  }
  return null;
}

/** Whether the note is a sale the winner can still send: theirs, at their bid, in time. */
export function isLiveSale(note: NameSaleNote | null, winner: Pick<Bid, "bidder" | "amount">, now: number): boolean {
  return !!note && note.to === winner.bidder && toAtomic(note.amount) === toAtomic(winner.amount) && note.until > now;
}

/** The winner's Q-Mail: what they won and where to buy it. */
export function nameSaleMailHtml(doc: NameSaleDoc, sellerName: string): string {
  const name = escapeHtml(doc.name);
  return `<div style="text-align: left; line-height: 1.5;">
    <p style="margin: 0 0 12px;">You won the auction of <strong>${name}</strong> at ${escapeHtml(amountString(doc.amount))} QORT.</p>
    <p style="margin: 0 0 12px;">${escapeHtml(sellerName)} has signed the sale over to you. Open ${name} in ${escapeHtml(APP_NAME)} and buy it by ${escapeHtml(formatLlll(doc.until))}:</p>
    <p style="margin: 0 0 12px;">${escapeHtml(nameLink(doc.name))}</p>
    <p style="margin: 28px 0 0; padding-top: 12px; border-top: 1px solid rgba(128, 128, 128, 0.35); font-size: 13px; opacity: 0.75;">
      Sent by ${escapeHtml(APP_NAME)} when the seller signed the sale. It goes on sale only when you buy it, for the minute that takes; after the time above the seller has to sign it again.
    </p>
  </div>`;
}

/** The one encrypted publish: the sale under the name for auction, and the winner's mail under the seller's name. */
export function buildNameSalePublish(args: { doc: NameSaleDoc; sellerName: string; sellerPublicKey: string; buyerPublicKey: string; mailUid: string; now: number }) {
  const { doc } = args;
  const mail = {
    title: `${doc.name} for ${doc.buyer}`,
    subject: `${doc.name} is ready for you to buy`.slice(0, 120),
    createdAt: args.now,
    version: 1,
    attachments: [],
    textContent: "",
    htmlContent: nameSaleMailHtml(doc, args.sellerName),
    generalData: { thread: [] },
    recipient: doc.buyer,
  };
  return {
    action: "PUBLISH_MULTIPLE_QDN_RESOURCES" as const,
    resources: [
      {
        action: "PUBLISH_QDN_RESOURCE" as const,
        name: doc.name,
        service: "DOCUMENT_PRIVATE",
        identifier: nameSaleIdentifier(doc.auction),
        data64: jsonToBase64(doc),
        title: NAME_SALE_TITLE,
        description: nameSaleDescription(doc),
      },
      {
        action: "PUBLISH_QDN_RESOURCE" as const,
        name: args.sellerName,
        service: "MAIL_PRIVATE",
        identifier: orderMailIdentifier(doc.buyer, doc.buyerAddress, args.mailUid),
        data64: jsonToBase64(mail),
      },
    ],
    encrypt: true,
    publicKeys: [args.sellerPublicKey, args.buyerPublicKey],
  };
}

// ------------------------------------------------------------ Core reads

async function coreJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(t("Your node couldn't answer ({address}).", { address: url.split("?")[0] }));
  return response.json();
}

/** A transaction type's fee, QORT × 10^8 (Core's /transactions/unitfee). */
export async function unitFee(txType: "SELL_NAME" | "BUY_NAME"): Promise<bigint> {
  const fee = String(await coreJson(`/transactions/unitfee?txType=${txType}`));
  if (!/^\d{1,15}$/.test(fee)) throw new Error(t("Your node didn't say the fee."));
  return BigInt(fee);
}

/** An address's QORT, QORT × 10^8. */
export async function balanceOf(address: string): Promise<bigint> {
  const balance = Number(await coreJson(`/addresses/balance/${encodeURIComponent(address)}`));
  if (!Number.isFinite(balance) || balance < 0) throw new Error(t("Your node didn't say the balance."));
  return toAtomic(balance);
}

/** An account's public key and last reference, as Core has them. */
async function accountOf(address: string): Promise<{ publicKey: string | null; reference: string | null }> {
  const data = (await coreJson(`/addresses/${encodeURIComponent(address)}`)) as { publicKey?: unknown; reference?: unknown } | null;
  return {
    publicKey: typeof data?.publicKey === "string" && data.publicKey ? data.publicKey : null,
    reference: typeof data?.reference === "string" && data.reference ? data.reference : null,
  };
}

/**
 * The address and public key behind the winner's name, as Hub gives them (GET_NAME_DATA, GET_ACCOUNT_DATA).
 * The error leaves the name out: one with "cancel" in it would read as the seller's own No (qdn/hubErrors.ts).
 */
async function accountOfName(name: string): Promise<{ address: string; publicKey: string }> {
  const data = await qortalRequest({ action: "GET_NAME_DATA", name });
  const address = typeof data?.owner === "string" ? data.owner : "";
  const account = address ? await qortalRequest({ action: "GET_ACCOUNT_DATA", address }) : null;
  if (!address || typeof account?.publicKey !== "string" || !account.publicKey) throw new Error(t("Couldn't find the winner's account."));
  return { address, publicKey: account.publicKey };
}

/** A 64-byte reference: the account's last one, or random bytes (Core checks only the length since 2022). */
function referenceBytes(reference: string | null): Uint8Array {
  const bytes = reference ? base58Decode(reference) : null;
  if (bytes && bytes.length === REFERENCE_LENGTH) return bytes;
  return crypto.getRandomValues(new Uint8Array(REFERENCE_LENGTH));
}

/** Whether `signed` is `unsigned` with a signature after it. */
function isSigned(signed: Uint8Array, unsigned: Uint8Array): boolean {
  if (signed.length !== unsigned.length + SIGNATURE_LENGTH) return false;
  for (let i = 0; i < unsigned.length; i++) if (signed[i] !== unsigned[i]) return false;
  return true;
}

// ------------------------------------------------------------ the seller

export type SignSaleResult = { kind: "sent"; until: number } | { kind: "declined" } | { kind: "failed"; message: string };

/**
 * The seller signs the sale at the winning bid (Hub's SIGN_TRANSACTION, which
 * checks it with Core and doesn't send it) and publishes it for the winner.
 * The winner's account is looked up first, so nothing is signed for an
 * account that can't be found.
 */
export async function signSaleFor(args: {
  auction: NameAuction;
  winner: Bid;
  seller: { address: string; publicKey: string | null; name: string | null };
  mailUid: string;
  now?: () => number;
}): Promise<SignSaleResult> {
  const { auction, winner } = args;
  const now = args.now ?? Date.now;
  try {
    const buyer = await accountOfName(winner.bidder);
    if (buyer.address === args.seller.address) return { kind: "failed", message: t("The winning bid is from your own account.") };
    const publicKey = args.seller.publicKey ?? (await qortalRequest({ action: "GET_USER_ACCOUNT" }))?.publicKey;
    const ownerPublicKey = typeof publicKey === "string" ? base58Decode(publicKey) : null;
    if (!ownerPublicKey || ownerPublicKey.length !== PUBLIC_KEY_LENGTH) return { kind: "failed", message: t("Couldn't read your account's public key. Sign in again.") };
    const [fee, account] = await Promise.all([unitFee("SELL_NAME"), accountOf(args.seller.address)]);
    const created = now();
    const unsigned = encodeSellName({
      timestamp: created,
      txGroupId: 0,
      reference: referenceBytes(account.reference),
      ownerPublicKey,
      name: auction.name,
      amount: toAtomic(winner.amount),
      fee,
    });
    const signed = await qortalRequest({ action: "SIGN_TRANSACTION", unsignedBytes: base58Encode(unsigned) });
    const signedBytes = typeof signed === "string" ? base58Decode(signed) : null;
    if (!signedBytes || !isSigned(signedBytes, unsigned)) return { kind: "failed", message: t("Hub didn't give back the signed sale. Nothing was sent.") };
    const until = created + TX_EXPIRY_MS - SALE_MARGIN_MS;
    const doc: NameSaleDoc = {
      v: 1,
      name: auction.name,
      auction: auction.uid,
      amount: roundQort(winner.amount),
      buyer: winner.bidder,
      buyerAddress: buyer.address,
      seller: args.seller.address,
      sale: signed as string,
      until,
      created,
    };
    await qortalRequestWithTimeout(
      buildNameSalePublish({
        doc,
        sellerName: args.seller.name ?? auction.name,
        sellerPublicKey: publicKey as string,
        buyerPublicKey: buyer.publicKey,
        mailUid: args.mailUid,
        now: created,
      }),
      PUBLISH_TIMEOUT_MS
    );
    invalidateQdnSearches((url) => url.includes(NAME_SALE_BASE));
    return { kind: "sent", until };
  } catch (error) {
    if (isHubDecline(error)) return { kind: "declined" };
    return { kind: "failed", message: errorMessage(error, t("Couldn't sign the sale. Try again.")) };
  }
}

// ------------------------------------------------------------ the winner

/** Fetches and decrypts the sale (only the seller and the winner can). */
export async function readNameSale(auction: Pick<NameAuction, "name" | "uid">): Promise<NameSaleDoc> {
  const data = await qortalRequest({
    action: "FETCH_QDN_RESOURCE",
    name: auction.name,
    service: "DOCUMENT_PRIVATE",
    identifier: nameSaleIdentifier(auction.uid),
    encoding: "base64",
  });
  if (typeof data !== "string" || !data) throw new Error(t("Couldn't read the signed sale."));
  const decrypted = await qortalRequest({ action: "DECRYPT_DATA", encryptedData: data });
  if (typeof decrypted !== "string" || !decrypted) throw new Error(t("Couldn't open the signed sale."));
  return base64ToJson<NameSaleDoc>(decrypted);
}

/**
 * What's wrong with the sale for this winner, or null when it's right: the
 * auction's name at exactly their bid, signed, made for them, still in time.
 * Who signed it is checked against the chain in buySignedSale.
 */
export function saleProblem(doc: unknown, auction: Pick<NameAuction, "name" | "uid">, winner: Pick<Bid, "bidder" | "amount">, now: number): { problem: string } | { tx: SellNameTx } {
  const d = doc as Partial<NameSaleDoc> | null;
  if (!d || d.v !== 1 || d.name !== auction.name || d.auction !== auction.uid || typeof d.sale !== "string") return { problem: t("The signed sale isn't for this auction.") };
  if (d.buyer !== winner.bidder) return { problem: t("The signed sale is for someone else.") };
  const bytes = base58Decode(d.sale);
  const tx = bytes ? decodeSellName(bytes) : null;
  if (!tx || !tx.signature) return { problem: t("The signed sale can't be read.") };
  if (tx.name !== auction.name) return { problem: t("The signed sale is for another name.") };
  if (tx.amount !== toAtomic(winner.amount)) return { problem: t("The signed sale isn't at your winning bid.") };
  if (tx.timestamp + TX_EXPIRY_MS - SALE_MARGIN_MS <= now) return { problem: t("The signed sale has run out: the seller has to sign it again.") };
  return { tx };
}

export type SaleStep = "reading" | "checking" | "listing" | "waiting" | "buying";

export type BuySaleResult =
  | { kind: "sent" }
  | { kind: "declined"; listed: boolean }
  | { kind: "failed"; message: string; listed: boolean }
  | { kind: "stopped" };

const sleepFor = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The winner's side, in one go: read the sale and check it; check that the
 * name is still the seller's and not for sale, that the seller can pay the
 * sale's fee and the winner the bid and the purchase's fee (so it isn't put
 * on sale with nobody able to buy it); send the seller's signed sale; wait
 * for it to be in a block; then BUY_NAME through Hub, as the Buy button does.
 * `listed` says whether the name is on sale at the bid when it stops short.
 */
export async function buySignedSale(args: {
  auction: NameAuction;
  winner: Bid;
  buyerAddress: string;
  onStep?: (step: SaleStep) => void;
  isAlive?: () => boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<BuySaleResult> {
  const { auction, winner } = args;
  const now = args.now ?? Date.now;
  const sleep = args.sleep ?? sleepFor;
  const alive = args.isAlive ?? (() => true);
  const amount = toAtomic(winner.amount);
  const atBid = (price: number | null) => price !== null && toAtomic(price) === amount;

  args.onStep?.("reading");
  let doc: NameSaleDoc;
  try {
    doc = await readNameSale(auction);
  } catch (error) {
    return { kind: "failed", message: errorMessage(error, t("Couldn't open the signed sale.")), listed: false };
  }
  const checked = saleProblem(doc, auction, winner, now());
  if ("problem" in checked) return { kind: "failed", message: checked.problem, listed: false };
  const { tx } = checked;

  args.onStep?.("checking");
  let listed: boolean;
  try {
    const state = await fetchNameState(auction.name);
    if (!state) return { kind: "failed", message: t("Your node couldn't read the name. Try again."), listed: false };
    if (state.owner !== auction.owner) return { kind: "failed", message: t("It has changed hands: it's no longer the seller's."), listed: false };
    listed = state.forSale;
    if (listed && !atBid(state.price)) return { kind: "failed", message: t("It's on sale at another price now."), listed: false };
    if (!listed) {
      const [seller, buyFee, mine, theirs] = await Promise.all([accountOf(auction.owner), unitFee("BUY_NAME"), balanceOf(args.buyerAddress), balanceOf(auction.owner)]);
      if (seller.publicKey !== base58Encode(tx.ownerPublicKey)) return { kind: "failed", message: t("The signed sale isn't from the name's owner."), listed: false };
      if (mine < amount + buyFee) return { kind: "failed", message: t("You don't have enough QORT for your bid and the fee yet."), listed: false };
      if (theirs < tx.fee) return { kind: "failed", message: t("The seller doesn't have the QORT for the sale's fee right now. Try again later."), listed: false };
    }
  } catch (error) {
    return { kind: "failed", message: errorMessage(error, t("Your node couldn't check it. Try again.")), listed: false };
  }
  if (!alive()) return { kind: "stopped" };

  if (!listed) {
    args.onStep?.("listing");
    const sent = await sendSignedSale(auction.name, doc.sale, winner.amount);
    if (sent.kind !== "sent") return { kind: "failed", message: sent.kind === "failed" ? sent.message : t("It wasn't sent."), listed: false };
    args.onStep?.("waiting");
    const deadline = now() + SALE_WAIT_MS;
    for (;;) {
      if (!alive()) return { kind: "stopped" };
      const state = await fetchNameState(auction.name);
      if (state && state.owner !== auction.owner) return { kind: "failed", message: t("Someone else bought it first."), listed: false };
      if (state?.forSale && atBid(state.price)) break;
      if (now() >= deadline) return { kind: "failed", message: t("It's taking longer than usual to go on sale. Once it shows on sale at your bid, buy it here."), listed: false };
      await sleep(SALE_POLL_MS);
    }
  }
  if (!alive()) return { kind: "stopped" };

  args.onStep?.("buying");
  const bought = await buyName(auction.name, args.buyerAddress);
  if (bought.kind === "sent") return { kind: "sent" };
  if (bought.kind === "declined") return { kind: "declined", listed: true };
  return { kind: "failed", message: bought.message, listed: true };
}
