/**
 * Small parts the Names page and its dialogs share: who sells a name (their
 * primary name, read once a session), the link to what its owner published
 * (the explorer), and an auction's standing from one read of its bids (the
 * dialog follows it live with useAuction).
 */
import { useEffect, useState } from "react";
import { Box, Button, Link, Typography } from "@mui/material";
import TravelExploreOutlinedIcon from "@mui/icons-material/TravelExploreOutlined";
import { NameAvatar } from "../components/common/NameAvatar";
import type { BidsRead } from "../auctions/bids";
import { timeLeft, type AuctionState } from "../auctions/rules";
import { POLL_MS, standingBy } from "../auctions/useAuction";
import { explorerAccountLink, primaryNameOf, shortAddress } from "./market";
import { auctionKey, fetchNameBids, type NameAuction } from "./auctions";
import { t, tc } from "../i18n/i18n";

/** The seller's primary name (or their address while it loads, or when they have none). */
export function useSellerName(owner: string, enabled = true): string | null {
  const [found, setFound] = useState<{ owner: string; name: string | null } | null>(null);
  useEffect(() => {
    if (!enabled || !owner) return;
    let alive = true;
    primaryNameOf(owner).then((name) => alive && setFound({ owner, name }));
    return () => {
      alive = false;
    };
  }, [owner, enabled]);
  return found?.owner === owner ? found.name : null;
}

export function SellerLine({ owner, enabled = true }: { owner: string; enabled?: boolean }) {
  const name = useSellerName(owner, enabled);
  return (
    // A block-level flex row as wide as the card at most: a long name ends in "…" instead of running out of the card.
    <Typography component="span" variant="body2" color="text.secondary" sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0, maxWidth: "100%" }}>
      {name && (
        <Box component="span" sx={{ display: "flex", flexShrink: 0 }}>
          <NameAvatar name={name} size={20} />
        </Box>
      )}
      <Box component="span" title={name ?? owner} sx={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {tc("owner", "by {name}", { name: name ?? shortAddress(owner) })}
      </Box>
    </Typography>
  );
}

/** What an account published, in Q-Mintership+'s explorer (opens in a Hub tab). */
export function ExplorerButton({ address, name }: { address: string; name: string }) {
  return (
    <Button
      component={Link}
      href={explorerAccountLink(address)}
      variant="outlined"
      color="inherit"
      startIcon={<TravelExploreOutlinedIcon />}
      aria-label={t("See what it published: {name}'s owner in the explorer", { name })}
      sx={{ minHeight: 44, alignSelf: "flex-start" }}
    >
      {t("See what it published")}
    </Button>
  );
}

/**
 * An auction's standing from one read of its bids (cached for the session);
 * null until it's in. A read that fails is tried again: unknown isn't "no bids".
 */
export function useAuctionGlance(auction: NameAuction | null, now: number, enabled: boolean): AuctionState | null {
  const [last, setLast] = useState<{ key: string; read: BidsRead } | null>(null);
  useEffect(() => {
    if (!enabled || !auction) return;
    let alive = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      fetchNameBids(auction).then(
        (read) => alive && setLast({ key: auctionKey(auction), read }),
        () => {
          if (alive) again = setTimeout(load, POLL_MS);
        }
      );
    void load();
    return () => {
      alive = false;
      clearTimeout(again);
    };
  }, [auction, enabled]);
  if (!auction || last?.key !== auctionKey(auction)) return null;
  return standingBy(auction.terms, last.read, now, auction.name);
}

/** "Ends in 2d 4h", "Starts in 3h", "Ended". */
export function auctionTimeText(state: Pick<AuctionState, "phase" | "end">, start: number, now: number): string {
  if (state.phase === "upcoming") return t("Starts in {time}", { time: timeLeft(start - now) });
  if (state.phase === "live") return t("Ends in {time}", { time: timeLeft(state.end - now) });
  return t("Ended");
}
