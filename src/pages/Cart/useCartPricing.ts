/**
 * Every shop's cart priced at once, as each shop's own cart prices it: in
 * the buyer's preferred coin when the shop takes it, otherwise QORT
 * (money/useShopCoin.ts), with the node's rate for a foreign coin
 * (money/rates.ts, cached and shared). For the cart's summary and for
 * checking out several shops together; the amounts come from the checkout
 * service itself (cartLines.ts priceLines).
 */
import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../state/store";
import type { CartLine } from "../../money/order";
import { coinLabel, shopCoins } from "../../money/coins";
import { cachedCoinRate, coinRate, needsRate, noRateSentence, rateKey } from "../../money/coinRate";
import { checkoutBlock, checkoutLinesOf, isLeftOut, priceLines, type CartShop, type PricedLines } from "./cartLines";
import type { ShopCartView } from "./useCartData";
import { t, tc } from "../../i18n/i18n";

export interface ShopPricing {
  view: ShopCartView;
  /** The shop, once loaded. */
  shop: CartShop | null;
  title: string;
  coin: string;
  rate: number | null;
  lines: CartLine[];
  leftOut: number;
  priced: PricedLines;
  /** Why it can't be checked out now (cartLines.ts checkoutBlock), or a price problem; undefined when it can. */
  blocked?: string;
}

/** The coin a shop's prices show in and are paid in: the preferred coin when the shop takes it, else QORT. */
export function coinForShop(shop: CartShop | null, preferred: string): string {
  return (shopCoins(shop) as string[]).includes(preferred) ? preferred : "QORT";
}

type RateEntry = { rate: number | null; failed: boolean };

export function useCartPricing(views: ShopCartView[]): ShopPricing[] {
  const preferred = useSelector((state: RootState) => state.store.preferredCoin);
  const coins = useMemo(() => views.map((view) => coinForShop(view.shop, preferred)), [views, preferred]);
  // One read per coin (and asset price setting), whichever shops share it.
  const needed = useMemo(() => {
    const byKey = new Map<string, { coin: string; shop: CartShop | null }>();
    views.forEach((view, i) => {
      if (needsRate(coins[i], view.shop)) byKey.set(rateKey(coins[i], view.shop), { coin: coins[i], shop: view.shop });
    });
    return byKey;
  }, [views, coins]);
  const neededKey = [...needed.keys()].sort().join("|");
  const [rates, setRates] = useState<Record<string, RateEntry>>({});

  useEffect(() => {
    let alive = true;
    for (const [key, { coin, shop }] of needed) {
      coinRate(coin, shop).then(
        ({ rate }) => alive && setRates((prev) => ({ ...prev, [key]: { rate, failed: false } })),
        () => alive && setRates((prev) => ({ ...prev, [key]: { rate: null, failed: true } }))
      );
    }
    return () => {
      alive = false;
    };
  }, [neededKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(
    () =>
      views.map((view, i) => {
        const coin = coins[i];
        const foreign = needsRate(coin, view.shop);
        const entry = rates[rateKey(coin, view.shop)];
        // The shared cache while it's fresh (5 minutes), else this page's last read; Confirm reads again.
        const rate = foreign ? (cachedCoinRate(coin, view.shop)?.rate ?? entry?.rate ?? null) : null;
        const failed = foreign && rate === null && !!entry?.failed;
        const lines = checkoutLinesOf(view.lines);
        const priced = priceLines(lines, coin, rate, foreign && rate === null && !failed, failed);
        const label = coinLabel(coin, view.shop);
        const blocked =
          checkoutBlock(view) ??
          (priced.ok
            ? undefined
            : priced.reason === "rate"
              ? t("Getting the {coin} rate…", { coin: label })
              : priced.reason === "no-rate"
                ? noRateSentence(coin, label)
                : t("Some items have no price in {coin}.", { coin: label }));
        return {
          view,
          shop: view.shop,
          title: view.shop?.title || view.knownTitle || view.owner || tc("noun", "Shop"),
          coin,
          rate,
          lines,
          leftOut: view.lines.filter(isLeftOut).length,
          priced,
          blocked,
        };
      }),
    [views, coins, rates]
  );
}
