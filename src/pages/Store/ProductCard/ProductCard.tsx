/**
 * A product on the shop page: picture, title, price in the shop's chosen coin
 * (money/ computes it, exactly as checkout will), stock, and Add to cart; for
 * an auction, its starting bid in QORT, the time left and Bid (its page).
 * A tile (picture on top) or a row (picture on the left, and on wider
 * screens the start of the description), as the buyer's product view says
 * (utils/productView.ts). Right-click copies the product's link.
 */
import { Box, Button, Chip, Link, Skeleton, Typography } from "@mui/material";
import { visuallyHiddenSx } from "../a11y";
import AddShoppingCartOutlinedIcon from "@mui/icons-material/AddShoppingCartOutlined";
import GavelOutlinedIcon from "@mui/icons-material/GavelOutlined";
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import { Link as RouterLink } from "react-router-dom";
import type { Product } from "../../../state/features/storeSlice";
import type { ShopCoinSettings } from "../../../money/coins";
import { AmountTag, PriceTag } from "../../../components/money/PriceTag";
import { saleOf } from "../../../sale/compareAt";
import type { Bundle } from "../../../variants/model";
import { productLink, productPath, storePath } from "../../../qdn/links";
import { AVAILABLE, OUT_OF_STOCK, RETIRED } from "../../../constants/product-status";
import ContextMenuResource from "../../../components/common/ContextMenu/ContextMenuResource";
import { useLoadedPictures } from "../../../components/common/useLoadedPictures";
import { ProductImage } from "../../../components/common/ProductImage";
import { scheduledPhase, timeLeft, type AuctionPhase } from "../../../auctions/rules";
import type { AuctionRow } from "../../../auctions/catalog";
import { t, tc, tn } from "../../../i18n/i18n";
import { T } from "../../../i18n/T";

/** The picture a list shows: the main image, else the first. */
export function mainImageOf(product: Product | undefined): string | undefined {
  const images = product?.images ?? [];
  const main = typeof product?.mainImageIndex === "number" ? images[product.mainImageIndex] : undefined;
  return main || images[0] || undefined;
}

export type ProductCardLayout = "tile" | "row";

/** An auction's line on a card: "Ends in 2d 4h", by its times. */
export function auctionCardText(times: AuctionRow, now: number): { phase: AuctionPhase; text: string } {
  const phase = scheduledPhase(times, now);
  if (phase === "upcoming") return { phase, text: t("Starts in {time}", { time: timeLeft(times.start - now) }) };
  if (phase === "live") return { phase, text: t("Ends in {time}", { time: timeLeft(times.end - now) }) };
  return { phase, text: t("Auction ended") };
}

const cardSx = (layout: ProductCardLayout) =>
  ({
    height: "100%",
    display: "grid",
    // A row's column is the 104 px picture and its 8 px margin.
    ...(layout === "tile" ? { gridTemplateRows: "auto 1fr" } : { gridTemplateColumns: "112px minmax(0, 1fr)" }),
    border: 1,
    borderColor: "divider",
    borderRadius: 2,
    bgcolor: "background.paper",
    overflow: "hidden",
    transition: "border-color 150ms ease",
    "&:hover": { borderColor: "action.disabled" },
    // The picture comes a little closer under the pointer (Simon, 2026-10-24: "zoom in slightly, subtle").
    "@media (hover: hover) and (prefers-reduced-motion: no-preference)": { "&:hover .qp-card-picture img": { transform: "scale(1.05)" } },
    "@media (prefers-reduced-motion: reduce)": { transition: "none" },
  }) as const;

const pictureSx = (layout: ProductCardLayout) =>
  ({
    position: "relative",
    display: "block",
    aspectRatio: "1 / 1",
    overflow: "hidden",
    bgcolor: "action.hover",
    color: "text.secondary",
    "& img": { transition: "transform 300ms ease" },
    ...(layout === "row" && { width: 104, height: 104, alignSelf: "start", m: 1, mr: 0, borderRadius: 1.5, overflow: "hidden" }),
  }) as const;

const bodySx = {
  display: "flex",
  flexDirection: "column",
  gap: 1,
  p: 1.5,
  minWidth: 0,
} as const;

/** A row's body on wider screens: its details, with the button beside them. */
const rowBodySx = {
  ...bodySx,
  flexDirection: "row",
  alignItems: "center",
  gap: 2,
} as const;

export function ProductCardSkeleton({ note, layout = "tile" }: { note?: string; layout?: ProductCardLayout }) {
  return (
    <Box sx={cardSx(layout)} aria-hidden={note ? undefined : true}>
      <Box sx={pictureSx(layout)}>
        <Skeleton variant="rectangular" sx={{ width: "100%", height: "100%" }} />
      </Box>
      <Box sx={bodySx}>
        <Skeleton width="85%" />
        <Skeleton width="45%" />
        {note ? (
          <Typography variant="body2" color="text.secondary" role="status">
            {note}
          </Typography>
        ) : (
          <Skeleton variant="rounded" height={40} />
        )}
      </Box>
    </Box>
  );
}

export function ProductCard({
  product,
  productId,
  catalogueId,
  owner,
  storeId,
  status,
  shop,
  coin,
  rate,
  isOwnProduct,
  onAddToCart,
  layout = "tile",
  compact = false,
  stacked = false,
  shopName,
  auction = null,
  now = 0,
  bundle = null,
  soldOut = false,
}: {
  product: Product;
  productId: string;
  catalogueId: string;
  owner: string;
  storeId: string;
  /** The catalogue's status, else the index's. */
  status: string | undefined;
  shop: ShopCoinSettings | null | undefined;
  coin: string;
  rate: number | null;
  isOwnProduct: boolean;
  onAddToCart: () => void;
  layout?: ProductCardLayout;
  /** A narrow tile (two side by side on a phone): the button drops its icon so its text fits. */
  compact?: boolean;
  /** A row on a phone (held either way): the button goes under the details, which keep the width. */
  stacked?: boolean;
  /** Lists of several shops' products (the Products page): the shop's name under the title, linked to the shop. */
  shopName?: string;
  /** When it sells by auction: when it runs (the list's `now` says where it stands). */
  auction?: AuctionRow | null;
  now?: number;
  /** A group of variants listed as one (variants/model.ts): its title, how many, and its lowest price. */
  bundle?: Bundle | null;
  /** Counted and none left (stock/model.ts): "Sold out" rather than "Out of stock". */
  soldOut?: boolean;
}) {
  const title = (bundle ? bundle.title : product.title?.trim()) || t("Untitled product");
  const image = mainImageOf(product);
  const path = productPath(owner, storeId, productId, catalogueId);
  const available = status === AVAILABLE;
  const outLabel = soldOut ? t("Sold out") : t("Out of stock");
  const sale = saleOf(product as Parameters<typeof saleOf>[0]);
  const label = isOwnProduct ? t("Your product") : status === OUT_OF_STOCK ? outLabel : status === RETIRED ? t("Retired") : t("Add to cart");
  const pictures = useLoadedPictures();
  // An auction is stored out of stock, for the original app: its card says where the auction stands instead.
  const auctionLine = auction && status !== RETIRED ? auctionCardText(auction, now) : null;
  const spokenTitle = shopName !== undefined ? `${title} (${shopName.trim() || owner})` : title;
  const buttonSx = {
    mt: layout === "row" && !stacked ? 0 : "auto",
    minHeight: 44,
    flexShrink: 0,
    whiteSpace: "nowrap",
    ...(compact && { px: 1 }),
    alignSelf: layout === "row" && !stacked ? "center" : "stretch",
  } as const;

  return (
    <ContextMenuResource link={productLink(owner, storeId, productId, catalogueId)}>
      <Box component="article" sx={cardSx(layout)}>
        {/* Once the picture is in, no backdrop: a transparent background shows the card. */}
        <Link component={RouterLink} to={path} tabIndex={-1} aria-hidden className="qp-card-picture" sx={[pictureSx(layout), pictures.isLoaded(image) && { bgcolor: "transparent" }]}>
          {image ? (
            <ProductImage src={image} alt={title} loading="lazy" onLoad={pictures.onLoad(image)} />
          ) : (
            <Box sx={{ width: "100%", height: "100%", display: "grid", placeItems: "center" }}>
              <ImageOutlinedIcon fontSize="large" />
            </Box>
          )}
        </Link>
        <Box sx={layout === "row" && !stacked ? rowBodySx : bodySx}>
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0, flex: layout === "row" ? 1 : undefined }}>
            <Typography component="h3" sx={{ fontWeight: 600, fontSize: 15, lineHeight: 1.35 }}>
              <Link
                component={RouterLink}
                to={path}
                underline="hover"
                color="inherit"
                sx={{
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                  overflowWrap: "anywhere",
                  // Tiles keep two lines for the title, so a row of tiles lines up.
                  minHeight: layout === "tile" ? "2.7em" : undefined,
                }}
              >
                {title}
              </Link>
            </Typography>
            {shopName !== undefined && (
              <Link
                component={RouterLink}
                to={storePath(owner, storeId)}
                underline="hover"
                color="text.secondary"
                sx={{ fontSize: 14, mt: -0.5, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              >
                <Box component="span" sx={visuallyHiddenSx}>
                  {t("Shop:")}
                </Box>{" "}
                {shopName.trim() || owner}
              </Link>
            )}
            {layout === "row" && typeof product.description === "string" && product.description.trim() && (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{
                  fontSize: 14,
                  display: stacked ? "none" : "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                  overflowWrap: "anywhere",
                }}
              >
                {product.description.trim()}
              </Typography>
            )}
            {auctionLine ? (
              <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
                  {/* Bids are in QORT, whatever coin the shop's prices show in. */}
                  <PriceTag product={product} coin="QORT" rate={null} shop={shop} />
                  <Chip size="small" icon={<GavelOutlinedIcon />} label={t("Auction")} variant="outlined" sx={{ fontWeight: 600 }} />
                </Box>
                <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
                  {auctionLine.phase === "ended" ? auctionLine.text : `${t("Starting bid")} · ${auctionLine.text}`}
                </Typography>
              </Box>
            ) : (
              <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
                {bundle && bundle.minQort < bundle.maxQort ? (
                  <Box sx={{ display: "inline-flex", alignItems: "baseline", gap: 0.5 }}>
                    <T
                      text="<soft>From</soft> {price}"
                      tags={{
                        soft: (words) => (
                          <Typography component="span" variant="body2" color="text.secondary">
                            {words}
                          </Typography>
                        ),
                      }}
                      vars={{ price: <AmountTag value={bundle.minQort} coin="QORT" /> }}
                    />
                  </Box>
                ) : (
                  <PriceTag product={product} coin={coin} rate={rate} shop={shop} />
                )}
                {/* On sale (sale/compareAt.ts): what buyers save. */}
                {!bundle && sale && <Chip size="small" color="error" label={t("{percent}% off", { percent: sale.percent })} sx={{ fontWeight: 700 }} />}
                {bundle && <Chip size="small" label={tn(bundle.count, "{n} option", "{n} options")} variant="outlined" />}
                {bundle?.soldOut && <Chip size="small" label={t("Sold out")} variant="outlined" />}
                {!bundle && status === OUT_OF_STOCK && <Chip size="small" label={outLabel} variant="outlined" />}
                {!bundle && status === RETIRED && <Chip size="small" label={t("Retired")} variant="outlined" />}
              </Box>
            )}
          </Box>
          {auctionLine && !isOwnProduct ? (
            <Button
              component={RouterLink}
              to={path}
              variant={auctionLine.phase === "live" ? "contained" : "outlined"}
              color={auctionLine.phase === "live" ? "primary" : "inherit"}
              startIcon={auctionLine.phase === "live" && !compact ? <GavelOutlinedIcon /> : undefined}
              aria-label={
                auctionLine.phase === "live"
                  ? t("Bid: {product}", { product: spokenTitle })
                  : auctionLine.phase === "upcoming"
                    ? t("View auction: {product}", { product: spokenTitle })
                    : t("See result: {product}", { product: spokenTitle })
              }
              sx={buttonSx}
            >
              {auctionLine.phase === "live" ? tc("verb", "Bid") : auctionLine.phase === "upcoming" ? t("View auction") : t("See result")}
            </Button>
          ) : bundle && !isOwnProduct ? (
            // A bundle's variant is chosen on its page.
            <Button component={RouterLink} to={path} variant="contained" aria-label={t("Choose options: {product}", { product: spokenTitle })} sx={buttonSx}>
              {t("Choose options")}
            </Button>
          ) : (
            <Button
              variant={available && !isOwnProduct ? "contained" : "outlined"}
              startIcon={available && !isOwnProduct && !compact ? <AddShoppingCartOutlinedIcon /> : undefined}
              disabled={!available || isOwnProduct}
              onClick={onAddToCart}
              // Several shops' lists can hold two products of one name: the shop tells them apart.
              aria-label={available && !isOwnProduct ? t("Add to cart: {product}", { product: spokenTitle }) : undefined}
              sx={buttonSx}
            >
              {auctionLine && isOwnProduct ? t("Your auction") : label}
            </Button>
          )}
        </Box>
      </Box>
    </ContextMenuResource>
  );
}
