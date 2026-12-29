import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setTexts } from "./i18n";
import { shownPlaceNotShipped, shownShippingSummary, shownShippingSummaryWithStates, shownShipsTo, shownStatesSummary } from "./shipping";
import {
  ALL_COUNTRY_CODES,
  ALL_STATE_CODES,
  EU_COUNTRIES,
  INHABITED,
  LOWER_48,
  SHIPPING_REGIONS,
  placeNotShipped,
  shippingSummary,
  shippingSummaryWithStates,
  statesSummary,
} from "../constants/shipping";

const region = (id: string) => SHIPPING_REGIONS.find((r) => r.id === id)?.codes ?? [];
/** Every `step`th of a list, from `from`. */
const every = (list: readonly string[], step: number, from = 0) => list.filter((_, i) => i % step === from);

const COUNTRIES: (readonly string[])[] = [
  [],
  ["US"],
  ["IS", "NO"],
  ["IS", "NO", "SE", "US"],
  ALL_COUNTRY_CODES,
  INHABITED,
  ...[1, 2, 3, 4, 5, 9].map((n) => INHABITED.slice(n)),
  EU_COUNTRIES,
  [...EU_COUNTRIES, "US"],
  [...EU_COUNTRIES, "GB"],
  ...SHIPPING_REGIONS.map((r) => r.codes),
  ...SHIPPING_REGIONS.flatMap((r) => [1, 2, 3, 4, 5, 6].map((n) => r.codes.slice(n))),
  ...SHIPPING_REGIONS.flatMap((r) => [1, 2, 4, 5].map((n) => r.codes.slice(0, n))),
  ...[2, 3, 4, 7, 11, 30].flatMap((step) => [every(ALL_COUNTRY_CODES, step), every(ALL_COUNTRY_CODES, step, 1)]),
  [...region("europe").slice(5), ...region("asia").slice(0, 6), "US", "CA"],
];
const without = (...codes: string[]) => ALL_STATE_CODES.filter((c) => !codes.includes(c));
const STATES: (readonly string[] | null)[] = [
  null,
  ALL_STATE_CODES,
  LOWER_48,
  without("PR"),
  without("AS", "FM", "GU", "MH", "MP", "PW", "PR", "VI"),
  without("AS", "FM", "GU", "MH", "MP", "PW", "PR"),
  without("TX"),
  without("TX", "AS", "FM", "GU", "MH", "MP", "PW", "PR", "VI"),
  without("TX", "AK", "AS", "FM", "GU", "MH", "MP", "PW", "PR"),
  without("TX", "AK", "HI", "PR"),
  ...[1, 2, 3, 4, 5, 12, 40].map((n) => ALL_STATE_CODES.slice(0, n)),
  ...[1, 4, 5, 10, 30].map((n) => ALL_STATE_CODES.slice(-n)),
];

describe("the shown shipping summaries", () => {
  // Plain English also when the texts are marked (test/markedTexts.ts).
  beforeEach(() => setTexts("en"));
  afterEach(() => setTexts("en"));

  it("say the same as the published ones in English", () => {
    for (const codes of COUNTRIES) {
      expect(shownShippingSummary(codes)).toBe(shippingSummary(codes));
      for (const states of STATES) expect(shownShippingSummaryWithStates(codes, states)).toBe(shippingSummaryWithStates(codes, states));
    }
    for (const states of STATES) expect(shownStatesSummary(states)).toBe(statesSummary(states));
  });

  it("name the same place that isn't shipped to", () => {
    const shops = [null, {}, { shippingCountries: ["DE"] }, { shippingCountries: ["US", "DE"], shippingStates: ["CA", "OR"] }];
    const places: [string, string | null][] = [["Germany", null], ["Russian Federation", ""], ["United States", "Alaska"], ["United States", "California"], ["United States", ""], ["Atlantis", null]];
    for (const shop of shops) for (const [country, state] of places) expect(shownPlaceNotShipped(shop, country, state)).toBe(placeNotShipped(shop, country, state));
    expect(shownPlaceNotShipped(shops[3], "United States", "Alaska")).toBe("Alaska, United States");
  });

  it("are in the app's language for a shop with a list, and as typed without one", () => {
    const listedShop = { shipsTo: "Europe (except Russia) and Canada", shippingCountries: [...region("europe").filter((c) => c !== "RU"), "CA"] };
    expect(shownShipsTo(listedShop)).toBe(listedShop.shipsTo);
    setTexts("de", { Europe: "Europa", "{region} (except {countries})": "{region} (außer {countries})" });
    expect(shownShipsTo(listedShop)).toBe("Europa (außer Russland) und Kanada");
    expect(shownShipsTo({ shipsTo: "Worldwide, ask me" })).toBe("Worldwide, ask me");
    expect(shownShipsTo({})).toBe("");
    // What is published stays English.
    expect(shippingSummary(listedShop.shippingCountries)).toBe(listedShop.shipsTo);
  });
});
