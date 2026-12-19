import { describe, expect, it } from "vitest";
import { base58Decode, base58Encode } from "./base58";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("base58", () => {
  it("encodes as Bitcoin's alphabet does, leading zero bytes as 1s", () => {
    expect(base58Encode(new Uint8Array())).toBe("");
    expect(base58Encode(new Uint8Array([0]))).toBe("1");
    expect(base58Encode(new Uint8Array([0, 0, 1]))).toBe("112");
    expect(base58Encode(bytes("a"))).toBe("2g");
    expect(base58Encode(bytes("Hello World!"))).toBe("2NEpo7TZRRrLZSi2U");
    expect(base58Encode(new Uint8Array([255, 255]))).toBe("LUv");
    expect(base58Encode(Uint8Array.from({ length: 32 }, (_, i) => i + 1))).toBe("4wBqpZM9xaSheZzJSMawUKKwhdpChKbZ5eu5ky4Vigw");
  });

  it("decodes back to the same bytes, and refuses what isn't base58", () => {
    expect([...(base58Decode("112") ?? [])]).toEqual([0, 0, 1]);
    expect(new TextDecoder().decode(base58Decode("2NEpo7TZRRrLZSi2U") ?? new Uint8Array())).toBe("Hello World!");
    expect(base58Decode("")).toEqual(new Uint8Array());
    for (const bad of ["0", "O", "I", "l", "abc+", " 2g"]) expect(base58Decode(bad)).toBeNull();
    for (let length = 0; length < 300; length += 37) {
      const sample = Uint8Array.from({ length }, (_, i) => (i < 3 ? 0 : (i * 89 + length) % 256));
      expect([...(base58Decode(base58Encode(sample)) ?? [])]).toEqual([...sample]);
    }
  });
});
