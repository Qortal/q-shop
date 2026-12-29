/**
 * Under checkout's address: when the shop offers delivery options, that the
 * buyer picks one next (Standard, Express, Local pickup…), each priced for
 * the address. Its delivery prices are read now (cached), which checkout's
 * Continue reads anyway.
 */
import { Typography } from "@mui/material";
import { useShopDelivery } from "../../delivery/useShopDelivery";
import { deliveryOptionsOf, shownOptionName } from "../../delivery/model";
import { listed, t } from "../../i18n/i18n";

export function UpcomingOptions({ owner, storeId }: { owner: string; storeId: string }) {
  const load = useShopDelivery(owner, storeId);
  const doc = load.status === "ready" ? load.delivery.doc : null;
  const names = doc?.options?.length ? deliveryOptionsOf(doc).map((o) => shownOptionName(o.name)) : [];
  if (names.length < 2) return null;

  return (
    <Typography variant="body2" color="text.secondary">
      {t("Next, you choose how it comes: {options}, each priced for this address.", { options: listed(names, "disjunction") })}
    </Typography>
  );
}
