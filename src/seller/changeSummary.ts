/**
 * What changed, in words, for the seller page's View changes (Simon,
 * 2026-10-25: "view changes should summarize all changes"): delivery prices,
 * collections and discount codes, each the working copy against what's
 * published, one line per change ("Iceland: added Ghee 200 ml", "Iceland ›
 * Iceland: first item $12.00 → $10.00", "Added code SPRING10: 10% off").
 */
import { formatPrice } from "../money/pricing";
import { BASE_OPTION_NAME, WEEK_ORDER, dayName, deliveryMoney, shownOptionName, type DeliveryDoc, type DeliveryOption, type DeliveryProfile, type DeliveryRate, type DeliveryZone } from "../delivery/model";
import type { ShopCollection } from "../qdn/collections";
import type { Discount } from "../discounts/model";
import { draftLabel, draftSummary, type DiscountDraft } from "../discounts/drafts";
import { listed, t, tc, tn } from "../i18n/i18n";
import { shownShippingSummaryWithStates } from "../i18n/shipping";

/** A product's name, for the lines that list products. */
export type NameOf = (productId: string) => string;

/** "Mug, Lamp and 3 more" */
function listOf(names: string[], most = 3): string {
  if (names.length <= most) return listed(names);
  return listed([...names.slice(0, most), tn(names.length - most, "{n} more", "{n} more ## products")]);
}

function added<T extends { id: string }>(before: readonly T[], after: readonly T[]): T[] {
  return after.filter((a) => !before.some((b) => b.id === a.id));
}

function removed<T extends { id: string }>(before: readonly T[], after: readonly T[]): T[] {
  return before.filter((b) => !after.some((a) => a.id === b.id));
}

function kept<T extends { id: string }>(before: readonly T[], after: readonly T[]): [T, T][] {
  return after.flatMap((a) => {
    const b = before.find((x) => x.id === a.id);
    return b ? [[b, a] as [T, T]] : [];
  });
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------------ delivery

/** A zone, by where it goes (zones have no names of their own). */
function zoneTitle(zone: DeliveryZone): string {
  const where = shownShippingSummaryWithStates(zone.countries, zone.states ?? null);
  return where.charAt(0).toUpperCase() + where.slice(1);
}

function priceText(rate: DeliveryRate, currency: string): string {
  const parts = [rate.first > 0 ? deliveryMoney(rate.first, currency) : tc("price", "Free")];
  if (rate.extra) parts.push(t("{price} each extra item", { price: deliveryMoney(rate.extra, currency) }));
  if (rate.freeOver) parts.push(t("free from {price}", { price: deliveryMoney(rate.freeOver, currency) }));
  return parts.join(" · ");
}

/** An asset's name for the lines ("BHC Coin"), by id. */
export type AssetNameOf = (assetId: string) => string;
const assetNumber: AssetNameOf = (id) => t("asset #{id}", { id });

function rateChanges(before: DeliveryRate, after: DeliveryRate, currency: string, assetNameOf: AssetNameOf): string[] {
  const out: string[] = [];
  for (const id of new Set([...Object.keys(before.assets ?? {}), ...Object.keys(after.assets ?? {})])) {
    const b = before.assets?.[id];
    const a = after.assets?.[id];
    const text = (fee: { first: number; extra?: number }) => (fee.extra ? t("{price} + {extra} each extra item", { price: formatPrice(fee.first), extra: formatPrice(fee.extra) }) : formatPrice(fee.first));
    if (!b && a) out.push(t("in {asset} {price}", { asset: assetNameOf(id), price: text(a) }));
    else if (b && !a) out.push(t("no {asset} price", { asset: assetNameOf(id) }));
    else if (a && b && (a.first !== b.first || (a.extra ?? 0) !== (b.extra ?? 0))) out.push(t("in {asset} {before} → {after}", { asset: assetNameOf(id), before: text(b), after: text(a) }));
  }
  const money = (v: number | undefined) => (v ? deliveryMoney(v, currency) : tc("price", "none"));
  const first = (v: number) => (v ? deliveryMoney(v, currency) : tc("price", "free"));
  if (before.first !== after.first) out.push(t("first item {before} → {after}", { before: first(before.first), after: first(after.first) }));
  if ((before.extra ?? 0) !== (after.extra ?? 0)) out.push(t("each extra item {before} → {after}", { before: money(before.extra), after: money(after.extra) }));
  if ((before.freeOver ?? 0) !== (after.freeOver ?? 0)) out.push(t("free from {before} → {after}", { before: money(before.freeOver), after: money(after.freeOver) }));
  return out;
}

function zoneChanges(where: string, before: readonly DeliveryZone[], after: readonly DeliveryZone[], currency: string, options: readonly DeliveryOption[], assetNameOf: AssetNameOf): string[] {
  const out: string[] = [];
  for (const z of added(before, after)) out.push(t("{where}: added zone {zone} ({price})", { where, zone: zoneTitle(z), price: priceText(z, currency) }));
  for (const z of removed(before, after)) out.push(t("{where}: removed zone {zone}", { where, zone: zoneTitle(z) }));
  for (const [b, a] of kept(before, after)) {
    const at = `${where} › ${zoneTitle(a)}`;
    if (!same(b.countries, a.countries) || !same(b.states ?? [], a.states ?? [])) out.push(t("{where}: now {zone}", { where: `${where} › ${zoneTitle(b)}`, zone: zoneTitle(a) }));
    const prices = rateChanges(b, a, currency, assetNameOf);
    if (prices.length) out.push(t("{where}: {changes}", { where: at, changes: prices.join(", ") }));
    const ids = new Set([...Object.keys(b.rates ?? {}), ...Object.keys(a.rates ?? {})]);
    for (const id of ids) {
      const given = options.find((o) => o.id === id)?.name;
      const option = given === undefined ? t("an option") : shownOptionName(given);
      const rb = b.rates?.[id];
      const ra = a.rates?.[id];
      if (!rb && ra) out.push(t("{where}: offers {option} ({price})", { where: at, option, price: priceText(ra, currency) }));
      else if (rb && !ra) out.push(t("{where}: no longer offers {option}", { where: at, option }));
      else if (rb && ra) {
        const changes = rateChanges(rb, ra, currency, assetNameOf);
        if (changes.length) out.push(t("{where}: {option} {changes}", { where: at, option, changes: changes.join(", ") }));
      }
    }
  }
  return out;
}

function placeText(o: DeliveryOption): string {
  return o.place ? o.place.address : "";
}

function hoursText(o: DeliveryOption): string {
  if (!o.place) return "";
  const days = WEEK_ORDER.filter((d) => o.place?.days.includes(d)).map(dayName).join(", ");
  return `${days}${o.place.from && o.place.to ? ` ${o.place.from}–${o.place.to}` : ""}`;
}

const noteText = (name: string, note: string | undefined): string => (note ? t('{name}: note "{note}"', { name, note }) : t("{name}: note removed", { name }));

export function deliveryChanges(before: DeliveryDoc | null, after: DeliveryDoc, nameOf: NameOf, assetName?: AssetNameOf): string[] {
  const assetNameOf = assetName ?? assetNumber;
  const out: string[] = [];
  if (!before) out.push(t("Delivery prices for the first time"));
  const was: DeliveryDoc = before ?? { ...after, base: undefined, options: [], general: { zones: [] }, profiles: [] };
  if (before && before.currency !== after.currency) out.push(t("Prices in {now} (were in {before})", { now: after.currency, before: before.currency }));
  const baseName = (d: DeliveryDoc) => d.base?.name ?? BASE_OPTION_NAME;
  if (before && baseName(was) !== baseName(after)) out.push(t("First option renamed: {before} → {after}", { before: shownOptionName(baseName(was)), after: shownOptionName(baseName(after)) }));
  if (before && (was.base?.note ?? "") !== (after.base?.note ?? "")) out.push(noteText(shownOptionName(baseName(after)), after.base?.note));

  const isPickup = (o: DeliveryOption) => !!o.pickup || !!o.place;
  const kinds = [
    {
      pick: (o: DeliveryOption) => !isPickup(o),
      added: (name: string, where: string) => (where ? t("Added option {name} ({where})", { name, where }) : t("Added option {name}", { name })),
      removed: (name: string) => t("Removed option {name}", { name }),
      renamed: (before: string, after: string) => t("Option {before} renamed {after}", { before, after }),
    },
    {
      pick: isPickup,
      added: (name: string, where: string) => (where ? t("Added pickup point {name} ({where})", { name, where }) : t("Added pickup point {name}", { name })),
      removed: (name: string) => t("Removed pickup point {name}", { name }),
      renamed: (before: string, after: string) => t("Pickup point {before} renamed {after}", { before, after }),
    },
  ];
  for (const { pick, ...say } of kinds) {
    const b = (was.options ?? []).filter(pick);
    const a = (after.options ?? []).filter(pick);
    for (const o of added(b, a)) {
      const where = [placeText(o).trim(), hoursText(o)].filter(Boolean).join(", ");
      out.push(say.added(shownOptionName(o.name), where));
    }
    for (const o of removed(b, a)) out.push(say.removed(shownOptionName(o.name)));
    for (const [ob, oa] of kept(b, a)) {
      const name = shownOptionName(oa.name);
      if (ob.name !== oa.name) out.push(say.renamed(shownOptionName(ob.name), name));
      if ((ob.note ?? "") !== (oa.note ?? "")) out.push(noteText(name, oa.note));
      if (placeText(ob) !== placeText(oa) || ob.place?.country !== oa.place?.country) out.push(placeText(oa) ? t("{name}: address {address}", { name, address: placeText(oa) }) : t("{name}: address removed", { name }));
      if (hoursText(ob) !== hoursText(oa)) out.push(t("{name}: open {now} (was {before})", { name, now: hoursText(oa) || "–", before: hoursText(ob) || "–" }));
    }
  }

  const options = after.options ?? [];
  out.push(...zoneChanges(t("General"), was.general.zones, after.general.zones, after.currency, options, assetNameOf));
  for (const p of added(was.profiles, after.profiles)) {
    out.push(p.products.length ? t("Added shipping profile {name} with {products}", { name: p.name, products: listOf(p.products.map(nameOf)) }) : t("Added shipping profile {name}", { name: p.name }));
    out.push(...zoneChanges(p.name, [], p.zones, after.currency, options, assetNameOf));
  }
  for (const p of removed(was.profiles, after.profiles)) out.push(t("Removed shipping profile {name}", { name: p.name }));
  for (const [pb, pa] of kept<DeliveryProfile>(was.profiles, after.profiles)) {
    if (pb.name !== pa.name) out.push(t("Shipping profile {before} renamed {after}", { before: pb.name, after: pa.name }));
    const plus = pa.products.filter((id) => !pb.products.includes(id));
    const minus = pb.products.filter((id) => !pa.products.includes(id));
    if (plus.length) out.push(t("{name}: added {products}", { name: pa.name, products: listOf(plus.map(nameOf)) }));
    if (minus.length) out.push(t("{name}: took out {products}", { name: pa.name, products: listOf(minus.map(nameOf)) }));
    out.push(...zoneChanges(pa.name, pb.zones, pa.zones, after.currency, options, assetNameOf));
  }
  return out;
}

// --------------------------------------------------------------- collections

export function collectionChanges(before: readonly ShopCollection[], after: readonly ShopCollection[], nameOf: NameOf): string[] {
  const out: string[] = [];
  const titleOf = (c: ShopCollection) => c.title || t("Untitled");
  for (const c of added(before, after)) {
    const name = titleOf(c);
    out.push(c.products.length ? t("Added collection {name} with {products}", { name, products: listOf(c.products.map(nameOf)) }) : t("Added collection {name}", { name }));
  }
  for (const c of removed(before, after)) out.push(t("Removed collection {name}", { name: titleOf(c) }));
  for (const [b, a] of kept(before, after)) {
    const name = titleOf(a);
    if (b.title !== a.title) out.push(t("Collection {before} renamed {after}", { before: titleOf(b), after: name }));
    if (b.description !== a.description) out.push(t("{name}: new description", { name }));
    if ((b.image ?? "") !== (a.image ?? "")) out.push(a.image ? t("{name}: new picture", { name }) : t("{name}: picture removed", { name }));
    const plus = a.products.filter((id) => !b.products.includes(id));
    const minus = b.products.filter((id) => !a.products.includes(id));
    if (plus.length) out.push(t("{name}: added {products}", { name, products: listOf(plus.map(nameOf)) }));
    if (minus.length) out.push(t("{name}: took out {products}", { name, products: listOf(minus.map(nameOf)) }));
    const order = (list: readonly string[], keep: readonly string[]) => list.filter((id) => keep.includes(id));
    if (!plus.length && !minus.length && !same(order(b.products, a.products), order(a.products, b.products))) out.push(t("{name}: products in a new order", { name }));
  }
  const ids = (list: readonly ShopCollection[], keep: readonly ShopCollection[]) => list.filter((c) => keep.some((k) => k.id === c.id)).map((c) => c.id);
  if (!same(ids(before, after), ids(after, before))) out.push(t("Collections in a new order"));
  return out;
}

// ------------------------------------------------------------ discount codes

export function discountChanges(before: readonly Discount[], after: readonly DiscountDraft[], currency: string): string[] {
  const out: string[] = [];
  const nameOf = (d: DiscountDraft) => draftLabel(d);
  for (const d of added(before, after)) out.push(t("Added {discount}: {summary}", { discount: nameOf(d), summary: draftSummary(d, currency) }));
  // A deleted code's text is only in the list it was published with: the draft's label says what it can.
  for (const d of removed(before, after)) out.push(t("Deleted {discount}", { discount: draftLabel(d as DiscountDraft) }));
  for (const [b, a] of kept<Discount>(before, after)) {
    const draft = a as DiscountDraft;
    if (!b.paused !== !draft.paused) out.push(draft.paused ? t("{discount}: paused", { discount: nameOf(draft) }) : t("{discount}: running again", { discount: nameOf(draft) }));
    // Everything else about it, as one line: what it gives and who for, now (texts known on one side only don't count).
    const plain = (d: Discount) => {
      const { codeText: _c, nameText: _n, nameTexts: _ns, paused: _p, ...rest } = d as DiscountDraft;
      return rest;
    };
    const before = b as DiscountDraft;
    const retyped = !!draft.codeText && !!before.codeText && draft.codeText !== before.codeText;
    if (retyped || (draft.codeText && !draft.code) || !same({ ...plain(b), code: undefined }, { ...plain(draft), code: undefined })) {
      out.push(t("{discount}: now {summary}", { discount: nameOf(draft), summary: draftSummary(draft, currency) }));
    }
  }
  return out;
}
