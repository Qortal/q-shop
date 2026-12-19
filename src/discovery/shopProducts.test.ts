import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActivityIndex } from "./activity";
import { shopKey } from "./shopIndex";
import {
  EMPTY_INDEX_MAX_BYTES,
  forgetFailedShopProducts,
  getShopProductsRead,
  indexToRead,
  listsProducts,
  requestShopProducts,
  resetShopProducts,
  shopProducts,
} from "./shopProducts";

const KEY = shopKey("Seller Name", "q-store-general-my-shop");
const shop = { key: KEY };

function stubFetch(answer: (url: string) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>) {
  const fetchMock = vi.fn(async (input: string) => {
    const { status, body } = await answer(String(input));
    return { ok: status === 200, status, json: async () => body, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const activity = (entries: Record<string, { size: number; updated: number }>, complete = true): ActivityIndex => ({
  byShop: new Map(Object.entries(entries)),
  complete,
});

const entry = (status?: string) => ({ catalogueId: "q-store-catalogue-my-shop-C1", created: 1, priceQort: 2, ...(status && { status }) });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a shop's products", () => {
  it("counts what the shop page lists: available, out of stock, or no status yet; not retired", () => {
    expect(listsProducts({ products: { a: entry("AVAILABLE") } })).toBe(true);
    expect(listsProducts({ products: { a: entry("OUT_OF_STOCK") } })).toBe(true);
    expect(listsProducts({ products: { a: entry() } })).toBe(true);
    expect(listsProducts({ products: { a: entry("RETIRED"), b: entry("RETIRED") } })).toBe(false);
    expect(listsProducts({ products: { a: entry("RETIRED"), b: entry("AVAILABLE") } })).toBe(true);
    expect(listsProducts({ products: {} })).toBe(false);
    // An entry without a catalogue is skipped, as the shop page skips it.
    expect(listsProducts({ products: { a: { status: "AVAILABLE" } } })).toBe(false);
    expect(listsProducts({ deleted: true })).toBe(false);
    expect(listsProducts(null)).toBe(false);
  });

  it("settles most shops from the search: no index, or one too small for a product, is none", () => {
    expect(shopProducts(shop, activity({}), undefined)).toBe("none");
    // Past 500 indexes the search stops short: the shop could have any.
    expect(shopProducts(shop, activity({}, false), undefined)).toBe("unknown");
    expect(shopProducts(shop, activity({ [KEY]: { size: EMPTY_INDEX_MAX_BYTES - 1, updated: 5 } }), undefined)).toBe("none");
    expect(shopProducts(shop, activity({ [KEY]: { size: 600, updated: 5 } }), undefined)).toBe("unknown");
    // Only an index the search can't settle is read.
    expect(indexToRead(shop, activity({ [KEY]: { size: 150, updated: 5 } }))).toBeUndefined();
    expect(indexToRead(shop, activity({}))).toBeUndefined();
    expect(indexToRead(shop, activity({ [KEY]: { size: 600, updated: 5 } }))).toBe(5);
  });

  it("goes by a read of the current index, and by the search again once the index changes", () => {
    const index = activity({ [KEY]: { size: 600, updated: 5 } });
    expect(shopProducts(shop, index, { status: "ready", updated: 5, listed: false })).toBe("none");
    expect(shopProducts(shop, index, { status: "ready", updated: 5, listed: true })).toBe("some");
    expect(shopProducts(shop, index, { status: "loading", updated: 5 })).toBe("unknown");
    expect(shopProducts(shop, index, { status: "failed", updated: 5 })).toBe("unknown");
    const changed = activity({ [KEY]: { size: 600, updated: 9 } });
    expect(shopProducts(shop, changed, { status: "ready", updated: 5, listed: false })).toBe("unknown");
  });

  it("reads an index once per version, under the owner's name, and again (fresh) once it changes", async () => {
    const fetchMock = stubFetch(() => ({ status: 200, body: { products: { a: entry("RETIRED") } } }));
    await Promise.all([
      requestShopProducts("Seller Name", "q-store-general-my-shop", 5),
      requestShopProducts("Seller Name", "q-store-general-my-shop", 5),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/arbitrary/DOCUMENT/Seller%20Name/q-store-general-my-shop-datacontainer");
    expect(getShopProductsRead(KEY)).toEqual({ status: "ready", updated: 5, listed: false });
    await requestShopProducts("Seller Name", "q-store-general-my-shop", 5);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    stubFetch(() => ({ status: 200, body: { products: { a: entry("AVAILABLE") } } }));
    await requestShopProducts("Seller Name", "q-store-general-my-shop", 9);
    expect(getShopProductsRead(KEY)).toEqual({ status: "ready", updated: 9, listed: true });
  });

  it("keeps a shop it can't read listed, asks again only after a pull to refresh, and takes a delete marker as none", async () => {
    let answer: { status: number; body: unknown } = { status: 404, body: { error: 1401 } };
    const fetchMock = stubFetch(() => answer);
    await requestShopProducts("Seller Name", "q-store-general-my-shop", 5);
    expect(getShopProductsRead(KEY)).toEqual({ status: "failed", updated: 5 });
    await requestShopProducts("Seller Name", "q-store-general-my-shop", 5);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    forgetFailedShopProducts();
    expect(getShopProductsRead(KEY)).toBeUndefined();
    answer = { status: 200, body: "D" };
    await requestShopProducts("Seller Name", "q-store-general-my-shop", 5);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getShopProductsRead(KEY)).toEqual({ status: "ready", updated: 5, listed: false });
  });

  it("stops at a reset between tests: a read in flight writes nothing", async () => {
    let release: () => void = () => {};
    stubFetch(() => new Promise((resolve) => (release = () => resolve({ status: 200, body: { products: { a: entry("AVAILABLE") } } }))));
    const read = requestShopProducts("Seller Name", "q-store-general-my-shop", 5);
    await vi.waitFor(() => expect(getShopProductsRead(KEY)).toEqual({ status: "loading", updated: 5 }));
    resetShopProducts();
    release();
    await read;
    expect(getShopProductsRead(KEY)).toBeUndefined();
  });
});
