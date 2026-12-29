/**
 * The cart page's body: orders still to finish first, then every shop's
 * cart (newest first), each with its own coin, subtotal and checkout, and a
 * summary with Check out all (several shops at once). The original showed
 * one shop's cart in a modal over the shop page, with the coin picker only
 * on the last step; carts now survive a reload and all of them are here.
 */
import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { Alert, Box, Button, Snackbar } from "@mui/material";
import ShoppingCartOutlinedIcon from "@mui/icons-material/ShoppingCartOutlined";
import type { RootState } from "../../state/store";
import {
  removeCartFromCarts,
  removeProductFromCart,
  restoreCartItem,
  setCartQuantity,
  type Order,
} from "../../state/features/cartSlice";
import type { CartLine } from "../../money/order";
import type { CheckoutBuyer } from "../../money/checkout";
import type { PendingOrder } from "../../money/pendingOrders";
import { PageHeader } from "../../components/layout/Page";
import { useShellActions } from "../../components/layout/shellState";
import { EmptyState } from "../../components/common/EmptyState";
import { PHONE_MEDIA, useNarrowLayout } from "../../hooks/usePhoneLayout";
import { CheckoutDialog } from "./CheckoutDialog";
import { CombinedCheckoutDialog } from "./CombinedCheckoutDialog";
import { CartSummary } from "./CartSummary";
import { useCartPricing, type ShopPricing } from "./useCartPricing";
import { PendingOrdersPanel } from "./PendingOrders";
import { ShopCart, type CheckoutGate } from "./ShopCart";
import { useCartData, type ShopCartView } from "./useCartData";
import { usePendingOrders } from "./usePendingOrders";
import { itemCount, type CartShop, type CartViewLine } from "./cartLines";
import { t, tn } from "../../i18n/i18n";

interface OpenCheckout {
  /** The cart being checked out: a shop is its owner plus its shop id. */
  storeId: string;
  storeOwner: string | null;
  shop: CartShop;
  lines: CartLine[];
  leftOut: number;
  /** Every line of the shop's cart is being bought (the cart goes once paid). */
  wholeCart: boolean;
}

interface RemovedLine {
  storeId: string;
  storeOwner: string | null;
  order: Order;
  index: number;
  lastUpdated: number;
  title: string;
}

export function Cart() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state: RootState) => state.auth.user);
  const { signIn, authenticating } = useShellActions();
  const carts = useSelector((state: RootState) => state.cart.carts);
  const { views, retryShop, retryLines } = useCartData(carts);
  const pending = usePendingOrders(user?.name);
  const [checkout, setCheckout] = useState<OpenCheckout | null>(null);
  const [removed, setRemoved] = useState<RemovedLine | null>(null);
  const [recorded, setRecorded] = useState<PendingOrder | null>(null);
  const [combined, setCombined] = useState<ShopPricing[] | null>(null);
  const pricing = useCartPricing(views);
  const wide = !useNarrowLayout();
  // A summary, and checking out together, once the cart holds more than one shop.
  const several = views.length > 1;

  const buyer: CheckoutBuyer | null =
    user?.name && user.address && user.publicKey ? { name: user.name, address: user.address, publicKey: user.publicKey } : null;
  const gate: CheckoutGate = !user
    ? { allowed: false, reason: t("Sign in to check out.") }
    : !buyer
      ? { allowed: false, reason: t("Orders are published under your Qortal name: register one in Hub to check out.") }
      : { allowed: true };

  const items = views.reduce((sum, view) => sum + itemCount(Object.values(view.cart.orders)), 0);
  const subtitle =
    views.length > 0
      ? tn(views.length, "{items} from {n} shop", "{items} from {n} shops", { items: tn(items, "{n} item", "{n} items") })
      : undefined;

  const changeQuantity = (view: ShopCartView, line: CartViewLine, quantity: number) => {
    dispatch(setCartQuantity({ storeId: view.storeId, storeOwner: view.owner, productId: line.productId, quantity }));
  };

  const remove = (view: ShopCartView, line: CartViewLine) => {
    const order = view.cart.orders[line.productId];
    if (!order) return;
    setRemoved({
      storeId: view.storeId,
      storeOwner: view.cart.storeOwner,
      order: { ...order },
      index: Object.keys(view.cart.orders).indexOf(line.productId),
      lastUpdated: view.cart.lastUpdated,
      title: line.product?.title || t("Item"),
    });
    dispatch(removeProductFromCart({ storeId: view.storeId, storeOwner: view.owner, productId: line.productId }));
  };

  /** Its owner deleted the shop: its items go together. */
  const removeShop = (view: ShopCartView) => {
    dispatch(removeCartFromCarts({ storeId: view.storeId, storeOwner: view.owner }));
    if (removed?.storeId === view.storeId && removed.storeOwner === view.cart.storeOwner) setRemoved(null);
  };

  const undoRemove = () => {
    if (!removed) return;
    dispatch(
      restoreCartItem({
        storeId: removed.storeId,
        storeOwner: removed.storeOwner,
        order: removed.order,
        index: removed.index,
        lastUpdated: removed.lastUpdated,
      })
    );
    setRemoved(null);
  };

  const openCheckout = (view: ShopCartView, lines: CartLine[], leftOut: number) => {
    if (!view.shop || !buyer || lines.length === 0) return;
    setRecorded(null);
    setCheckout({
      storeId: view.storeId,
      storeOwner: view.owner,
      shop: view.shop,
      lines,
      leftOut,
      wholeCart: lines.length === Object.keys(view.cart.orders).length,
    });
  };

  /** Paid: the order now lives in pending orders until it's on QDN, so the bought lines leave the cart. */
  const removeBought = (storeId: string, storeOwner: string | null, lines: CartLine[], wholeCart: boolean) => {
    if (wholeCart) {
      dispatch(removeCartFromCarts({ storeId, storeOwner }));
    } else {
      // Lines left out (not for sale right now) stay, still flagged.
      for (const line of lines) {
        dispatch(removeProductFromCart({ storeId, storeOwner, productId: line.productId }));
      }
    }
    setRemoved((prev) => (prev?.storeId === storeId && prev.storeOwner === storeOwner ? null : prev));
  };

  const onPaid = () => {
    if (checkout) removeBought(checkout.storeId, checkout.storeOwner, checkout.lines, checkout.wholeCart);
  };

  const onPaidCombined = (p: ShopPricing) =>
    removeBought(p.view.storeId, p.view.owner, p.lines, p.lines.length === Object.keys(p.view.cart.orders).length);

  const openCombined = (ready: ShopPricing[]) => {
    if (!buyer || ready.length === 0) return;
    setRecorded(null);
    setCombined(ready);
  };

  const summary = (
    <CartSummary
      pricing={pricing}
      gate={gate}
      sticky={wide}
      onCheckoutAll={openCombined}
      onCheckout={(p) => openCheckout(p.view, p.lines, p.leftOut)}
    />
  );

  return (
    <>
      <PageHeader title={t("Cart")} subtitle={subtitle} />

      {!user && (
        <Alert
          severity="info"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={signIn} disabled={authenticating} sx={{ minHeight: 40 }}>
              {authenticating ? t("Signing in…") : t("Sign in")}
            </Button>
          }
        >
          {t("Sign in to check out. Your cart stays on this device.")}
        </Alert>
      )}

      {recorded && (
        <Alert
          severity="success"
          sx={{ mb: 2 }}
          onClose={() => setRecorded(null)}
          action={
            <Button color="inherit" onClick={() => navigate("/my-orders")} sx={{ minHeight: 44 }}>
              {t("View my orders")}
            </Button>
          }
        >
          {recorded.store.title ? t("Order recorded for {shop}.", { shop: recorded.store.title }) : t("Order recorded.")}
        </Alert>
      )}

      <PendingOrdersPanel orders={pending} onRecorded={setRecorded} />

      {views.length === 0 ? (
        <EmptyState
          icon={<ShoppingCartOutlinedIcon />}
          title={t("Your cart is empty")}
          description={t("Add products from any shop: they stay here until you check out.")}
          actionLabel={t("Browse shops")}
          onAction={() => navigate("/")}
        />
      ) : (
        <Box sx={{ display: "grid", gap: 2, alignItems: "start", gridTemplateColumns: wide && several ? "minmax(0, 1fr) 320px" : "minmax(0, 1fr)" }}>
          {/* Narrower screens: the summary first. */}
          {!wide && several && summary}
          <Box sx={{ minWidth: 0 }}>
            {views.map((view) => (
              <ShopCart
                key={view.key}
                view={view}
                gate={gate}
                onCheckout={openCheckout}
                onQuantity={changeQuantity}
                onRemove={remove}
                onRemoveShop={removeShop}
                onRetryShop={retryShop}
                onRetryLines={retryLines}
              />
            ))}
          </Box>
          {wide && several && summary}
        </Box>
      )}

      {checkout && buyer && (
        <CheckoutDialog
          key={`${checkout.storeOwner ?? ""}\n${checkout.storeId}`}
          shop={checkout.shop}
          lines={checkout.lines}
          leftOut={checkout.leftOut}
          buyer={buyer}
          onClose={() => setCheckout(null)}
          onPaid={onPaid}
        />
      )}

      {combined && buyer && <CombinedCheckoutDialog shops={combined} buyer={buyer} onClose={() => setCombined(null)} onPaid={onPaidCombined} />}

      <Snackbar
        open={removed !== null}
        autoHideDuration={6000}
        onClose={(_, reason) => {
          if (reason !== "clickaway") setRemoved(null);
        }}
        message={removed ? t("{name} removed", { name: removed.title }) : ""}
        action={
          <Button color="inherit" onClick={undoRemove} sx={{ minHeight: 44, fontWeight: 700 }}>
            {t("Undo")}
          </Button>
        }
        // Above the phone's bottom bar (https://github.com/SJQortal/Q-Apps-Plus/blob/main/docs/QORTAL.md → pitfall 6).
        sx={{ [`@media ${PHONE_MEDIA}`]: { bottom: "calc(88px + env(safe-area-inset-bottom, 0px))" } }}
      />
    </>
  );
}
