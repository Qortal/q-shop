/**
 * One delivery zone of a shipping profile (delivery/model.ts): where it goes
 * (countries by region, and US states, with seller/ShipsToPicker.tsx), what
 * delivering one item costs, what each extra item adds, and from what amount
 * of items it's free, with a worked example under them. Amounts in the
 * shop's currency (or QORT). With delivery options (Express, Local pickup…),
 * each can be offered here at its own prices. With Q-Assets, each price can
 * also be set in them, or filled from the trade portal (AssetFeeFields.tsx).
 */
import { useState } from "react";
import { Box, Button, FormControlLabel, InputAdornment, Switch, TextField, Typography } from "@mui/material";
import { ResponsiveDialog } from "../components/common/mobile";
import { priceDecimals, sanitizeFiatInput } from "../money/fiatPricing";
import { deliveryMoney, shownOptionName } from "../delivery/model";
import { US } from "../constants/shipping";
import { BASE_OPTION_NAME, type DeliveryOption, type DeliveryRate, type DeliveryZone } from "../delivery/model";
import { sanitizeAmountInput } from "./productDraft";
import { ShipsToPicker } from "./ShipsToPicker";
import { AssetFeeFields, type AssetFeeText } from "./AssetFeeFields";
import type { ShopAsset } from "../money/coins";
import type { AssetFee } from "../delivery/model";
import { t } from "../i18n/i18n";

/** A typed amount, 0 included (free); NaN when it isn't one. */
export function parseDeliveryAmount(text: string, currency: string): number {
  const typed = text.trim();
  const decimals = currency === "QORT" ? 8 : priceDecimals(currency);
  if (!typed || typed === "." || !new RegExp(`^\\d*\\.?\\d{0,${decimals}}$`).test(typed)) return NaN;
  return Number(typed);
}

const asText = (value: number | undefined) => (value === undefined ? "" : String(value));

type RateText = { first: string; extra: string; freeOver: string };
const rateText = (rate: DeliveryRate | undefined): RateText => ({ first: asText(rate?.first), extra: asText(rate?.extra), freeOver: asText(rate?.freeOver) });
const assetText = (fees: Record<string, AssetFee> | undefined): Record<string, AssetFeeText> =>
  Object.fromEntries(Object.entries(fees ?? {}).map(([id, f]) => [id, { first: asText(f.first), extra: asText(f.extra) }]));

/** The typed asset prices, or a problem; only the shop's assets count. `option`: whose prices they are, when the shop has options. */
function assetFeesFrom(text: Record<string, AssetFeeText>, assets: readonly ShopAsset[], option: string | undefined): Record<string, AssetFee> | string {
  const out: Record<string, AssetFee> = {};
  for (const asset of assets) {
    const fee = text[String(asset.id)];
    if (!fee || (!fee.first.trim() && !fee.extra.trim())) continue;
    const first = parseDeliveryAmount(fee.first, "QORT");
    const extra = fee.extra.trim() ? parseDeliveryAmount(fee.extra, "QORT") : 0;
    if (!Number.isFinite(first)) {
      return option
        ? t("Type what {option} costs for one item in {asset}, or leave both {asset} fields empty.", { option: shownOptionName(option), asset: asset.name })
        : t("Type what delivery costs for one item in {asset}, or leave both {asset} fields empty.", { asset: asset.name });
    }
    if (!Number.isFinite(extra)) return t("Check what each extra item adds in {asset}.", { asset: asset.name });
    out[String(asset.id)] = { first, ...(extra > 0 && { extra }) };
  }
  return out;
}

export function DeliveryZoneDialog({
  zone,
  start,
  currency,
  newId,
  onSave,
  onClose,
  options = [],
  baseName,
  assets = [],
  qortPerUnit = null,
}: {
  /** The zone to edit, or null for a new one. */
  zone: DeliveryZone | null;
  /** A new zone's starting places (everywhere the shop ships, say). */
  start?: Pick<DeliveryZone, "countries" | "states">;
  currency: string;
  newId: () => string;
  onSave: (zone: DeliveryZone) => void;
  onClose: () => void;
  /** The shop's other delivery options: each can be offered here at its own prices. */
  options?: DeliveryOption[];
  /** The zones' own prices' name, when the shop has options. */
  baseName?: string;
  /** The Q-Assets the shop takes: each price can also be set in them. */
  assets?: readonly ShopAsset[];
  /** QORT for one unit of `currency` (1 for QORT), to fill asset prices from the trade portal; null when unknown. */
  qortPerUnit?: number | null;
}) {
  const [countries, setCountries] = useState<string[]>(zone?.countries ?? start?.countries ?? []);
  const [states, setStates] = useState<string[] | null>(zone?.states ?? start?.states ?? null);
  const [first, setFirst] = useState(asText(zone?.first));
  const [extra, setExtra] = useState(asText(zone?.extra));
  const [freeOver, setFreeOver] = useState(asText(zone?.freeOver));
  // Each other option this zone offers, its prices as typed (absent: not offered here).
  const [rates, setRates] = useState<Record<string, RateText>>(() =>
    Object.fromEntries(options.filter((o) => zone?.rates?.[o.id]).map((o) => [o.id, rateText(zone?.rates?.[o.id])]))
  );
  const [baseAssets, setBaseAssets] = useState<Record<string, AssetFeeText>>(() => assetText(zone?.assets));
  const [optionAssets, setOptionAssets] = useState<Record<string, Record<string, AssetFeeText>>>(() =>
    Object.fromEntries(options.map((o) => [o.id, assetText(zone?.rates?.[o.id]?.assets)]))
  );
  const [error, setError] = useState<string | null>(null);
  /** An amount in `currency` as QORT, for filling from the trade portal. */
  const asQort = (value: number) => (qortPerUnit && Number.isFinite(value) ? value * qortPerUnit : null);
  const clean = (text: string) => (currency === "QORT" ? sanitizeAmountInput(text) : sanitizeFiatInput(text, priceDecimals(currency)));
  // Any change answers the last message: it is shown again only if Save finds it still wrong.
  const typed = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(clean(e.target.value));
    setError(null);
  };
  const amountField = {
    htmlInput: { inputMode: "decimal" as const },
    input: { endAdornment: <InputAdornment position="end">{currency}</InputAdornment> },
    // Always above the box: a long label beside the currency would run into it.
    inputLabel: { shrink: true },
  };
  const firstValue = parseDeliveryAmount(first, currency);
  const extraValue = extra.trim() ? parseDeliveryAmount(extra, currency) : 0;
  const freeValue = freeOver.trim() ? parseDeliveryAmount(freeOver, currency) : 0;
  const money = (v: number) => deliveryMoney(v, currency);
  const example =
    Number.isFinite(firstValue) && Number.isFinite(extraValue) && Number.isFinite(freeValue)
      ? [
          firstValue > 0 ? t("1 item: {price}", { price: money(firstValue) }) : t("1 item: free"),
          ...(extraValue > 0 ? [t("3 items: {first} + 2 × {extra} = {total}", { first: money(firstValue), extra: money(extraValue), total: money(firstValue + 2 * extraValue) })] : []),
          ...(freeValue > 0 ? [t("Free when the items in the order come to {amount} or more", { amount: money(freeValue) })] : []),
        ]
      : null;

  const save = () => {
    setError(null);
    if (countries.length === 0) return setError(t("Tick where this zone delivers to."));
    if (!Number.isFinite(firstValue)) return setError(t("Type what delivering one item costs, in {currency} (0 for free).", { currency }));
    if (!Number.isFinite(extraValue)) return setError(t("Check what each extra item adds."));
    if (!Number.isFinite(freeValue)) return setError(t("Check the amount from which delivery is free."));
    if (countries.includes(US) && states?.length === 0) return setError(t("Tick the US states this zone delivers to, or untick the United States."));
    const baseFees = assetFeesFrom(baseAssets, assets, baseName);
    if (typeof baseFees === "string") return setError(baseFees);
    const offered: Record<string, DeliveryRate> = {};
    for (const o of options) {
      const text = rates[o.id];
      if (!text) continue;
      const f = parseDeliveryAmount(text.first, currency);
      const x = text.extra.trim() ? parseDeliveryAmount(text.extra, currency) : 0;
      const fo = text.freeOver.trim() ? parseDeliveryAmount(text.freeOver, currency) : 0;
      if (!Number.isFinite(f)) return setError(t("Type what {option} costs for one item, in {currency} (0 for free).", { option: shownOptionName(o.name), currency }));
      if (!Number.isFinite(x) || !Number.isFinite(fo)) return setError(t("Check the {option} prices.", { option: shownOptionName(o.name) }));
      const fees = assetFeesFrom(optionAssets[o.id] ?? {}, assets, o.name);
      if (typeof fees === "string") return setError(fees);
      offered[o.id] = { first: f, ...(x > 0 && { extra: x }), ...(fo > 0 && { freeOver: fo }), ...(Object.keys(fees).length > 0 && { assets: fees }) };
    }
    onSave({
      id: zone?.id ?? newId(),
      countries,
      ...(countries.includes(US) && states && { states }),
      first: firstValue,
      ...(extraValue > 0 && { extra: extraValue }),
      ...(freeValue > 0 && { freeOver: freeValue }),
      ...(Object.keys(baseFees).length > 0 && { assets: baseFees }),
      ...(Object.keys(offered).length > 0 && { rates: offered }),
    });
  };

  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      title={zone ? t("Edit delivery zone") : t("New delivery zone")}
      maxWidth="sm"
      actions={
        <>
          <Button color="inherit" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button variant="contained" onClick={save}>
            {t("Save zone")}
          </Button>
        </>
      }
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <ShipsToPicker
          value={countries}
          onChange={(next) => {
            setCountries(next);
            setError(null);
          }}
          states={states}
          onStatesChange={(next) => {
            setStates(next);
            setError(null);
          }}
          title={t("Delivers to")}
        />
        <Typography sx={{ fontWeight: 600 }}>{options.length > 0 ? t("Price: {option}", { option: shownOptionName(baseName || BASE_OPTION_NAME) }) : t("Price")}</Typography>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(3, minmax(0, 1fr))" } }}>
          <TextField
            label={t("First item")}
            required
            value={first}
            onChange={typed(setFirst)}
            placeholder="0.00"
            helperText={t("Delivering one item. 0: free")}
            slotProps={amountField}
          />
          <TextField
            label={t("Each extra item")}
            value={extra}
            onChange={typed(setExtra)}
            placeholder="0.00"
            helperText={t("Optional: added for every item after the first")}
            slotProps={amountField}
          />
          <TextField
            label={t("Free delivery from")}
            value={freeOver}
            onChange={typed(setFreeOver)}
            placeholder={t("None")}
            helperText={t("Optional: when the items come to this much")}
            slotProps={amountField}
          />
        </Box>
        {example && (
          <Box role="status" aria-label={t("Example")} sx={{ p: 1.5, borderRadius: 1.5, bgcolor: "action.hover" }}>
            {example.map((line) => (
              <Typography key={line} variant="body2" sx={{ overflowWrap: "anywhere" }}>
                {line}
              </Typography>
            ))}
          </Box>
        )}
        <AssetFeeFields
          assets={assets}
          value={baseAssets}
          onChange={(next) => {
            setBaseAssets(next);
            setError(null);
          }}
          qortFirst={asQort(firstValue)}
          qortExtra={asQort(extraValue)}
          label={options.length > 0 ? shownOptionName(baseName || BASE_OPTION_NAME) : undefined}
        />
        {options.map((o) => {
          const text = rates[o.id];
          const set = (key: keyof RateText) => (e: { target: { value: string } }) => {
            setRates((prev) => ({ ...prev, [o.id]: { ...(prev[o.id] ?? rateText(undefined)), [key]: clean(e.target.value) } }));
            setError(null);
          };
          return (
            <Box key={o.id} component="section" aria-label={t("{option} in this zone", { option: shownOptionName(o.name) })} sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
              <FormControlLabel
                control={
                  <Switch
                    checked={!!text}
                    onChange={(_, on) =>
                      setRates((prev) => {
                        const next = { ...prev };
                        if (on) next[o.id] = rateText(undefined);
                        else delete next[o.id];
                        return next;
                      })
                    }
                  />
                }
                label={t("Offer {option} here", { option: shownOptionName(o.name) })}
                sx={{ m: 0, minHeight: 44 }}
              />
              {text && (
                <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(3, minmax(0, 1fr))" } }}>
                  <TextField label={t("First item")} required value={text.first} onChange={set("first")} placeholder="0.00" helperText={t("0: free (a pickup, say)")} slotProps={amountField} />
                  <TextField label={t("Each extra item")} value={text.extra} onChange={set("extra")} placeholder="0.00" helperText={t("Optional")} slotProps={amountField} />
                  <TextField label={t("Free delivery from")} value={text.freeOver} onChange={set("freeOver")} placeholder={t("None")} helperText={t("Optional")} slotProps={amountField} />
                </Box>
              )}
              {text && (
                <AssetFeeFields
                  assets={assets}
                  value={optionAssets[o.id] ?? {}}
                  onChange={(next) => {
                    setOptionAssets((prev) => ({ ...prev, [o.id]: next }));
                    setError(null);
                  }}
                  qortFirst={asQort(parseDeliveryAmount(text.first, currency))}
                  qortExtra={asQort(text.extra.trim() ? parseDeliveryAmount(text.extra, currency) : 0)}
                  label={shownOptionName(o.name)}
                />
              )}
            </Box>
          );
        })}
        {error && (
          <Typography role="alert" color="error">
            {error}
          </Typography>
        )}
      </Box>
    </ResponsiveDialog>
  );
}
