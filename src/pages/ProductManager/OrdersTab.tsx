/**
 * The seller's received orders for their current shop (the seller page's
 * Orders tab): the orders to handle first, filters by status with counts, a
 * search by buyer over the loaded orders, and the order in a dialog where
 * the seller updates its status.
 */
import { useCallback, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { Box, CircularProgress, IconButton, InputAdornment, TextField, Tooltip, Typography } from "@mui/material";
import RefreshOutlinedIcon from "@mui/icons-material/RefreshOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import { EmptyState } from "../../components/common/EmptyState";
import { usePullToRefresh } from "../../hooks/usePullToRefresh";
import { t } from "../../i18n/i18n";
import type { RootState } from "../../state/store";
import type { Order } from "../../state/features/orderSlice";
import { useShopOrders } from "../../orders/hooks";
import { OrderListSkeleton, OrderListView } from "../../orders/components/OrderListView";
import type { StatusFilter } from "../../orders/status";
import { sellerStatusCounts, splitSellerItems } from "../../orders/listView";
import { ShowOrder } from "./ShowOrder/ShowOrder";
import { useShopReviews } from "../Store/useShopData";
import { sameName } from "../../orders/reads";

export function OrdersTab() {
  const list = useShopOrders();
  // Buyers' reviews of the shop (the Reviews tab's search): their stars show on their orders.
  const { reviews } = useShopReviews(list.shop?.storeId ?? "", list.seller || null);
  const reviewOf = useCallback((name: string) => reviews.find((r) => sameName(r.name, name)), [reviews]);
  const ownShopStatus = useSelector((state: RootState) => state.global.ownShopStatus);
  // Opens on "To handle" while there are orders to handle, else on All, until
  // the seller picks a filter (Simon, 2026-10-22, Follow-up 10).
  const [chosen, setFilter] = useState<StatusFilter | null>(null);
  const automatic = useMemo<StatusFilter>(() => {
    const { main } = splitSellerItems(list.items, list.seller);
    const { counts, loading } = sellerStatusCounts(main, list.seller);
    return !loading && counts.Received > 0 ? "Received" : "all";
  }, [list.items, list.seller]);
  const filter = chosen ?? automatic;
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const opened: Order | null = list.items.find((i) => i.row.id === openId)?.order ?? null;
  const { pull, refreshing } = usePullToRefresh(list.refresh, !!list.shop);
  const busy = refreshing || list.meta.refreshing;

  if (!list.shop) {
    if (ownShopStatus === "idle" || ownShopStatus === "loading") return <OrderListSkeleton rows={3} />;
    return (
      <EmptyState
        icon={<ReceiptLongOutlinedIcon />}
        title={t("No shop selected")}
        description={t("Orders show here once your shop has loaded.")}
      />
    );
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {(pull > 0 || busy) && (
        <Box
          role="status"
          aria-label={t("Refreshing")}
          sx={{ display: "flex", justifyContent: "center", height: Math.max(pull, busy ? 40 : 0), alignItems: "center" }}
        >
          <CircularProgress size={22} variant={busy ? "indeterminate" : "determinate"} value={Math.min(100, (pull / 72) * 100)} />
        </Box>
      )}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Typography component="h2" sx={{ flex: 1, fontSize: 18, fontWeight: 700 }}>
          {t("Orders")}
        </Typography>
        <Tooltip title={t("Refresh")}>
          <span>
            <IconButton
              aria-label={t("Refresh orders")}
              onClick={() => void list.refresh()}
              disabled={busy}
              sx={{ width: 44, height: 44 }}
            >
              <RefreshOutlinedIcon />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
      {list.items.length > 0 && (
        <TextField
          type="search"
          label={t("Search by buyer")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          fullWidth
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchOutlinedIcon aria-hidden />
                </InputAdornment>
              ),
            },
            htmlInput: { enterKeyHint: "search", autoComplete: "off" },
          }}
        />
      )}
      <OrderListView
        role="seller"
        list={list}
        filter={filter}
        onFilterChange={setFilter}
        search={search}
        onClearSearch={() => setSearch("")}
        onOpen={(order) => {
          setOpenId(order.id);
          setDialogOpen(true);
        }}
        errorText={t("Couldn't load your shop's orders")}
        reviewOf={reviewOf}
        empty={
          <EmptyState
            icon={<ReceiptLongOutlinedIcon />}
            title={t("No orders yet")}
            description={t("When someone buys from your shop, the order shows here and you get a Q-Mail.")}
          />
        }
      />
      <ShowOrder open={dialogOpen && !!opened} onClose={() => setDialogOpen(false)} order={opened} role="seller" />
    </Box>
  );
}

export default OrdersTab;
