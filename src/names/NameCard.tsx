/**
 * One name for sale on the Names page: its avatar and name, who sells it,
 * and its price or its auction's standing, with Buy or Bid. Who sells it and
 * the auction's bids are read only once the card is on screen; what it comes
 * with is the dialog's link to the explorer.
 */
import { Box, Button, Chip, Paper, Typography } from "@mui/material";
import GavelOutlinedIcon from "@mui/icons-material/GavelOutlined";
import { useInView } from "react-intersection-observer";
import { NameAvatar } from "../components/common/NameAvatar";
import { AmountTag } from "../components/money/PriceTag";
import { scheduledPhase } from "../auctions/rules";
import { auctionTimeText, SellerLine, useAuctionGlance } from "./parts";
import { CopyLinkButton } from "../pages/Store/CopyLinkButton";
import { nameLink } from "../qdn/links";
import type { MarketItem } from "./useNamesMarket";
import type { PendingName } from "./actions";
import { t, tc } from "../i18n/i18n";

export function NameCard({
  item,
  now,
  mine,
  pending,
  onOpen,
}: {
  item: MarketItem;
  now: number;
  /** The viewer's own name (sold from their account). */
  mine: boolean;
  /** A transaction of the viewer's on it, waiting for the next block. */
  pending: PendingName | undefined;
  onOpen: (item: MarketItem) => void;
}) {
  const { ref, inView } = useInView({ triggerOnce: true, rootMargin: "300px 0px", fallbackInView: true });
  const glance = useAuctionGlance(item.auction, now, inView);
  const auction = item.auction;
  // By its terms until its bids are read.
  const standing = auction && (glance ?? { phase: scheduledPhase(auction.terms, now), end: auction.terms.end });
  const label = mine ? t("Manage") : pending ? t("Waiting for the next block…") : standing ? (standing.phase === "ended" ? t("See result") : tc("verb", "Bid")) : t("Buy");

  return (
    <Paper
      ref={ref}
      component="article"
      variant="outlined"
      aria-label={item.name}
      sx={{ position: "relative", p: 2, borderRadius: 2, display: "flex", flexDirection: "column", gap: 1.5, height: "100%", boxSizing: "border-box", minWidth: 0 }}
    >
      {/* Top right: the link that opens this name's sale (Simon, 2026-10-26). */}
      <Box sx={{ position: "absolute", top: 4, right: 4 }}>
        <CopyLinkButton link={nameLink(item.name)} ariaLabel={t("Copy link to {name}", { name: item.name })} />
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0, pr: 4 }}>
        <NameAvatar name={item.name} size={56} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="h3" sx={{ fontWeight: 700, fontSize: 18, lineHeight: 1.3, overflowWrap: "anywhere" }}>
            {item.name}
          </Typography>
          {mine ? (
            <Typography variant="body2" color="text.secondary">
              {tc("name", "Yours")}
            </Typography>
          ) : (
            <SellerLine owner={item.owner} enabled={inView} />
          )}
        </Box>
      </Box>
      <Box sx={{ mt: "auto", display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
        {auction && standing ? (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25, minWidth: 0, flex: "1 1 auto" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
              <Chip size="small" variant="outlined" icon={<GavelOutlinedIcon />} label={t("Auction")} />
              <AmountTag value={glance?.high?.amount ?? auction.terms.startingBid} coin="QORT" size="small" />
            </Box>
            <Typography variant="body2" color="text.secondary">
              {glance?.high ? t("Leading bid") : t("Starting bid")} · {auctionTimeText(standing, auction.terms.start, now)}
            </Typography>
          </Box>
        ) : (
          // As wide as the price, so a long one sends the button to the next line.
          <Box sx={{ flex: "1 1 auto", minWidth: 0 }}>
            <AmountTag value={item.price} coin="QORT" />
          </Box>
        )}
        <Button
          variant={mine || pending ? "outlined" : "contained"}
          color={mine || pending ? "inherit" : "primary"}
          onClick={() => onOpen(item)}
          aria-label={t("{action}: {name}", { action: label, name: item.name })}
          sx={{ minHeight: 44, flexShrink: 0, ml: "auto" }}
        >
          {label}
        </Button>
      </Box>
    </Paper>
  );
}
