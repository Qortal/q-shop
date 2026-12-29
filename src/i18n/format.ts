/**
 * Numbers, dates and countries in the app's language. Amounts of money stay
 * as money/pricing.ts writes them ("1,234.50 QORT", never without decimals),
 * in every language: as they are typed, sent and recorded.
 */
import { locale } from "./i18n";
import { countryName, stateName } from "../constants/shipping";

/**
 * For dates, times and sorting: the browser's own way of writing the app's
 * language ("en-GB", "de-AT"), else the language's.
 */
export function dateLocale(): string {
  const language = locale();
  const own = (navigator.languages ?? [navigator.language]).find((tag) => tag?.toLowerCase().split("-")[0] === language);
  return own ?? language;
}

/** Made once per language and use: making one is slow, and long lists have one in every row. */
const made = new Map<string, unknown>();
function once<F>(use: string, make: (language: string) => F): F {
  const language = dateLocale();
  const key = `${language}\n${use}`;
  if (!made.has(key)) made.set(key, make(language));
  return made.get(key) as F;
}

/** A date or time written as `options` say. Throws for one that isn't a date, as Intl does. */
export function formatDate(time: number | Date, options: Intl.DateTimeFormatOptions): string {
  return once(JSON.stringify(options), (language) => new Intl.DateTimeFormat(language, options)).format(time);
}

/** A count with its separators: "1,234", "1.234". */
export function num(n: number): string {
  return locale() === "en" ? n.toLocaleString("en-US") : once("number", () => new Intl.NumberFormat(locale())).format(n);
}

/** For sorting names people read. */
export function compareText(a: string, b: string): number {
  return once("sort", (language) => new Intl.Collator(language, { sensitivity: "base" })).compare(a, b);
}

/**
 * A country's name on screen. What is published and compared (addresses, a
 * shop's shipsTo) keeps constants/shipping.ts's English name.
 */
export function shownCountry(code: string): string {
  if (locale() === "en") return countryName(code);
  try {
    return once("region", () => new Intl.DisplayNames([locale()], { type: "region", fallback: "none" })).of(code) ?? countryName(code);
  } catch {
    return countryName(code);
  }
}

/** A US state's name: the same in every language, as addresses write it. */
export const shownState = stateName;
