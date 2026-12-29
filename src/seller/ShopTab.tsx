/**
 * The seller's Shop tab: the shop as buyers see its details, the coins and
 * assets it takes with their payout addresses, Edit shop (the same dialog as
 * on the shop page), Prices (prices in a currency at the seller's own
 * rates: seller/PricingDialog.tsx), Discount codes (seller/DiscountsCard.tsx),
 * and Advanced → Recreate shop data and Delete shop.
 */
import { useSearchParams } from "react-router-dom";
import { useState, type ReactNode } from "react";
import { useSelector } from "react-redux";
import { Box, Button, Typography } from "@mui/material";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import CurrencyExchangeOutlinedIcon from "@mui/icons-material/CurrencyExchangeOutlined";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import type { RootState } from "../state/store";
import EditStoreModal from "../components/modals/EditStoreModal";
import { CoinIcon } from "../components/money/CoinIcon";
import { COINS, FOREIGN_TICKERS, assetCoinId } from "../money/coins";
import { SectionTitle } from "./ShopForm";
import { RecreateShopDataDialog } from "./RecreateShopDataDialog";
import { PricingDialog } from "./PricingDialog";
import { fiatPricingOf, rateToText } from "../money/fiatPricing";
import { DeleteShopDialog } from "./DeleteShopDialog";
import { DiscountsCard } from "./DiscountsCard";
import type { PublishAsk } from "./usePendingChanges";
import { t } from "../i18n/i18n";
import { shownShipsTo } from "../i18n/shipping";

/** `zs1abcd…wxyz`: enough to recognise an address without a line of its own. */
export function shortAddress(address: string): string {
  const a = address.trim();
  return a.length > 18 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a;
}

const Card = ({ children, label }: { children: ReactNode; label: string }) => (
  <Box
    component="section"
    aria-label={label}
    sx={{ border: 1, borderColor: "divider", borderRadius: 1, bgcolor: "background.paper", p: 2, display: "flex", flexDirection: "column", gap: 1.5 }}
  >
    {children}
  </Box>
);

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25, minWidth: 0 }}>
    <Typography variant="body2" color="text.secondary">
      {label}
    </Typography>
    <Typography sx={{ overflowWrap: "anywhere" }}>{children}</Typography>
  </Box>
);

export function ShopTab({ publishAsk = null }: { publishAsk?: PublishAsk | null }) {
  const store = useSelector((state: RootState) => state.global.currentStore);
  const dataContainer = useSelector((state: RootState) => state.global.dataContainer);
  const listReady = !!store && !!dataContainer && dataContainer.storeId === store.id;
  const pricing = listReady ? fiatPricingOf(dataContainer) : null;
  const [pricingOpen, setPricingOpen] = useState(false);
  // `?edit=1` (the Overview's checkup) opens Edit shop at once.
  const [params, setParams] = useSearchParams();
  const [editOpen, setEditOpenState] = useState(() => params.get("edit") === "1");
  const setEditOpen = (open: boolean) => {
    setEditOpenState(open);
    if (!open && params.has("edit")) {
      const next = new URLSearchParams(params);
      next.delete("edit");
      setParams(next, { replace: true });
    }
  };
  const [recreateOpen, setRecreateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  if (!store) return null;
  const coins = FOREIGN_TICKERS.filter((c) => store.supportedCoins?.includes(c) && store.foreignCoins?.[c]?.trim());
  const missingAddress = FOREIGN_TICKERS.filter((c) => store.supportedCoins?.includes(c) && !store.foreignCoins?.[c]?.trim());
  const assets = store.acceptedAssets ?? [];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <Box>
        <SectionTitle as="h2">{t("Details")}</SectionTitle>
        <Card label={t("Shop details")}>
          <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start" }}>
            {store.logo ? (
              <Box
                component="img"
                src={store.logo}
                alt={t("{name} logo", { name: store.title })}
                sx={{ width: 72, height: 72, objectFit: "contain", borderRadius: 1, border: 1, borderColor: "divider", flexShrink: 0 }}
              />
            ) : null}
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700, fontSize: 18, overflowWrap: "anywhere" }}>{store.title}</Typography>
              <Typography color="text.secondary" sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>
                {store.description}
              </Typography>
            </Box>
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5 }}>
            <Field label={t("Location")}>{store.location || "—"}</Field>
            <Field label={t("Ships to")}>{shownShipsTo(store) || "—"}</Field>
          </Box>
          <Box>
            <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={() => setEditOpen(true)} sx={{ minHeight: 44 }}>
              {t("Edit shop")}
            </Button>
          </Box>
        </Card>
      </Box>

      <Box>
        <SectionTitle as="h2">{t("Payments")}</SectionTitle>
        <Card label={t("Payments")}>
          <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "flex", flexDirection: "column", gap: 1.25 }}>
            <PayRow coin="QORT" name="QORT" detail={t("Paid to your Qortal address")} />
            {coins.map((c) => (
              <PayRow key={c} coin={c} name={COINS[c].label} detail={t("Paid to {address}", { address: shortAddress(store.foreignCoins[c]) })} />
            ))}
            {assets.map((a) => (
              <PayRow key={a.id} coin={assetCoinId(a.id)} name={a.name || t("Asset #{id}", { id: a.id })} detail={t("Asset #{id}, paid to your Qortal address", { id: a.id })} />
            ))}
          </Box>
          {missingAddress.length > 0 && (
            <Typography variant="body2" color="text.secondary">
              {missingAddress.length === 1
                ? t("{coin} is switched on without a payout address, so buyers can't pay in it. Add the address in Edit shop.", { coin: missingAddress[0] })
                : t("{coins} are switched on without a payout address, so buyers can't pay in them. Add the address in Edit shop.", { coins: missingAddress.join(", ") })}
            </Typography>
          )}
          <Box>
            <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={() => setEditOpen(true)} sx={{ minHeight: 44 }}>
              {t("Edit payments")}
            </Button>
          </Box>
        </Card>
      </Box>

      <Box>
        <SectionTitle as="h2">{t("Prices")}</SectionTitle>
        <Card label={t("Prices")}>
          {pricing ? (
            <>
              <Typography sx={{ fontWeight: 600 }}>{t("Prices in {currency}", { currency: pricing.currency })}</Typography>
              <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "flex", flexDirection: "column", gap: 0.5 }}>
                <Typography component="li">{`1 QORT = ${rateToText(pricing.rates.QORT)} ${pricing.currency}`}</Typography>
                {coins.includes("ARRR") && (
                  <Typography component="li">
                    {pricing.rates.ARRR ? `1 ARRR = ${rateToText(pricing.rates.ARRR)} ${pricing.currency}` : t("ARRR at your node's rate")}
                  </Typography>
                )}
              </Box>
              <Typography variant="body2" color="text.secondary">
                {coins.includes("ARRR")
                  ? t("Change a rate and every product priced in {currency} gets its new QORT and ARRR price.", { currency: pricing.currency })
                  : t("Change a rate and every product priced in {currency} gets its new QORT price.", { currency: pricing.currency })}
              </Typography>
            </>
          ) : (
            <Typography variant="body2" color="text.secondary">
              {coins.includes("ARRR")
                ? t("Set your prices in a currency like USD, with exchange rates you type in: the app works out every product's QORT and ARRR price, and when you change a rate, they all follow.")
                : t("Set your prices in a currency like USD, with exchange rates you type in: the app works out every product's QORT price, and when you change a rate, they all follow.")}
            </Typography>
          )}
          <Box>
            <Button
              variant="outlined"
              startIcon={<CurrencyExchangeOutlinedIcon />}
              onClick={() => setPricingOpen(true)}
              disabled={!listReady}
              sx={{ minHeight: 44 }}
            >
              {pricing ? t("Change rates and prices") : t("Price in a currency")}
            </Button>
          </Box>
        </Card>
      </Box>

      <Box>
        <SectionTitle as="h2">{t("Discount codes")}</SectionTitle>
        <Card label={t("Discount codes")}>
          <DiscountsCard publishAsk={publishAsk} />
        </Card>
      </Box>

      <Box>
        <SectionTitle as="h2">{t("Advanced")}</SectionTitle>
        <Card label={t("Advanced")}>
          <Typography variant="body2" color="text.secondary">
            {t("If your products don't load or show wrongly, you can start your product list again. Every product disappears from your shop; orders and reviews stay.")}
          </Typography>
          <Box>
            <Button variant="outlined" color="error" onClick={() => setRecreateOpen(true)} sx={{ minHeight: 44 }}>
              {t("Recreate shop data")}
            </Button>
          </Box>
          <Typography variant="body2" color="text.secondary" sx={{ borderTop: 1, borderColor: "divider", pt: 1.5 }}>
            {t("Close your shop for good: it and all its products are deleted, here and in Q-Shop. Orders and reviews stay.")}
          </Typography>
          <Box>
            <Button
              variant="outlined"
              color="error"
              startIcon={<DeleteOutlineOutlinedIcon />}
              onClick={() => setDeleteOpen(true)}
              sx={{ minHeight: 44 }}
            >
              {t("Delete shop")}
            </Button>
          </Box>
        </Card>
      </Box>

      {pricingOpen && <PricingDialog onClose={() => setPricingOpen(false)} />}
      {editOpen && <EditStoreModal open={editOpen} storeId={store.id} onClose={() => setEditOpen(false)} />}
      {recreateOpen && <RecreateShopDataDialog open={recreateOpen} onClose={() => setRecreateOpen(false)} />}
      {deleteOpen && <DeleteShopDialog onClose={() => setDeleteOpen(false)} />}
    </Box>
  );
}

function PayRow({ coin, name, detail }: { coin: string; name: string; detail: string }) {
  return (
    <Box component="li" sx={{ display: "flex", alignItems: "center", gap: 1.5, minHeight: 40 }}>
      <CoinIcon coin={coin} size={22} />
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 600 }}>{name}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
          {detail}
        </Typography>
      </Box>
    </Box>
  );
}
