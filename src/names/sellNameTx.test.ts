import { describe, expect, it } from "vitest";
import { decodeSellName, encodeSellName, toAtomic, type SellNameTx } from "./sellNameTx";

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

const TX: SellNameTx = {
  timestamp: 1_797_000_000_000,
  txGroupId: 0,
  reference: new Uint8Array(64).fill(0x11),
  ownerPublicKey: new Uint8Array(32).fill(0x22),
  name: "spare",
  amount: toAtomic(12.5),
  fee: toAtomic(0.01),
};

describe("SELL_NAME bytes", () => {
  it("are laid out as Core's SellNameTransactionTransformer writes them", () => {
    const bytes = encodeSellName(TX);
    expect(bytes.length).toBe(137);
    // type 5, timestamp, txGroupId 0
    expect(hex(bytes.subarray(0, 16))).toBe("00000005000001a2658bf20000000000");
    expect(hex(bytes.subarray(16, 80))).toBe("11".repeat(64));
    expect(hex(bytes.subarray(80, 112))).toBe("22".repeat(32));
    // the name's byte length, then its UTF-8
    expect(hex(bytes.subarray(112, 121))).toBe("000000057370617265");
    // 12.5 QORT and the 0.01 fee, × 10^8
    expect(hex(bytes.subarray(121))).toBe("000000004a817c8000000000000f4240");
  });

  it("read back as they were written, unsigned or signed", () => {
    expect(decodeSellName(encodeSellName(TX))).toEqual(TX);
    const signature = new Uint8Array(64).fill(7);
    const signed = encodeSellName({ ...TX, signature });
    expect(signed.length).toBe(137 + 64);
    expect(decodeSellName(signed)).toEqual({ ...TX, signature });
    // A name in any script is its UTF-8 bytes.
    expect(decodeSellName(encodeSellName({ ...TX, name: "Ünïcode 名前" }))?.name).toBe("Ünïcode 名前");
  });

  it("aren't read when they aren't one whole SELL_NAME", () => {
    const bytes = encodeSellName(TX);
    const other = bytes.slice();
    other[3] = 7; // BUY_NAME
    expect(decodeSellName(other)).toBeNull();
    expect(decodeSellName(bytes.subarray(0, bytes.length - 1))).toBeNull();
    expect(decodeSellName(new Uint8Array([...bytes, 0]))).toBeNull();
    expect(decodeSellName(new Uint8Array(20))).toBeNull();
    const badText = bytes.slice();
    badText[116] = 0xff;
    expect(decodeSellName(badText)).toBeNull();
    expect(() => encodeSellName({ ...TX, name: "x".repeat(41) })).toThrow();
    expect(() => encodeSellName({ ...TX, reference: new Uint8Array(32) })).toThrow();
  });

  it("count QORT exactly to 8 decimals", () => {
    expect(toAtomic(12.5)).toBe(1_250_000_000n);
    expect(toAtomic(0.00000001)).toBe(1n);
    expect(toAtomic(0.1 + 0.2)).toBe(30_000_000n);
    expect(toAtomic(10_000_000)).toBe(1_000_000_000_000_000n);
    expect(toAtomic(3)).toBe(300_000_000n);
  });
});
