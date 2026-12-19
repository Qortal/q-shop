/**
 * A SELL_NAME transaction as bytes, for a sale the seller signs now and the
 * winner of a name auction sends later (names/handover.ts). Core's layout
 * (SellNameTransactionTransformer, after TransactionTransformer's common
 * part), every number big-endian:
 *
 *   type int32 (5) · timestamp int64 (ms) · txGroupId int32 · reference (64
 *   bytes) · owner's public key (32) · name (int32 byte length, then UTF-8) ·
 *   amount int64 · fee int64 · signature (64 bytes, once signed)
 *
 * Amounts are QORT × 10^8. Core takes any 64-byte reference since 2022
 * (blockchain.json disableReferenceTimestamp), and drops a transaction that
 * isn't in a block within 24 hours of its timestamp (transactionExpiryPeriod).
 * Built here rather than with Core's POST /names/sell, which nodes that keep
 * their API restricted (Core's default on mainnet) refuse.
 */
import { amountString } from "../auctions/rules";

export const SELL_NAME_TYPE = 5;
/** Core's transactionExpiryPeriod: how long a signed transaction can still go into a block. */
export const TX_EXPIRY_MS = 24 * 60 * 60_000;
export const REFERENCE_LENGTH = 64;
export const PUBLIC_KEY_LENGTH = 32;
export const SIGNATURE_LENGTH = 64;
/** Core's longest name in UTF-8 bytes (Name.MAX_NAME_SIZE). */
const MAX_NAME_BYTES = 40;
/** Everything before the name's bytes: type, timestamp, group, reference, key, the name's length. */
const HEAD = 4 + 8 + 4 + REFERENCE_LENGTH + PUBLIC_KEY_LENGTH + 4;

export interface SellNameTx {
  /** Its time (ms): Core drops it 24 hours later. */
  timestamp: number;
  txGroupId: number;
  reference: Uint8Array;
  ownerPublicKey: Uint8Array;
  name: string;
  /** The price, QORT × 10^8. */
  amount: bigint;
  /** QORT × 10^8. */
  fee: bigint;
  /** Present once signed. */
  signature?: Uint8Array;
}

/** QORT × 10^8 from an amount in QORT, through the plain decimals a bid is written in (exact to 8 decimals). */
export function toAtomic(qort: number): bigint {
  const [whole, fraction = ""] = amountString(qort).split(".");
  return BigInt(whole) * 100_000_000n + BigInt(fraction.padEnd(8, "0"));
}

export function encodeSellName(tx: SellNameTx): Uint8Array {
  if (tx.reference.length !== REFERENCE_LENGTH) throw new Error("A reference is 64 bytes");
  if (tx.ownerPublicKey.length !== PUBLIC_KEY_LENGTH) throw new Error("A public key is 32 bytes");
  if (tx.signature && tx.signature.length !== SIGNATURE_LENGTH) throw new Error("A signature is 64 bytes");
  const name = new TextEncoder().encode(tx.name);
  if (name.length < 1 || name.length > MAX_NAME_BYTES) throw new Error("A name is 1 to 40 bytes");
  const out = new Uint8Array(HEAD + name.length + 16 + (tx.signature ? SIGNATURE_LENGTH : 0));
  const view = new DataView(out.buffer);
  view.setInt32(0, SELL_NAME_TYPE);
  view.setBigInt64(4, BigInt(tx.timestamp));
  view.setInt32(12, tx.txGroupId);
  out.set(tx.reference, 16);
  out.set(tx.ownerPublicKey, 16 + REFERENCE_LENGTH);
  view.setInt32(HEAD - 4, name.length);
  out.set(name, HEAD);
  let at = HEAD + name.length;
  view.setBigInt64(at, tx.amount);
  at += 8;
  view.setBigInt64(at, tx.fee);
  at += 8;
  if (tx.signature) out.set(tx.signature, at);
  return out;
}

/** The transaction, or null when the bytes aren't one whole SELL_NAME (unsigned or signed). */
export function decodeSellName(bytes: Uint8Array): SellNameTx | null {
  if (bytes.length < HEAD) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getInt32(0) !== SELL_NAME_TYPE) return null;
  const nameLength = view.getInt32(HEAD - 4);
  if (nameLength < 1 || nameLength > MAX_NAME_BYTES) return null;
  const tail = bytes.length - HEAD - nameLength;
  if (tail !== 16 && tail !== 16 + SIGNATURE_LENGTH) return null;
  let name: string;
  try {
    name = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(HEAD, HEAD + nameLength));
  } catch {
    return null;
  }
  const at = HEAD + nameLength;
  return {
    timestamp: Number(view.getBigInt64(4)),
    txGroupId: view.getInt32(12),
    reference: bytes.slice(16, 16 + REFERENCE_LENGTH),
    ownerPublicKey: bytes.slice(16 + REFERENCE_LENGTH, HEAD - 4),
    name,
    amount: view.getBigInt64(at),
    fee: view.getBigInt64(at + 8),
    ...(tail > 16 && { signature: bytes.slice(at + 16) }),
  };
}
