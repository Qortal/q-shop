/**
 * The home page: the marketplace's front door (https://github.com/SJQortal/Q-Apps-Plus/blob/main/docs/apps/Q-Shop%2B.md →
 * Missing features 1–2, UX problems 5). A search over every shop, sorts and
 * filters, and a grid of shop cards that paints from one search, with each
 * shop's logo read only when its card nears the screen. The search text,
 * sort and filters live in the URL (`?q=&sort=&pay=&mine=1`, and `empty=1`
 * when "Hide shops without products" is unticked), so Back from a shop comes
 * back to the same list.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { Box, Button, CircularProgress, IconButton, LinearProgress, Tooltip, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutlineOutlined";
import SearchOffIcon from "@mui/icons-material/SearchOff";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import { useDispatch, useSelector, useStore } from "react-redux";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { RootState } from "../../state/store";
import { resetListProducts, resetProducts, toggleCreateStoreModal } from "../../state/features/globalSlice";
import { clearViewedStoreDataContainer } from "../../state/features/storeSlice";
import { Page, PageHeader } from "../../components/layout/Page";
import { EmptyState } from "../../components/common/EmptyState";
import { usePhoneLayout } from "../../hooks/usePhoneLayout";
import { usePullToRefresh } from "../../hooks/usePullToRefresh";
import { PullIndicator } from "../../components/common/PullIndicator";
import { APP_NAME } from "../../constants/plus";
import { accentWash } from "../../hub-theme";
import { storePath } from "../../qdn/links";
import { StoreCard } from "../Store/StoreCard/StoreCard";
import { LocalBoundary } from "../Store/LocalBoundary";
import { ShopGridList, ShopGridSkeleton } from "../../discovery/ShopGrid";
import { ShopMenu, type ShopMenuTarget } from "../../discovery/ShopMenu";
import { LoadMoreSentinel } from "../../discovery/LoadMoreSentinel";
import { NewProductsStrip } from "../../discovery/NewProductsStrip";
import { ShopSearchField, SortFilterRow, SortFilterSheet, type SortFilterProps } from "../../discovery/HomeControls";
import { HOME_PAGE_SIZE, useHomeShops, type HomeShops } from "../../discovery/useHomeShops";
import { SHOP_INDEX_LIMIT, shopKey, type ShopEntry } from "../../discovery/shopIndex";
import { parsePay, parseShips, parseSort, payLabel, payNeedsDetails, SHOP_SORTS, type PayFilter, type ShopSort } from "../../discovery/sortFilter";
import { useBuyerPlace } from "../../delivery/buyerPlace";
import { setShowSellBanner, useShowSellBanner } from "../../utils/sellBannerSetting";
import { t, tn, tr } from "../../i18n/i18n";
import { num, shownCountry } from "../../i18n/format";

/** Shop cards before the new-products strip: two rows on a wide screen. */
const STRIP_AFTER = 8;

/** Why the filters leave nothing: whose shops were looked at, and the coin and the country asked for. */
function noneText(which: "mine" | "found" | "listed", coin: string, country: string): string {
  if (coin && country) {
    if (which === "mine") return t("None of your shops take {coin} and ship to {country}.", { coin, country });
    if (which === "found") return t("None of the shops found take {coin} and ship to {country}.", { coin, country });
    return t("None of the shops listed take {coin} and ship to {country}.", { coin, country });
  }
  if (coin) {
    if (which === "mine") return t("None of your shops take {coin}.", { coin });
    if (which === "found") return t("None of the shops found take {coin}.", { coin });
    return t("None of the shops listed take {coin}.", { coin });
  }
  if (which === "mine") return t("None of your shops ship to {country}.", { country });
  if (which === "found") return t("None of the shops found ship to {country}.", { country });
  return t("None of the shops listed ship to {country}.", { country });
}

/** What the shops' details are being read for: the coin, where they ship, or both. */
function checkingText(coin: string, country: string): string {
  if (coin && country) return t("Checking which shops take {coin} and ship to {country}…", { coin, country });
  return coin ? t("Checking which shops take {coin}…", { coin }) : t("Checking which shops ship to {country}…", { country });
}

/** The count line beside the sort and filters. */
function statusText(home: HomeShops, q: string): string {
  if (home.phase === "loading") return t("Loading shops…");
  if (home.phase === "error") return "";
  if (home.searching) return t("Searching…");
  if (home.checked && home.checked.done < home.checked.of) {
    return `${tn(home.total, "{n} found", "{n} found ## shops")} · ${t("checked {done} of {total}", { done: num(home.checked.done), total: num(home.checked.of) })}`;
  }
  if (q) return home.searchHasMore ? t("{count}+ shops match", { count: num(home.total) }) : tn(home.total, "{n} shop matches", "{n} shops match");
  return tn(home.total, "{n} shop", "{n} shops");
}

export const StoreList = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const store = useStore<RootState>();
  const phone = usePhoneLayout();
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  const sort = parseSort(params.get("sort"));
  const pay = parsePay(params.get("pay"));
  const ships = parseShips(params.get("ships"));
  // Ticked unless the URL says otherwise.
  const hideEmpty = params.get("empty") !== "1";
  const userName = useSelector((state: RootState) => state.auth.user?.name ?? "");
  const myStores = useSelector((state: RootState) => state.store.myStores);
  const ownShopStatus = useSelector((state: RootState) => state.global.ownShopStatus);
  // "My shops" only means something while signed in.
  const mine = params.get("mine") === "1" && Boolean(userName);
  const mineKeys = useMemo(
    () => (mine ? new Set(myStores.map((shop) => shopKey(shop.owner, shop.id))) : null),
    [mine, myStores]
  );
  // Your own shops stay listed when they have no products yet.
  const ownKeys = useMemo(
    () => (userName ? new Set(myStores.map((shop) => shopKey(shop.owner, shop.id))) : null),
    [userName, myStores]
  );
  const query = useMemo(() => ({ q, sort, pay, ships, mine, hideEmpty }), [q, sort, pay, ships, mine, hideEmpty]);
  const place = useBuyerPlace(userName || undefined);
  const home = useHomeShops(query, mineKeys, ownKeys);
  const { remember, restoreScrollY, phase } = home;
  const [menu, setMenu] = useState<ShopMenuTarget | null>(null);

  // Filters change the URL in place, so Back leaves the page rather than stepping through them.
  const updateParams = useCallback(
    (patch: Record<string, string>) => {
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const [key, value] of Object.entries(patch)) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        { replace: true }
      );
    },
    [setParams]
  );

  const onSearch = useCallback((text: string) => updateParams({ q: text }), [updateParams]);
  const onSort = useCallback((next: ShopSort) => updateParams({ sort: next === "newest" ? "" : next }), [updateParams]);
  const onPay = useCallback((next: PayFilter) => updateParams({ pay: next }), [updateParams]);
  const onShips = useCallback((next: string) => updateParams({ ships: next }), [updateParams]);
  const onMine = useCallback((next: boolean) => updateParams({ mine: next ? "1" : "" }), [updateParams]);
  const onHideEmpty = useCallback((next: boolean) => updateParams({ empty: next ? "" : "1" }), [updateParams]);
  const resetFilters = useCallback(() => updateParams({ sort: "", pay: "", ships: "", mine: "", empty: "" }), [updateParams]);
  const openCreateShop = useCallback(() => dispatch(toggleCreateStoreModal(true)), [dispatch]);

  // Leaving for a shop: clear the last shop's products if it was another one
  // (the original card did this), and remember where the list was.
  const prepareOpen = useCallback(
    (shop: ShopEntry) => {
      remember();
      const state = store.getState();
      const me = state.auth.user?.name;
      if (me === shop.owner && state.global.currentStore?.id !== shop.id) {
        dispatch(resetProducts());
        dispatch(resetListProducts());
      } else if (me !== shop.owner && state.store.currentViewedStore?.id !== shop.id) {
        dispatch(resetProducts());
        dispatch(clearViewedStoreDataContainer());
      }
    },
    [remember, store, dispatch]
  );
  const openShop = useCallback(
    (shop: ShopEntry) => {
      prepareOpen(shop);
      navigate(storePath(shop.owner, shop.id));
    },
    [prepareOpen, navigate]
  );
  const onMenu = useCallback((shop: ShopEntry, anchor: HTMLElement) => setMenu({ shop, anchor }), []);

  // New products show only from shops in the index, under the name that published them.
  const listed = useMemo(() => new Set(home.indexShops.map((shop) => shop.key)), [home.indexShops]);
  const isListedShop = useCallback((owner: string, storeId: string) => listed.has(shopKey(owner, storeId)), [listed]);

  const { pull, refreshing } = usePullToRefresh(home.refresh, phone);

  // Back from a shop: once the list is there again, scroll to where it was.
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (restored.current || phase !== "ready" || restoreScrollY <= 0) return;
    restored.current = true;
    try {
      window.scrollTo(0, restoreScrollY);
    } catch {
      // not every environment can scroll
    }
  }, [phase, restoreScrollY]);

  const canFilterMine = Boolean(userName) && myStores.length > 0;
  const controls: SortFilterProps = {
    sort,
    pay,
    ships,
    place,
    mine,
    canFilterMine,
    hideEmpty,
    onSort,
    onPay,
    onShips,
    onMine,
    onHideEmpty,
    onReset: resetFilters,
    status: statusText(home, q),
  };
  const filtersOn = Boolean(pay || ships || mine);
  const noShop = Boolean(userName) && ownShopStatus === "none";
  const showSellBanner = useShowSellBanner();

  const empty: ComponentProps<typeof EmptyState> =
    mine && myStores.length === 0
      ? {
          icon: <StorefrontOutlinedIcon />,
          title: t("You don't have a shop yet"),
          description: t("Open one to start selling."),
          actionLabel: t("Open your own shop"),
          onAction: openCreateShop,
        }
      : filtersOn
        ? {
            title: t("No shops match these filters"),
            description:
              pay || ships
                ? noneText(mine ? "mine" : q ? "found" : "listed", pay && payLabel(pay), ships && shownCountry(ships))
                : q
                ? t("None of your shops match this search.")
                : t("None of your shops match."),
            actionLabel: t("Reset filters"),
            onAction: resetFilters,
          }
        : hideEmpty && home.emptyHidden > 0
          ? {
              icon: <StorefrontOutlinedIcon />,
              title: q ? t("No shops with products match \"{words}\"", { words: q }) : t("No shops with products yet"),
              description: tn(home.emptyHidden, "{n} shop without products is hidden.", "{n} shops without products are hidden."),
              actionLabel: t("Show them"),
              onAction: () => onHideEmpty(false),
            }
        : q
          ? {
              icon: <SearchOffIcon />,
              title: t("No shops match \"{words}\"", { words: q }),
              description: t("Try another word, or a seller's name."),
              actionLabel: t("Show all shops"),
              onAction: () => onSearch(""),
            }
          : noShop
            ? {
                icon: <StorefrontOutlinedIcon />,
                title: t("No shops yet"),
                description: t("Be the first to sell something."),
                actionLabel: t("Open your own shop"),
                onAction: openCreateShop,
              }
            : {
                icon: <StorefrontOutlinedIcon />,
                title: t("No shops yet"),
                description: t("Shops that Qortal names open show up here."),
              };

  const checkedCoin = payNeedsDetails(pay) ? payLabel(pay) : "";
  const busyText =
    (home.more === "check" || home.busy) && (checkedCoin || ships) ? checkingText(checkedCoin, ships && shownCountry(ships)) : t("Loading more shops…");
  const sortLabel = tr(SHOP_SORTS.find((s) => s.value === sort)?.label ?? SHOP_SORTS[0].label);
  const showList = home.shops.length > 0 || home.more !== null || home.busy;

  // My shops before the signed-in name's shops are known: wait, rather than say there are none.
  const mineLoading = mine && myStores.length === 0 && (ownShopStatus === "idle" || ownShopStatus === "loading");

  let content;
  if (phase === "loading" || mineLoading) {
    content = <ShopGridSkeleton count={phone ? 3 : 8} label={sort === "newest" ? t("Loading shops") : t("Sorting by {sort}", { sort: sortLabel })} />;
  } else if (phase === "error") {
    content = (
      <EmptyState
        icon={<ErrorOutlineIcon />}
        title={home.searchFailed ? t("The search didn't work") : t("Couldn't load shops")}
        description={t("Check that your node is running, then try again.")}
        actionLabel={t("Retry")}
        onAction={home.retry}
      />
    );
  } else if (!showList) {
    content = <EmptyState {...empty} />;
  } else {
    const card = (shop: ShopEntry) => (
      <StoreCard
        key={shop.key}
        shop={shop}
        mine={shop.owner === userName}
        rating={home.ratings ? home.ratings.get(shop.owner, shop.shortStoreId) : undefined}
        favorites={home.favorites ? home.favorites.shop(shop.owner, shop.shortStoreId) : undefined}
        onOpen={prepareOpen}
        onMenu={onMenu}
        productIndexUpdated={home.productsToRead(shop)}
      />
    );
    // The plain list carries the new-products strip after its first rows.
    const strip = !q && !filtersOn && home.shops.length > 0;
    const first = strip ? home.shops.slice(0, STRIP_AFTER) : home.shops;
    const rest = strip ? home.shops.slice(STRIP_AFTER) : [];
    content = (
      <>
        {home.searching && <LinearProgress aria-label={t("Searching")} />}
        {first.length > 0 && (
          <ShopGridList aria-label={q ? t("Shops matching {words}", { words: q }) : t("Shops")} aria-busy={home.searching || undefined}>
            {first.map(card)}
          </ShopGridList>
        )}
        {strip && (
          // Products any seller wrote: if one can't be shown, the strip goes and the list stays.
          <LocalBoundary label="The new products strip" fallback={null}>
            <NewProductsStrip isListedShop={isListedShop} />
          </LocalBoundary>
        )}
        {rest.length > 0 && <ShopGridList aria-label={t("More shops")}>{rest.map(card)}</ShopGridList>}
        {home.more && !home.busy && (
          <LoadMoreSentinel
            key={`${home.more}:${home.shops.length}:${home.total}:${home.checked?.done ?? 0}`}
            onVisible={home.loadMore}
          />
        )}
        {(home.busy || home.more !== null) && (
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 1.5, py: 2 }}>
            {home.busy && <CircularProgress size={20} />}
            {home.busy ? (
              <Typography variant="body2" color="text.secondary">
                {busyText}
              </Typography>
            ) : (
              <Button variant="outlined" onClick={home.loadMore} sx={{ minHeight: 44 }}>
                {home.more === "check" ? t("Check more shops") : t("Show more shops")}
              </Button>
            )}
          </Box>
        )}
        {home.pageError && (
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", flexWrap: "wrap", gap: 1, py: 2 }}>
            <Typography variant="body2" color="text.secondary">
              {t("Couldn't load more shops.")}
            </Typography>
            <Button variant="outlined" onClick={home.retryPage} sx={{ minHeight: 44 }}>
              {t("Retry")}
            </Button>
          </Box>
        )}
        {home.shops.length > HOME_PAGE_SIZE && home.more === null && !home.busy && !home.pageError && (
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: "center", py: 2 }}>
            {home.indexIncomplete ? t("That's the newest shops. Search to find others.") : q ? t("That's every match.") : t("That's every shop.")}
          </Typography>
        )}
      </>
    );
  }

  return (
    <Page>
      {(pull > 0 || refreshing) && <PullIndicator pull={pull} refreshing={refreshing} />}
      <PageHeader title={t("Shops")} subtitle={t("Welcome to {app}: what the Qortal community has for sale.", { app: APP_NAME })} />
      <Box sx={{ display: "flex", flexDirection: "column", gap: { xs: 1.5, sm: 2 } }}>
        {/* Closed with its X for good on this device; Settings brings it back. */}
        {noShop && showSellBanner && (
          <Box
            sx={(theme) => ({
              position: "relative",
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 1.5,
              pl: 2,
              pr: 7,
              py: 1.5,
              borderRadius: 2,
              border: 1,
              borderColor: "divider",
              bgcolor: accentWash(theme, 0.08),
            })}
          >
            <Typography sx={{ flex: "1 1 200px", fontWeight: 600 }}>{t("Have something to sell?")}</Typography>
            <Button
              variant="contained"
              startIcon={<StorefrontOutlinedIcon />}
              onClick={openCreateShop}
              sx={{ minHeight: 44 }}
            >
              {t("Open your own shop")}
            </Button>
            <Tooltip title={t("Don't show this again")}>
              <IconButton
                aria-label={t("Don't show this again")}
                onClick={() => setShowSellBanner(false)}
                sx={{ position: "absolute", top: 6, right: 6, width: 44, height: 44 }}
              >
                <CloseIcon />
              </IconButton>
            </Tooltip>
          </Box>
        )}
        <ShopSearchField q={q} onSearch={onSearch} />
        {phone ? <SortFilterSheet {...controls} /> : <SortFilterRow {...controls} />}
        {home.indexIncomplete && !filtersOn && phase === "ready" && (
          <Typography variant="body2" color="text.secondary">
            {t("Showing the newest {count} shops. Search to find others.", { count: num(SHOP_INDEX_LIMIT) })}
          </Typography>
        )}
        {home.sortFailed && (
          <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
            <Typography variant="body2" color="text.secondary" sx={{ flex: "1 1 220px" }}>
              {t("Couldn't load what {sort} needs, so the list is newest first.", { sort: sortLabel })}
            </Typography>
            <Button variant="outlined" onClick={home.retrySort} sx={{ minHeight: 44 }}>
              {t("Retry")}
            </Button>
          </Box>
        )}
        {home.emptyCheckFailed && !home.sortFailed && phase === "ready" && (
          <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
            <Typography variant="body2" color="text.secondary" sx={{ flex: "1 1 220px" }}>
              {t("Couldn't check which shops have products, so every shop is listed.")}
            </Typography>
            <Button variant="outlined" onClick={home.retrySort} sx={{ minHeight: 44 }}>
              {t("Retry")}
            </Button>
          </Box>
        )}
        {home.filtered.unreadable > 0 && (
          <Typography variant="body2" color="text.secondary">
            {tn(home.filtered.unreadable, "{n} shop couldn't be checked right now.", "{n} shops couldn't be checked right now.")}
          </Typography>
        )}
        {content}
      </Box>
      <ShopMenu target={menu} onClose={() => setMenu(null)} onOpenShop={openShop} />
    </Page>
  );
};
