/**
 * "Ships to Europe (except Russia) · 51 countries": the shop's
 * countries (constants/shipping.ts), listed by region in a dialog, for a
 * buyer who wants to check theirs.
 */
import { useState } from "react";
import { Box, Button, Typography } from "@mui/material";
import { ResponsiveDialog } from "../../components/common/mobile";
import { ALL_STATE_CODES, SHIPPING_REGIONS, US, shippingCountriesOf, shippingStatesOf } from "../../constants/shipping";
import { t, tc, tn, tr } from "../../i18n/i18n";
import { compareText, shownCountry, shownState } from "../../i18n/format";
import { shownStatesSummary } from "../../i18n/shipping";

export function ShippingCountriesButton({ shop }: { shop: { shippingCountries?: unknown; shippingStates?: unknown; title?: string } }) {
  const [open, setOpen] = useState(false);
  const list = shippingCountriesOf(shop);
  if (!list) return null;
  const chosen = new Set(list);
  // In the United States, the states it ships to when some only.
  const states = chosen.has(US) ? shippingStatesOf(shop) : null;
  const missingStates = states ? ALL_STATE_CODES.filter((c) => !states.includes(c)) : [];
  return (
    <>
      <Button
        size="small"
        onClick={() => setOpen(true)}
        sx={{ minHeight: 32, py: 0, px: 0.75, ml: -0.25, textTransform: "none", fontWeight: 600, verticalAlign: "baseline" }}
        aria-haspopup="dialog"
      >
        {tn(list.length, "{n} country", "{n} countries")}
      </Button>
      <ResponsiveDialog open={open} onClose={() => setOpen(false)} title={shop.title ? t("Where {shop} ships", { shop: shop.title }) : t("Where the shop ships")} maxWidth="sm">
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {SHIPPING_REGIONS.map((region) => {
            const inside = region.codes.filter((c) => chosen.has(c));
            if (inside.length === 0) return null;
            const names = inside.map(shownCountry).sort(compareText);
            return (
              <Box key={region.id} component="section" aria-label={tr(region.label)}>
                <Typography sx={{ fontWeight: 700 }}>
                  {tr(region.label)}{" "}
                  <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>
                    · {inside.length === region.codes.length ? tc("countries", "all") : t("{n} of {total}", { n: inside.length, total: region.codes.length })}
                  </Box>
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, lineHeight: 1.6 }}>
                  {names.join(", ")}
                </Typography>
              </Box>
            );
          })}
          {states && (
            <Box component="section" aria-label={t("Within the United States")}>
              <Typography sx={{ fontWeight: 700 }}>
                {t("Within the United States")}{" "}
                <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>
                  · {shownStatesSummary(states)}
                </Box>
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, lineHeight: 1.6 }}>
                {missingStates.length <= states.length
                  ? t("Not to {states}.", { states: missingStates.map(shownState).sort(compareText).join(", ") })
                  : t("Only to {states}.", { states: states.map(shownState).sort(compareText).join(", ") })}
              </Typography>
            </Box>
          )}
        </Box>
      </ResponsiveDialog>
    </>
  );
}
