/**
 * Where a shop ships, in words for the screen: constants/shipping.ts's
 * summaries in the app's language. In English they are the same, word for
 * word (a test compares them). What is published (`shipsTo`) and compared
 * keeps those of constants/shipping.ts, in English.
 */
import { listed, locale, t, tn, tr } from "./i18n";
import { shownCountry, shownState } from "./format";
import {
  ALL_STATE_CODES,
  EU_COUNTRIES,
  INHABITED,
  LOWER_48,
  SHIPPING_REGIONS,
  TERRITORIES,
  US,
  countryCode,
  shippingCountriesOf,
  shippingStatesOf,
  shipsToAddress,
  shipsToCountry,
} from "../constants/shipping";

/** The first `max` names, and how many more there are. */
function some(names: string[], max: number): string {
  if (names.length <= max) return listed(names);
  return listed([...names.slice(0, max), tn(names.length - max, "{n} more", "{n} more ## countries")]);
}

/** shippingSummary for the screen. */
export function shownShippingSummary(codes: readonly string[]): string {
  const chosen = new Set(codes);
  if (chosen.size === 0) return "";
  const missingInhabited = INHABITED.filter((c) => !chosen.has(c));
  if (missingInhabited.length === 0) return t("Worldwide");
  if (missingInhabited.length <= 4) return t("Worldwide except {countries}", { countries: listed(missingInhabited.map(shownCountry)) });
  if (chosen.size === EU_COUNTRIES.length && EU_COUNTRIES.every((c) => chosen.has(c))) return t("the European Union");
  const parts: string[] = [];
  for (const region of SHIPPING_REGIONS) {
    const inside = region.codes.filter((c) => chosen.has(c));
    if (inside.length === 0) continue;
    if (inside.length === region.codes.length) {
      parts.push(tr(region.label));
    } else if (region.id === "europe" && EU_COUNTRIES.every((c) => chosen.has(c)) && inside.length === EU_COUNTRIES.length) {
      parts.push(t("the European Union"));
    } else if (inside.length * 2 >= region.codes.length) {
      const out = region.codes.filter((c) => !chosen.has(c)).map(shownCountry);
      parts.push(t("{region} (except {countries})", { region: tr(region.label), countries: some(out, 3) }));
    } else if (inside.length <= 4) {
      parts.push(...inside.map(shownCountry));
    } else {
      parts.push(tn(inside.length, "{n} country in {region}", "{n} countries in {region}", { region: tr(region.label) }));
    }
  }
  return listed(parts);
}

/** statesSummary for the screen. */
export function shownStatesSummary(codes: readonly string[] | null): string {
  if (!codes) return t("every state");
  const chosen = new Set(codes);
  if (ALL_STATE_CODES.every((c) => chosen.has(c))) return t("every state");
  if (LOWER_48.length === chosen.size && LOWER_48.every((c) => chosen.has(c))) return t("the lower 48 and DC");
  const territories = [...TERRITORIES].filter((c) => chosen.has(c)).length;
  const mainMissing = ALL_STATE_CODES.filter((c) => !TERRITORIES.has(c) && !chosen.has(c));
  if (mainMissing.length === 0) {
    return territories === 0 ? t("every state, no territories") : tn(territories, "every state and {n} territory", "every state and {n} territories");
  }
  if (mainMissing.length <= 3 && chosen.size > 3) {
    const states = listed(mainMissing.map(shownState));
    if (territories === TERRITORIES.size) return t("every state and territory except {states}", { states });
    if (territories === 0) return t("every state except {states}, no territories", { states });
    return tn(territories, "every state except {states} and {n} territory", "every state except {states} and {n} territories", { states });
  }
  if (chosen.size <= 4) return listed(codes.map(shownState));
  return territories > 0 ? tn(chosen.size, "{n} state or territory", "{n} states and territories") : tn(chosen.size, "{n} state", "{n} states");
}

/** shippingSummaryWithStates for the screen. */
export function shownShippingSummaryWithStates(codes: readonly string[], states: readonly string[] | null): string {
  const summary = shownShippingSummary(codes);
  if (!summary || !states || !codes.includes(US)) return summary;
  if (codes.length === 1) return t("the United States: {states}", { states: shownStatesSummary(states) });
  return t("{places}; in the United States, {states}", { places: summary, states: shownStatesSummary(states) });
}

/** placeNotShipped for the screen. */
export function shownPlaceNotShipped(
  shop: { shippingCountries?: unknown; shippingStates?: unknown } | null | undefined,
  country: string,
  state: string | null | undefined
): string | null {
  if (shipsToAddress(shop, country, state)) return null;
  const code = countryCode(country);
  const name = code ? shownCountry(code) : country;
  return shipsToCountry(shop, country) && state ? `${state}, ${name}` : name;
}

/**
 * A shop's "Ships to" for the screen: its list of countries in the app's
 * language, or the text as the seller typed it. In English it's always the
 * stored text, which says the list already. "" when the shop has none.
 */
export function shownShipsTo(shop: { shipsTo?: unknown; shippingCountries?: unknown; shippingStates?: unknown } | null | undefined): string {
  const typed = typeof shop?.shipsTo === "string" ? shop.shipsTo : "";
  if (!typed.trim() || locale() === "en") return typed;
  const codes = shippingCountriesOf(shop);
  return codes ? shownShippingSummaryWithStates(codes, shippingStatesOf(shop)) : typed;
}
