/**
 * Shop tab → Prices (full screen on phones): the currency, the seller's own
 * exchange rates for QORT and ARRR, and every product's price in the
 * currency, with the QORT and ARRR prices they give (money/fiatPricing.ts).
 * "Fill from QORT prices" turns the products' current QORT prices into the
 * currency at the typed rate, for a first setup. Publish first lists what
 * changes, old → new, biggest first, and warns when a price moves by more
 * than half (a rate typed as 1.8 for 0.18). Publishing sends the
 * products whose prices change and the product list
 * (seller/useShopPricing.ts); products left empty keep their QORT and ARRR
 * prices. The rates are the seller's numbers: nothing is fetched from
 * outside Qortal.
 */
import { useMemo, useState } from "react";
import { ProductImage } from "../components/common/ProductImage";
import { useSelector } from "react-redux";
import { Alert, Box, Button, InputAdornment, Skeleton, TextField, Typography, MenuItem } from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import type { RootState } from "../state/store";
import { ResponsiveDialog } from "../components/common/mobile";
import { shopCoins } from "../money/coins";
import {
  FIAT_CURRENCIES,
  RATE_DECIMALS,
  fiatToText,
  isListedCurrency,
  isValidTicker,
  normalizeTicker,
  priceDecimals,
  coinPriceFromFiat,
  fiatPriceOf,
  fiatPricingOf,
  parseFiat,
  priceChanges,
  qortPriceOf,
  rateToText,
  sanitizeFiatInput,
  staleFiatPriceOf,
  type FiatRates,
  type PriceChange,
} from "../money/fiatPricing";
import { formatPrice } from "../money/pricing";
import { FormError } from "./FormError";
import { PublishProductsDialog } from "./PublishProductsDialog";
import type { SellerRow } from "./productList";
import { usePricingCatalogues } from "./usePricingCatalogues";
import { PRICES_DRAFTS_TEXT, useShopPricing } from "./useShopPricing";
import { draftsOfShop } from "./shopDrafts";
import { selectMenuProps } from "../components/common/menuStyle";
import { PriceReviewDialog, sameCoinPrices } from "./PriceReviewDialog";
import { t, tn, tr } from "../i18n/i18n";

/** Products listed at a time. */
export const PRICING_PAGE = 50;

function titleOf(details: Record<string, any> | undefined): string {
  return typeof details?.title === "string" ? details.title.trim() : "";
}

function arrrPriceOf(product: Record<string, any> | undefined): number | undefined {
  const list: { currency?: unknown; value?: unknown }[] = Array.isArray(product?.price) ? product.price : [];
  const value = list.find((p) => p?.currency === "ARRR")?.value;
  return typeof value === "number" && value > 0 ? value : undefined;
}

export function PricingDialog({ onClose }: { onClose: () => void }) {
  const currentStore = useSelector((state: RootState) => state.global.currentStore);
  const dataContainer = useSelector((state: RootState) => state.global.dataContainer);
  const rows = useSelector((state: RootState) => state.global.listProducts.products) as SellerRow[];
  const publicKey = useSelector((state: RootState) => state.auth.user?.publicKey);
  const allDrafts = useSelector((state: RootState) => state.global.productsToSave);
  const owner = currentStore?.owner || "";
  const p = useShopPricing();
  const current = useMemo(() => fiatPricingOf(dataContainer), [dataContainer]);
  const takesArrr = shopCoins(currentStore).includes("ARRR");

  // One of the offered currencies, or "custom": a ticker the seller types (XAU, USDT, SATS…).
  const [choice, setChoice] = useState(current ? (isListedCurrency(current.currency) ? current.currency : "custom") : "USD");
  const [ticker, setTicker] = useState(current && !isListedCurrency(current.currency) ? current.currency : "");
  const currency = choice === "custom" ? ticker : choice;
  const tickerOk = choice !== "custom" || isValidTicker(ticker);
  // 2 for the offered currencies, 8 for a ticker of the seller's own.
  const decimals = priceDecimals(currency);
  const [qortRate, setQortRate] = useState(rateToText(current?.rates.QORT));
  const [arrrRate, setArrrRate] = useState(rateToText(current?.rates.ARRR));
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [find, setFind] = useState("");
  const [shown, setShown] = useState(PRICING_PAGE);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  // The changes Publish would make, waiting for the seller's OK.
  const [review, setReview] = useState<{ pricing: { currency: string; rates: FiatRates }; changes: PriceChange[] } | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Every product's catalogue: their prices in the currency are kept there.
  const { details, statusOf, loading, blocking, missingProducts, retryBlocking } = usePricingCatalogues(rows, owner);
  const initialText = (row: SellerRow) => {
    const fiat = fiatPriceOf(details(row), currency);
    return fiat ? fiatToText(fiat.value, currency) : "";
  };
  const textOf = (row: SellerRow) => typed[row.productId] ?? initialText(row);

  const q = parseFiat(qortRate, RATE_DECIMALS);
  const a = arrrRate.trim() ? parseFiat(arrrRate, RATE_DECIMALS) : undefined;
  const rates: FiatRates | null = Number.isNaN(q) || (a !== undefined && Number.isNaN(a)) ? null : { QORT: q, ...(a !== undefined && { ARRR: a }) };
  // A shop without pricing yet: only what was typed counts as a change.
  const ratesChanged = current
    ? current.currency !== currency ||
      rateToText(current.rates.QORT) !== qortRate.trim() ||
      rateToText(current.rates.ARRR) !== arrrRate.trim()
    : !!qortRate.trim() || !!arrrRate.trim();
  const productsChanged = rows.some((row) => textOf(row) !== initialText(row));
  const changed = ratesChanged || productsChanged;
  const priced = rows.filter((row) => !Number.isNaN(parseFiat(textOf(row), decimals))).length;

  const needle = find.trim().toLowerCase();
  const matching = needle ? rows.filter((row) => titleOf(details(row)).toLowerCase().includes(needle)) : rows;
  const visible = matching.slice(0, shown);

  const fillFromQort = () => {
    if (!rates) return;
    setTyped((prev) => {
      const next = { ...prev };
      for (const row of rows) {
        if (textOf(row).trim()) continue;
        const qort = qortPriceOf(details(row)) ?? row.priceQort;
        if (typeof qort !== "number" || !(qort > 0)) continue;
        const factor = 10 ** decimals;
        const value = Math.round(qort * rates.QORT * factor) / factor;
        if (value > 0) next[row.productId] = fiatToText(value, currency);
      }
      return next;
    });
  };

  const publish = async () => {
    setFormError(null);
    if (!tickerOk) return setFormError(t("Type the currency's ticker: 2 to 10 letters or digits (not QORT or ARRR)."));
    if (!rates) {
      return setFormError(
        takesArrr
          ? t("Type how much one QORT is worth in {currency} (and one ARRR, if you like).", { currency })
          : t("Type how much one QORT is worth in {currency}.", { currency })
      );
    }
    if (currentStore?.id && Object.keys(draftsOfShop(allDrafts, currentStore.id)).length > 0) return setFormError(tr(PRICES_DRAFTS_TEXT));
    const wanted: { productId: string; product: Record<string, unknown> | undefined; value: number | null }[] = [];
    for (const row of rows) {
      const text = textOf(row).trim();
      const value = parseFiat(text, decimals);
      if (text && Number.isNaN(value)) {
        return setFormError(t("Check the price of {product}: a number above 0, with at most {decimals} decimals.", { product: titleOf(details(row)) || t("a product"), decimals }));
      }
      wanted.push({ productId: row.productId, product: details(row), value: Number.isNaN(value) ? null : value });
    }
    // Only the products whose prices change: their catalogues alone are read again and sent.
    const pricing = { currency, rates };
    const changes = priceChanges(wanted, pricing, takesArrr);
    if (changes.some((c) => !sameCoinPrices(c))) setReview({ pricing, changes });
    else await send(pricing, changes);
  };

  const send = async (pricing: { currency: string; rates: FiatRates }, changes: PriceChange[]) => {
    setReview(null);
    await p.prepare({ pricing, prices: Object.fromEntries(changes.map((c) => [c.productId, c.value])) });
  };

  const requestClose = () => (changed ? setConfirmDiscard(true) : onClose());
  const busy = p.preparing || !!p.job;

  return (
    <>
      <ResponsiveDialog
        open
        onClose={requestClose}
        title={current ? t("Prices in {currency}", { currency: current.currency }) : t("Prices in a currency")}
        maxWidth="md"
        dismissible={false}
        busy={busy}
        actions={
          <>
            {current && (
              <Button color="error" onClick={() => setConfirmStop(true)} disabled={busy} sx={{ mr: "auto" }}>
                {t("Stop using {currency}", { currency: current.currency })}
              </Button>
            )}
            <Button color="inherit" onClick={requestClose} disabled={busy}>
              {t("Cancel")}
            </Button>
            {/* Every product must be read: a new rate reprices those it can't show too. */}
            <Button variant="contained" onClick={() => void publish()} disabled={busy || loading || blocking.length > 0 || !changed}>
              {t("Publish prices")}
            </Button>
          </>
        }
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
          <Typography variant="body2" color="text.secondary">
            {takesArrr
              ? t("Price your products in a currency at exchange rates you choose: each product's QORT and ARRR price is worked out from them, and follows when you change a rate. Buyers pay those prices. The rates are yours: nothing is fetched from outside Qortal.")
              : t("Price your products in a currency at exchange rates you choose: each product's QORT price is worked out from them, and follows when you change a rate. Buyers pay those prices. The rates are yours: nothing is fetched from outside Qortal.")}
          </Typography>

          <Box component="section" aria-labelledby="pricing-rates-heading" sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <Typography id="pricing-rates-heading" component="h3" sx={{ fontWeight: 700 }}>
              {t("Currency and rates")}
            </Typography>
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: takesArrr ? "160px 1fr 1fr" : "160px 1fr" } }}>
              <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
                <TextField
                  select
                  label={t("Currency")}
                  value={choice}
                  onChange={(e) => setChoice(e.target.value)}
                  disabled={busy}
                  slotProps={{ select: { MenuProps: selectMenuProps } }}
                  sx={{ "& .MuiInputBase-root": { minHeight: 44 } }}
                >
                  {FIAT_CURRENCIES.map((c) => (
                    <MenuItem key={c} value={c}>
                      {c}
                    </MenuItem>
                  ))}
                  <MenuItem value="custom">{t("Other: type a ticker")}</MenuItem>
                </TextField>
                {choice === "custom" && (
                  <TextField
                    label={t("Ticker")}
                    value={ticker}
                    onChange={(e) => setTicker(normalizeTicker(e.target.value))}
                    disabled={busy}
                    required
                    error={!!ticker && !isValidTicker(ticker)}
                    helperText={!!ticker && !isValidTicker(ticker) ? t("2 to 10 letters or digits, not QORT or ARRR") : t("e.g. XAU, USDT, SATS")}
                    slotProps={{ htmlInput: { autoCapitalize: "characters", autoComplete: "off", spellCheck: false, maxLength: 10 } }}
                  />
                )}
              </Box>
              <TextField
                label={t("1 QORT is worth")}
                value={qortRate}
                onChange={(e) => setQortRate(sanitizeFiatInput(e.target.value, RATE_DECIMALS))}
                disabled={busy}
                required
                error={!!qortRate.trim() && Number.isNaN(q)}
                slotProps={{
                  htmlInput: { inputMode: "decimal", autoComplete: "off" },
                  input: { endAdornment: <InputAdornment position="end">{currency || "…"}</InputAdornment> },
                }}
              />
              {takesArrr && (
                <TextField
                  label={t("1 ARRR is worth")}
                  value={arrrRate}
                  onChange={(e) => setArrrRate(sanitizeFiatInput(e.target.value, RATE_DECIMALS))}
                  disabled={busy}
                  helperText={t("Optional. Empty: buyers paying in ARRR pay the QORT price at your node's rate.")}
                  error={!!arrrRate.trim() && Number.isNaN(a ?? NaN)}
                  slotProps={{
                    htmlInput: { inputMode: "decimal", autoComplete: "off" },
                    input: { endAdornment: <InputAdornment position="end">{currency || "…"}</InputAdornment> },
                  }}
                />
              )}
            </Box>
          </Box>

          <Box component="section" aria-labelledby="pricing-products-heading" sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            <Typography id="pricing-products-heading" component="h3" sx={{ fontWeight: 700 }}>
              {t("Products")}
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
              <Typography variant="body2" color="text.secondary" role="status" sx={{ flex: "1 1 auto" }}>
                {t("{count} of {total} priced in {currency}", { count: priced, total: rows.length, currency })}
              </Typography>
              <Button variant="outlined" onClick={fillFromQort} disabled={!rates || busy || loading} sx={{ minHeight: 44 }}>
                {t("Fill from QORT prices")}
              </Button>
            </Box>
            <Typography variant="body2" color="text.secondary">
              {t('Empty: the product keeps the prices it has. "Fill from QORT prices" puts each empty one\'s QORT price in {currency} at your rate, to start from.', { currency })}
            </Typography>
            {rows.length > 8 && (
              <TextField
                type="search"
                size="small"
                value={find}
                onChange={(e) => {
                  setFind(e.target.value);
                  setShown(PRICING_PAGE);
                }}
                placeholder={t("Find a product")}
                slotProps={{
                  htmlInput: { "aria-label": t("Find a product") },
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" />
                      </InputAdornment>
                    ),
                  },
                }}
                sx={{ "& .MuiInputBase-root": { minHeight: 44 } }}
              />
            )}
            {missingProducts > 0 && (
              <Alert severity="info">
                {tn(
                  missingProducts,
                  "{n} product is missing from its catalogue (a publish that didn't finish), so its price can't be set here. Open it in the Products tab to save it again.",
                  "{n} products are missing from their catalogues (a publish that didn't finish), so their prices can't be set here. Open them in the Products tab to save them again."
                )}
              </Alert>
            )}
            {blocking.length > 0 && (
              <Alert
                severity="warning"
                action={
                  <Button
                    color="inherit"
                    onClick={retryBlocking}
                    sx={{ minHeight: 44 }}
                  >
                    {t("Retry")}
                  </Button>
                }
              >
                {t("Some products couldn't be read from your node yet, so their prices can't be shown, and nothing can be published until they are.")}
              </Alert>
            )}
            <Box component="ul" aria-label={t("Product prices")} sx={{ listStyle: "none", m: 0, p: 0, display: "flex", flexDirection: "column", gap: 0.75 }}>
              {visible.map((row) => {
                const d = details(row);
                const name = titleOf(d);
                const load = statusOf(row.catalogueId);
                const text = textOf(row);
                const value = parseFiat(text, decimals);
                const invalid = !!text.trim() && Number.isNaN(value);
                const stale = !text.trim() ? staleFiatPriceOf(d, currency) : null;
                const nowQort = qortPriceOf(d) ?? row.priceQort;
                const nowArrr = arrrPriceOf(d);
                const images: unknown[] = Array.isArray(d?.images) ? d.images : [];
                const pic = (images[typeof d?.mainImageIndex === "number" ? d.mainImageIndex : 0] ?? images[0]) as string | undefined;
                const label = name || t("Product");
                let result = "";
                if (!Number.isNaN(value) && rates) {
                  result = `= ${coinPriceFromFiat(value, rates.QORT)} QORT`;
                  if (takesArrr) result += rates.ARRR ? ` · ${coinPriceFromFiat(value, rates.ARRR)} ARRR` : ` · ${t("ARRR at the node's rate")}`;
                }
                return (
                  <Box
                    component="li"
                    key={row.productId}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1.5,
                      p: 1,
                      border: 1,
                      borderColor: "divider",
                      borderRadius: 1,
                      bgcolor: "background.paper",
                      flexWrap: { xs: "wrap", sm: "nowrap" },
                    }}
                  >
                    <Box sx={{ width: 44, height: 44, borderRadius: 1, overflow: "hidden", bgcolor: "action.hover", flexShrink: 0 }}>
                      {pic && <ProductImage src={pic} alt="" />}
                    </Box>
                    <Box sx={{ flex: "1 1 160px", minWidth: 0 }}>
                      {name ? (
                        <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{name}</Typography>
                      ) : load === "ready" || load === "failed" ? (
                        <Typography color="text.secondary">{t("Untitled product")}</Typography>
                      ) : (
                        <Skeleton width="60%" />
                      )}
                      <Typography variant="body2" color="text.secondary">
                        {t("Now {price}", { price: `${formatPrice(nowQort)} QORT${nowArrr ? ` · ${formatPrice(nowArrr)} ARRR` : ""}` })}
                        {row.status === "RETIRED" ? ` · ${t("Retired")}` : ""}
                      </Typography>
                      {stale !== null && (
                        <Typography variant="body2" color="text.secondary">
                          {t("Was {price} until its QORT price was changed elsewhere.", { price: `${fiatToText(stale, currency)} ${currency}` })}
                        </Typography>
                      )}
                    </Box>
                    <TextField
                      size="small"
                      value={text}
                      onChange={(e) => setTyped((prev) => ({ ...prev, [row.productId]: sanitizeFiatInput(e.target.value, decimals) }))}
                      disabled={busy || !d}
                      error={invalid}
                      helperText={invalid ? t("A number above 0") : result || " "}
                      slotProps={{
                        htmlInput: { inputMode: "decimal", autoComplete: "off", "aria-label": currency ? t("Price of {product} in {currency}", { product: label, currency }) : t("Price of {product} in the currency", { product: label }) },
                        input: { endAdornment: <InputAdornment position="end">{currency || "…"}</InputAdornment> },
                      }}
                      sx={{ flex: { xs: "1 1 100%", sm: "0 0 220px" }, "& .MuiInputBase-root": { minHeight: 44 } }}
                    />
                  </Box>
                );
              })}
            </Box>
            {matching.length > shown && (
              <Button variant="outlined" onClick={() => setShown((n) => n + PRICING_PAGE)} sx={{ minHeight: 44 }}>
                {tn(matching.length - shown, "Show more ({n} more)", "Show more ({n} more)")}
              </Button>
            )}
            {needle && matching.length === 0 && (
              <Typography color="text.secondary">{loading ? t("Loading your products' titles…") : t("No products match.")}</Typography>
            )}
          </Box>
          {p.notice && <Alert severity="info">{p.notice}</Alert>}
          <FormError message={formError ?? p.error} />
        </Box>
      </ResponsiveDialog>

      {review && (
        <PriceReviewDialog
          review={review}
          titleOf={(productId) => {
            const row = rows.find((r) => r.productId === productId);
            return (row && titleOf(details(row))) || t("Product");
          }}
          onBack={() => setReview(null)}
          onPublish={() => void send(review.pricing, review.changes)}
        />
      )}

      <ResponsiveDialog
        open={confirmStop}
        onClose={() => setConfirmStop(false)}
        title={current ? t("Stop using {currency}?", { currency: current.currency }) : t("Stop using the currency?")}
        maxWidth="xs"
        actions={
          <>
            <Button color="inherit" onClick={() => setConfirmStop(false)}>
              {t("Keep it")}
            </Button>
            <Button
              variant="contained"
              color="error"
              onClick={() => {
                setConfirmStop(false);
                void p.prepare({ pricing: null, prices: {} });
              }}
            >
              {t("Stop")}
            </Button>
          </>
        }
      >
        <Typography>
          {takesArrr
            ? t("Your products keep the QORT and ARRR prices they have now, and changing a rate no longer changes them. You can set prices in a currency again at any time.")
            : t("Your products keep the QORT prices they have now, and changing a rate no longer changes them. You can set prices in a currency again at any time.")}
        </Typography>
      </ResponsiveDialog>

      <ResponsiveDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        title={t("Discard your changes?")}
        maxWidth="xs"
        actions={
          <>
            <Button color="inherit" onClick={() => setConfirmDiscard(false)}>
              {t("Keep editing")}
            </Button>
            <Button
              variant="contained"
              color="error"
              onClick={() => {
                setConfirmDiscard(false);
                onClose();
              }}
            >
              {t("Discard")}
            </Button>
          </>
        }
      >
        <Typography>{t("The rates and prices you typed here will be lost.")}</Typography>
      </ResponsiveDialog>

      {p.job && (
        <PublishProductsDialog
          open
          resources={p.job.resources}
          labels={p.job.labels}
          publicKey={publicKey}
          what="prices"
          settledNote={t("Your products keep their old prices until these are published.")}
          onDone={() => {
            p.done();
            onClose();
          }}
          onClose={(sent) => p.closed(sent)}
        />
      )}
    </>
  );
}
