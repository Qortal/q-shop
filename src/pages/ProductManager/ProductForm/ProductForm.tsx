/**
 * The product form's fields: images (up to 3, the first is the main one),
 * title, description, the QORT price and an optional own price for every
 * other coin the shop takes, type, category and (when editing) status. It is
 * controlled: NewProduct.tsx holds the values and turns them into a draft.
 */
import { percentOff } from "../../../sale/compareAt";
import { StockFields } from "../../../stock/StockFields";
import { useStockLeft } from "../../../stock/notes";
import { shortStoreIdOf } from "../../../qdn/identifiers";
import { Suspense, useId, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import {
  Box,
  Button,
  IconButton,
  InputAdornment,
  Skeleton,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import StarOutlineOutlinedIcon from "@mui/icons-material/StarOutlineOutlined";
import ImageUploader from "../../../components/common/ImageUploader";

// Quill and the media dialogs: loaded with the form, never for buyers.
const DescriptionEditor = lazyWithRetry(() => import("../../../richtext/DescriptionEditor"));
const MediaFields = lazyWithRetry(() => import("../../../richtext/MediaFields"));
import { CoinIcon } from "../../../components/money/CoinIcon";
import { CategoryField } from "../../../seller/CategoryField";
import { CategoryIcon } from "../../../components/CategoryIcon";
import { suggestCategory } from "../../../utils/categoryMatch";
import {
  coinPriceFromFiat,
  formatFiat,
  priceDecimals,
  rateToText,
  sanitizeFiatInput,
  staleFiatPriceOf,
  type FiatPricing,
} from "../../../money/fiatPricing";
import { COINS, assetIdOf, coinLabel, isCoinTicker, type ShopCoinSettings } from "../../../money/coins";
import {
  MAX_PRODUCT_IMAGES,
  MAX_TITLE_LENGTH,
  PRODUCT_STATUSES,
  PRODUCT_TYPES,
  STATUS_LABEL,
  TYPE_LABEL,
  sanitizeAmountInput,
  typedFiat,
  defaultAuctionValues,
  type ProductFormValues,
} from "../../../seller/productDraft";
import { AuctionFields } from "../../../seller/AuctionFields";
import { auctionTermsOf } from "../../../auctions/rules";
import { VariantsEditor, type RemovedItem } from "../../../variants/VariantsEditor";
import { everyItemAtProductPrice, formItems, itemExtraCoins, variantPriceUnit } from "../../../variants/drafts";
import { joinDescription, splitDescription } from "../../../richtext/embeds";
import { t, tc, tn, tr } from "../../../i18n/i18n";
import { lazyWithRetry } from "../../../utils/lazyWithRetry";
import { usePointerReorder } from "../../../hooks/usePointerReorder";

interface ProductFormProps {
  values: ProductFormValues;
  /** A state setter: several images picked at once each add to the latest values. */
  onChange: Dispatch<SetStateAction<ProductFormValues>>;
  /** The coins the shop takes, QORT first (money/coins.ts shopCoins). */
  coins: string[];
  shop: ShopCoinSettings | null | undefined;
  /** The product's saved category when it isn't one of the list (constants/categories.ts): kept until another is picked. */
  oldCategory?: string | null;
  /** The shop prices in a currency at the seller's rates (money/fiatPricing.ts): a price in it comes first. */
  pricing?: FiatPricing | null;
  /** The product as saved, to say when its price in the currency was changed elsewhere. */
  saved?: Record<string, unknown> | null;
  /** Assets that can't be split (`ASSET:<id>`): their prices are whole units. */
  wholeOnly?: string[];
  /** Editing a published product: the status can change. */
  editing: boolean;
  onImageError: (message: string) => void;
  /**
   * The product's pictures past the third are still being read from QDN, or
   * couldn't be (qdn/productPictures.ts): its pictures can't change until
   * they are in.
   */
  picturesLoad?: { status: "loading" | "failed"; count: number; onRetry: () => void } | null;
  /** The name the shop publishes under: videos and PDFs added in the description are published by it. */
  publisher?: string | null;
  shopTitle?: string;
  /** Editing a variant group (variants/drafts.ts): its items' stock is theirs, and it sells at a price. */
  variantGroup?: { removed: RemovedItem[] } | null;
  /** The shop's collections it's in (seller/CollectionsField.tsx), under its category. */
  collectionsField?: ReactNode;
}

/** One part of the form: a panel of its own on wider screens, plain on phones. */
const panelSx = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  minWidth: 0,
  p: { xs: 0, md: 2 },
  // Width and style apart: a responsive `border` shorthand would reset the colour to the text's.
  borderWidth: { xs: 0, md: 1 },
  borderStyle: "solid",
  borderColor: "divider",
  borderRadius: 2,
} as const;

const SectionTitle = ({ children }: { children: string }) => (
  <Typography component="h3" sx={{ fontSize: 13, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "text.secondary" }}>
    {children}
  </Typography>
);

function coinName(coin: string, shop: ShopCoinSettings | null | undefined): string {
  return isCoinTicker(coin) ? COINS[coin].label : coinLabel(coin, shop);
}

/** What the price before a sale does, or what's wrong with it. */
function saleHint(typed: string | undefined, now: number, currency: string): string {
  const was = Number((typed ?? "").trim());
  if (!(typed ?? "").trim()) return t("Putting it on sale? Its old price shows crossed out, with what buyers save.");
  if (!(was > 0)) return t("Type the price it had before.");
  if (!(now > 0)) return t("Set its price first.");
  if (was <= now) return t("Higher than its price ({price}), or buyers see no sale.", { price: `${now} ${currency}` });
  return t("Buyers see {percent}% off.", { percent: percentOff(was, now) });
}

/** What a price in the shop's currency comes to in its coins, at the seller's rates. */
function ratesHint(fiat: number, pricing: FiatPricing, coins: string[]): string {
  const qort = `${coinPriceFromFiat(fiat, pricing.rates.QORT)} QORT`;
  const rate = `${rateToText(pricing.rates.QORT)} ${pricing.currency}`;
  if (coins.includes("ARRR") && !pricing.rates.ARRR) {
    return t("= {price} (ARRR at your node's rate) at your rates (1 QORT = {rate}). They follow when you change a rate in Shop Settings → Prices.", { price: qort, rate });
  }
  const price = coins.includes("ARRR") && pricing.rates.ARRR ? `${qort} · ${coinPriceFromFiat(fiat, pricing.rates.ARRR)} ARRR` : qort;
  return t("= {price} at your rates (1 QORT = {rate}). They follow when you change a rate in Shop Settings → Prices.", { price, rate });
}

export const ProductForm = ({
  values,
  onChange,
  coins,
  shop,
  oldCategory,
  pricing,
  saved,
  wholeOnly = [],
  editing,
  onImageError,
  picturesLoad = null,
  publisher = null,
  shopTitle,
  variantGroup = null,
  collectionsField = null,
}: ProductFormProps) => {
  const picturesLocked = !!picturesLoad;
  const descriptionLabel = useId();
  // The description's videos and files apart from its text (richtext/embeds.ts).
  const media = useMemo(() => splitDescription(values.description), [values.description]);
  // Stock counts (stock/model.ts): a saved product's orders, and in an edited group each item's.
  const savedId = typeof saved?.id === "string" ? saved.id : null;
  const savedShortStoreId = shortStoreIdOf(typeof saved?.storeId === "string" ? saved.storeId : "");
  const groupStock = useStockLeft(
    values.stock?.tracked && values.variants
      ? Object.values(values.variants.rows).flatMap((row) => (row.productId && row.stockSaved ? [{ shortStoreId: savedShortStoreId, productId: row.productId, stock: row.stockSaved }] : []))
      : []
  );
  const set = <K extends keyof ProductFormValues>(key: K, value: ProductFormValues[K]) =>
    onChange((prev) => ({ ...prev, [key]: value }));
  // The category the title suggests (utils/categoryMatch.ts). While the seller hasn't picked one,
  // it follows the title as they type it; once they pick, it stays theirs.
  const [autoFill, setAutoFill] = useState(!values.category);
  const [autoCategory, setAutoCategory] = useState<string | null>(null);
  // What is typed in the category field to search it; null: it shows the category.
  const [categoryText, setCategoryText] = useState<string | null>(null);
  const suggested = suggestCategory(values.title);
  const setTitle = (title: string) => {
    const follow = autoFill && (!values.category || values.category === autoCategory);
    const next = follow ? suggestCategory(title) : null;
    if (next) {
      setAutoCategory(next);
      setCategoryText(null);
    }
    onChange((prev) => ({ ...prev, title, ...(next && { category: next }) }));
  };
  const pickCategory = (category: string) => {
    setAutoFill(false);
    setCategoryText(null);
    set("category", category);
  };
  const categoryHelp =
    oldCategory && values.category === oldCategory
      ? t("“{category}” isn't one of the categories every shop uses. Pick one, so buyers find this product with others like it.", { category: oldCategory })
      : autoFill && values.category && values.category === autoCategory
        ? t("Suggested from the title. Pick another if it doesn't fit.")
        : t("Type what it is (e.g. glasses, ghee, hoodie) or pick one. The same categories in every shop.");
  const setPrice = (coin: string, text: string) =>
    onChange((prev) => ({
      ...prev,
      // An asset that can't be split takes whole units only.
      prices: { ...prev.prices, [coin]: wholeOnly.includes(coin) ? text.replace(/\D/g, "") : sanitizeAmountInput(text) },
    }));
  const title = values.title.trim() || t("Product");
  const fiat = typedFiat(values, pricing);
  // A price in the shop's currency gives the QORT and ARRR prices; only asset prices are typed then.
  const otherCoins = coins.filter((c) => c !== "QORT" && !(fiat !== null && c === "ARRR"));
  const stale = pricing && !(values.fiat ?? "").trim() ? staleFiatPriceOf(saved, pricing.currency) : null;
  // Variants are priced in the shop's currency when it has one (variants/drafts.ts); the product's price shows in theirs, or in QORT.
  const itemUnit = variantPriceUnit(values, pricing);
  const qortText = (values.prices.QORT ?? "").trim();
  const basePrice = fiat !== null ? (values.fiat ?? "") : qortText ? (itemUnit === "QORT" ? qortText : `${qortText} QORT`) : "";
  // Use for every item: offered while it would change an item's price.
  const itemsCount = values.variants ? formItems(values.variants).length : 0;
  const canPriceEveryItem =
    !!values.variants && JSON.stringify(everyItemAtProductPrice(values.variants, values, coins, pricing).rows) !== JSON.stringify(values.variants.rows);

  const removeImage = (index: number) => onChange((prev) => ({ ...prev, images: prev.images.filter((_, i) => i !== index) }));
  const makeMain = (index: number) =>
    onChange((prev) => {
      const next = prev.images.slice();
      const [img] = next.splice(index, 1);
      return { ...prev, images: [img, ...next] };
    });
  // Drag a picture to move it: a mouse in Hub, a press and hold in GO (hooks/usePointerReorder.ts).
  const moveImage = (from: number, to: number) =>
    onChange((prev) => {
      const next = prev.images.slice();
      const [img] = next.splice(from, 1);
      next.splice(to, 0, img);
      return { ...prev, images: next };
    });
  const reorder = usePointerReorder(moveImage, { disabled: picturesLocked });
  // Keys that follow a picture when it moves (a dragged one stays mounted, so a finger's drag goes on):
  // its data's length and middle (PNG and WebP data end alike), then which copy of it, in order.
  const imageKeys = useMemo(() => {
    const seen = new Map<string, number>();
    return values.images.map((img) => {
      const base = `${img.length}:${img.slice(Math.floor(img.length / 2), Math.floor(img.length / 2) + 32)}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      return `${base}#${n}`;
    });
  }, [values.images]);

  return (
    // Wide windows: pictures on the left, what it is and its price on the right, the description under both (Simon, 2026-10-24: "wider … nicely and simply arranged").
    <Box sx={{ display: "grid", gap: { xs: 3, md: 2.5 }, gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 5fr) minmax(0, 7fr)" }, alignItems: "start" }}>
      <Box component="section" aria-label={t("Images")} sx={[panelSx, { gap: 1.5, gridRow: { md: "span 2" } }]}>
        <SectionTitle>{t("Images")}</SectionTitle>
        {values.images.length > 0 && (
          <Box
            component="ul"
            aria-label={t("Pictures ({count} of {max})", { count: values.images.length, max: MAX_PRODUCT_IMAGES })}
            sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(30%, 108px), 1fr))", gap: 1 }}
          >
            {values.images.map((img, index) => (
              <Box
                component="li"
                key={imageKeys[index]}
                {...reorder.itemProps(index)}
                sx={{ display: "flex", flexDirection: "column", gap: 0.5, opacity: reorder.dragging === index ? 0.6 : 1 }}
              >
                <Box
                  component="img"
                  src={img}
                  alt={index === 0 ? t("{title}, image {number} (main)", { title, number: 1 }) : t("{title}, image {number}", { title, number: index + 1 })}
                  draggable={false}
                  sx={{
                    cursor: picturesLocked ? undefined : reorder.dragging === null ? "grab" : "grabbing",
                    userSelect: "none",
                    WebkitTouchCallout: "none",
                    ...(reorder.dragging === index && { outline: 2, outlineColor: "primary.main", outlineOffset: 2 }),
                    width: "100%",
                    aspectRatio: "1 / 1",
                    objectFit: "cover",
                    borderRadius: 1,
                    border: 1,
                    borderColor: index === 0 ? "primary.main" : "divider",
                    bgcolor: "action.hover",
                  }}
                />
                <Box sx={{ display: "flex", justifyContent: "center", gap: 0.5 }}>
                  {index > 0 && (
                    <Tooltip title={t("Make main image")}>
                      <span>
                        <IconButton
                          aria-label={t("Make image {number} the main image", { number: index + 1 })}
                          onClick={() => makeMain(index)}
                          disabled={picturesLocked}
                          sx={{ width: 44, height: 44 }}
                        >
                          <StarOutlineOutlinedIcon />
                        </IconButton>
                      </span>
                    </Tooltip>
                  )}
                  <Tooltip title={t("Remove image")}>
                    <span>
                      <IconButton aria-label={t("Remove image {number}", { number: index + 1 })} onClick={() => removeImage(index)} disabled={picturesLocked} sx={{ width: 44, height: 44 }}>
                        <DeleteOutlineOutlinedIcon />
                      </IconButton>
                    </span>
                  </Tooltip>
                </Box>
              </Box>
            ))}
            {picturesLoad?.status === "loading" &&
              Array.from({ length: picturesLoad.count }, (_, i) => (
                <Box component="li" key={`more-${i}`} aria-hidden>
                  <Skeleton variant="rounded" sx={{ width: "100%", height: "auto", aspectRatio: "1 / 1" }} />
                </Box>
              ))}
          </Box>
        )}
        {picturesLoad?.status === "loading" && (
          <Typography variant="body2" color="text.secondary" role="status">
            {tn(picturesLoad.count, "Loading {n} more picture…", "Loading {n} more pictures…")}
          </Typography>
        )}
        {picturesLoad?.status === "failed" && (
          <Box role="alert" sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
            <Typography variant="body2" sx={{ flex: "1 1 220px" }}>
              {tn(
                picturesLoad.count,
                "{n} more picture of this product couldn't be read from your node (or not as last published yet). Its pictures can change once they are in; anything else you change saves, and the pictures stay as they are.",
                "{n} more pictures of this product couldn't be read from your node (or not as last published yet). Its pictures can change once they are in; anything else you change saves, and the pictures stay as they are."
              )}
            </Typography>
            <Button variant="outlined" color="inherit" onClick={picturesLoad.onRetry} sx={{ minHeight: 44 }}>
              {t("Try again")}
            </Button>
          </Box>
        )}
        {!picturesLocked && values.images.length < MAX_PRODUCT_IMAGES && (
          <ImageUploader
            label={values.images.length === 0 ? t("Add images") : t("Add another image")}
            max={MAX_PRODUCT_IMAGES - values.images.length}
            onPick={(img) => onChange((prev) => ({ ...prev, images: [...prev.images, img].slice(0, MAX_PRODUCT_IMAGES) }))}
            onError={onImageError}
          />
        )}
        {/* Videos and files, under the pictures as buyers see them (richtext/MediaFields.tsx); stored in the description. */}
        <Suspense fallback={<Skeleton variant="rounded" height={44} aria-label={t("Loading")} />}>
          <MediaFields
            embeds={media.embeds}
            onChange={(embeds) => onChange((prev) => ({ ...prev, description: joinDescription(embeds, splitDescription(prev.description).text) }))}
            name={publisher}
            productTitle={values.title.trim()}
            shopTitle={shopTitle}
          />
        </Suspense>
        <Typography variant="body2" color="text.secondary">
          {t("Drag a picture to move it (on a phone, press and hold it first). The first is the cover in lists: star another to make it the cover. Q-Shop, the original app, shows the first 3.")}
        </Typography>
      </Box>

      <Box component="section" aria-label={t("Details")} sx={panelSx}>
        <SectionTitle>{t("Details")}</SectionTitle>
        <TextField
          label={t("Title")}
          value={values.title}
          onChange={(e) => setTitle(e.target.value)}
          required
          fullWidth
          slotProps={{ htmlInput: { maxLength: MAX_TITLE_LENGTH } }}
          helperText={`${values.title.length}/${MAX_TITLE_LENGTH}`}
        />
        <Box>
          <Typography id="product-type-label" variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
            {tc("noun", "Type")}
          </Typography>
          <ToggleButtonGroup
            exclusive
            value={values.type}
            onChange={(_, value) => value && set("type", value)}
            aria-labelledby="product-type-label"
            sx={{ "& .MuiToggleButton-root": { minHeight: 44, px: 2.5, textTransform: "none" } }}
          >
            {PRODUCT_TYPES.map((type) => (
              <ToggleButton key={type} value={type}>
                {tr(TYPE_LABEL[type])}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
            {values.type === "physical" ? t("Buyers give a delivery address at checkout.") : t("No delivery address is asked for.")}
          </Typography>
        </Box>
        <CategoryField
          value={values.category}
          inputValue={categoryText ?? values.category}
          onInputChange={(text) => setCategoryText(text === values.category ? null : text)}
          onPick={pickCategory}
          oldCategory={oldCategory}
          helperText={categoryHelp}
        />
        {oldCategory && values.category === oldCategory && suggested && (
          <Box>
            <Button
              variant="outlined"
              onClick={() => pickCategory(suggested)}
              startIcon={<CategoryIcon category={suggested} size={24} />}
              sx={{ minHeight: 44, textTransform: "none" }}
            >
              {t("Use {category} (suggested from the title)", { category: tr(suggested) })}
            </Button>
          </Box>
        )}
        {collectionsField}
        {editing && values.sale === "auction" && (
          <Box>
            <Typography id="product-listing-label" variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
              {t("In the shop")}
            </Typography>
            {/* An auction is stored out of stock for the original app; it can still be retired (once it has sold, say). */}
            <ToggleButtonGroup
              exclusive
              value={values.status === "RETIRED" ? "RETIRED" : "OUT_OF_STOCK"}
              onChange={(_, value) => value && set("status", value)}
              aria-labelledby="product-listing-label"
              sx={{ flexWrap: "wrap", "& .MuiToggleButton-root": { minHeight: 44, px: 2, textTransform: "none" } }}
            >
              <ToggleButton value="OUT_OF_STOCK">{t("Listed")}</ToggleButton>
              <ToggleButton value="RETIRED">{t("Retired")}</ToggleButton>
            </ToggleButtonGroup>
          </Box>
        )}
        {editing && values.sale !== "auction" && !variantGroup && (
          <Box>
            <Typography id="product-status-label" variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
              {t("Status")}
            </Typography>
            <ToggleButtonGroup
              exclusive
              value={values.status}
              onChange={(_, value) => value && set("status", value)}
              aria-labelledby="product-status-label"
              sx={{ flexWrap: "wrap", "& .MuiToggleButton-root": { minHeight: 44, px: 2, textTransform: "none" } }}
            >
              {PRODUCT_STATUSES.map((status) => (
                <ToggleButton key={status} value={status}>
                  {tr(STATUS_LABEL[status])}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Box>
        )}
        {/* An auction sells one of a kind: nothing to count. */}
        {values.sale !== "auction" && values.stock && (
          <StockFields
            value={values.stock}
            onChange={(stock) => onChange((prev) => ({ ...prev, stock }))}
            productId={savedId}
            shortStoreId={savedShortStoreId}
            variants={!!values.variants}
          />
        )}
      </Box>

      <Box component="section" aria-label={t("Price")} sx={panelSx}>
        <SectionTitle>{t("Price")}</SectionTitle>
        {/* A group sells at a price (auctions are one of a kind). */}
        {!variantGroup && (
          <Box>
            <Typography id="product-sale-label" variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
              {t("How it sells")}
            </Typography>
            <ToggleButtonGroup
              exclusive
              value={values.sale ?? "fixed"}
              onChange={(_, sale: "fixed" | "auction" | null) =>
                sale &&
                onChange((prev) => ({
                  ...prev,
                  sale,
                  // A first auction starts from the QORT price typed so far.
                  ...(sale === "auction" && {
                    auction: prev.auction ?? { ...defaultAuctionValues(Date.now()), startingBid: prev.prices.QORT ?? "" },
                  }),
                  // An auction is stored out of stock (for the original); back at a price, it's for sale again.
                  ...(sale === "fixed" && prev.sale === "auction" && { status: "AVAILABLE" }),
                }))
              }
              aria-labelledby="product-sale-label"
              sx={{ "& .MuiToggleButton-root": { minHeight: 44, px: 2.5, textTransform: "none" } }}
            >
              <ToggleButton value="fixed">{t("Fixed price")}</ToggleButton>
              <ToggleButton value="auction">{t("Auction")}</ToggleButton>
            </ToggleButtonGroup>
          </Box>
        )}
        {values.sale === "auction" && values.auction && (
          <AuctionFields
            value={values.auction}
            onChange={(auction) => onChange((prev) => ({ ...prev, auction }))}
            saved={auctionTermsOf(saved)}
            productId={typeof saved?.id === "string" ? saved.id : null}
            seller={publisher}
          />
        )}
        {values.sale !== "auction" && pricing && (
          <TextField
            label={t("Price in {coin}", { coin: pricing.currency })}
            value={values.fiat ?? ""}
            onChange={(e) => onChange((prev) => ({ ...prev, fiat: sanitizeFiatInput(e.target.value, priceDecimals(pricing.currency)) }))}
            fullWidth
            helperText={
              fiat !== null
                ? ratesHint(fiat, pricing, coins)
                : stale
                  ? t("Its QORT price was changed elsewhere since it was {price}. Type a price in {currency} to follow your rates again.", { price: formatFiat(stale, pricing.currency), currency: pricing.currency })
                  : t("Its QORT and ARRR prices then follow from your rates. Leave it empty to set them yourself.")
            }
            slotProps={{
              htmlInput: { inputMode: "decimal", autoComplete: "off" },
              input: { endAdornment: <InputAdornment position="end">{pricing.currency}</InputAdornment> },
            }}
          />
        )}
        {values.sale !== "auction" && fiat === null && (
        <TextField
          label={t("Price in {coin}", { coin: "QORT" })}
          value={values.prices.QORT ?? ""}
          onChange={(e) => setPrice("QORT", e.target.value)}
          // In variants, each item can have its own price instead.
          required={!values.variants}
          fullWidth
          slotProps={{
            htmlInput: { inputMode: "decimal", autoComplete: "off" },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <CoinIcon coin="QORT" size={20} />
                </InputAdornment>
              ),
              endAdornment: <InputAdornment position="end">QORT</InputAdornment>,
            },
          }}
        />
        )}
        {values.sale !== "auction" && (
          // Shown crossed out to buyers, with what they save (sale/compareAt.ts).
          <TextField
            label={t("Price before the sale (optional)")}
            value={values.compareAt ?? ""}
            onChange={(e) =>
              onChange((prev) => ({
                ...prev,
                compareAt: fiat !== null && pricing ? sanitizeFiatInput(e.target.value, priceDecimals(pricing.currency)) : sanitizeAmountInput(e.target.value),
              }))
            }
            fullWidth
            helperText={saleHint(values.compareAt, fiat !== null ? fiat : Number(values.prices.QORT || NaN), fiat !== null && pricing ? pricing.currency : "QORT")}
            slotProps={{
              htmlInput: { inputMode: "decimal", autoComplete: "off" },
              input: { endAdornment: <InputAdornment position="end">{fiat !== null && pricing ? pricing.currency : "QORT"}</InputAdornment> },
            }}
          />
        )}
        {values.sale !== "auction" && otherCoins.length > 0 && (
          <>
            <Typography variant="body2" color="text.secondary">
              {t("Your shop also takes {coins}. Set your own price in a coin, or leave it empty to convert the QORT price at your node's rate when the buyer pays.", {
                coins: otherCoins.map((c) => coinLabel(c, shop)).join(", "),
              })}
            </Typography>
            {otherCoins.map((coin) => {
              const isAsset = assetIdOf(coin) !== null;
              const label = coinLabel(coin, shop);
              return (
                <TextField
                  key={coin}
                  label={t("Price in {coin}", { coin: coinName(coin, shop) })}
                  value={values.prices[coin] ?? ""}
                  onChange={(e) => setPrice(coin, e.target.value)}
                  fullWidth
                  helperText={
                    isAsset
                      ? [t("Buyers can pay in {coin} only when you set a price here.", { coin: label }), wholeOnly.includes(coin) ? t("{coin} can't be split: whole units only.", { coin: label }) : ""].filter(Boolean).join(" ")
                      : t("Optional. Empty: converted from the QORT price.")
                  }
                  slotProps={{
                    htmlInput: { inputMode: wholeOnly.includes(coin) ? "numeric" : "decimal", autoComplete: "off" },
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <CoinIcon coin={coin} size={20} />
                        </InputAdornment>
                      ),
                      endAdornment: <InputAdornment position="end">{label}</InputAdornment>,
                    },
                  }}
                />
              );
            })}
          </>
        )}
        {/* In variants each item has its own price (Variants, below): this price is only theirs when the seller says so. */}
        {values.sale !== "auction" && values.variants && itemsCount > 0 && (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
            <Typography variant="body2" color="text.secondary" sx={{ flex: "1 1 220px" }}>
              {t("Each item has its own price, under Variants. The price here is for new items and any left empty.")}
            </Typography>
            <Button
              variant="outlined"
              onClick={() => onChange((prev) => (prev.variants ? { ...prev, variants: everyItemAtProductPrice(prev.variants, prev, coins, pricing) } : prev))}
              disabled={!canPriceEveryItem}
              sx={{ minHeight: 44 }}
            >
              {t("Use for every item")}
            </Button>
          </Box>
        )}
      </Box>
      <Box component="section" aria-labelledby={descriptionLabel} sx={[panelSx, { gridColumn: "1 / -1" }]}>
        <Box>
          <Typography id={descriptionLabel} component="h3" sx={{ fontWeight: 700, fontSize: 13, letterSpacing: 0.6, textTransform: "uppercase", color: "text.secondary", mb: 1 }}>
            {t("Description")}
          </Typography>
          <Suspense fallback={<Skeleton variant="rounded" height={208} aria-label={t("Loading the editor")} />}>
            <DescriptionEditor
              value={media.text}
              onChange={(html) => onChange((prev) => ({ ...prev, description: joinDescription(splitDescription(prev.description).embeds, html) }))}
              labelId={descriptionLabel}
              placeholder={t("What it is, what's included, sizes, care…")}
            />
          </Suspense>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
            {t("Format it with the toolbar, or paste formatted text. qortal:// addresses become links by themselves (the link button takes one too). Videos and PDFs go under the pictures.")}
          </Typography>
        </Box>
      </Box>
      {/* A product at a price can come in variants, a saved one too (it becomes the first item); a group is edited with all its items. */}
      {values.sale !== "auction" && (
        <Box component="section" aria-label={t("Variants")} sx={[panelSx, { gridColumn: "1 / -1" }]}>
          <SectionTitle>{t("Variants")}</SectionTitle>
          {saved && !variantGroup && values.variants && (
            <Typography variant="body2" color="text.secondary">
              {t("This product becomes the first item, so its link, reviews and favourites stay with it; the other items are new products.")}
            </Typography>
          )}
          <VariantsEditor
            value={values.variants ?? null}
            onChange={(variants) => onChange((prev) => ({ ...prev, variants }))}
            images={values.images}
            unit={itemUnit}
            basePrice={basePrice}
            onImageError={onImageError}
            onAddImage={(image) =>
              onChange((prev) =>
                picturesLocked || prev.images.includes(image) || prev.images.length >= MAX_PRODUCT_IMAGES ? prev : { ...prev, images: [...prev.images, image] }
              )
            }
            group={variantGroup}
            stock={values.stock?.tracked ? { left: groupStock.left } : null}
            extraCoins={itemExtraCoins(coins, pricing).map((coin) => ({ coin, label: coinLabel(coin, shop), whole: wholeOnly.includes(coin), base: values.prices[coin] ?? "" }))}
          />
        </Box>
      )}
    </Box>
  );
};
