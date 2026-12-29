/**
 * A name for sale, opened (full screen on phones): its avatar, who sells it,
 * a link to what its owner published (which goes with it), and Buy at its
 * price or its auction. The name is read again from Core on opening, so a name sold or
 * repriced meanwhile can't be bought at the old price.
 *
 * An auction (names/auctions.ts) follows its bids live (auctions/useAuction:
 * every 30 s, faster near its end), takes bids while it runs, and once its
 * result is final shows each side the next step (names/AuctionEnd.tsx): the
 * seller signs the sale for the winner, the winner buys it.
 */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Alert, Box, Button, Chip, Collapse, InputAdornment, Stack, TextField, Typography } from "@mui/material";
import { Bidder, BidList } from "../auctions/BidList";
import GavelOutlinedIcon from "@mui/icons-material/GavelOutlined";
import ShortUniqueId from "short-unique-id";
import { ResponsiveDialog } from "../components/common/mobile";
import { NameAvatar } from "../components/common/NameAvatar";
import { AmountTag } from "../components/money/PriceTag";
import { formatPrice } from "../money/pricing";
import { parseAmount, sanitizeAmountInput } from "../seller/productDraft";
import { errorMessage, isHubDecline } from "../qdn/hubErrors";
import { invalidateQdnSearches } from "../qdn/search";
import { useAuction } from "../auctions/useAuction";
import { isSameBid } from "../auctions/confirm";
import { placeBid, TOO_MANY_BIDS } from "../auctions/placeBid";
import { LeftOutNote, SettlingNote, UntoldNote } from "../auctions/ResultNotes";
import { MAX_BID, timeLeft, type Bid } from "../auctions/rules";
import { ExplorerButton, SellerLine, useSellerName } from "./parts";
import { CopyLinkButton } from "../pages/Store/CopyLinkButton";
import { nameLink } from "../qdn/links";
import { fetchNameState, shortAddress, type NameState } from "./market";
import { auctionKey, buildNameAuctionEnd, buildNameBidPublish, fetchNameBids, NAME_AUCTION_ID, type NameAuction } from "./auctions";
import { buyName, cancelNameSale, type NameTxResult, type PendingName } from "./actions";
import { AuctionEnd } from "./AuctionEnd";
import type { MarketItem } from "./useNamesMarket";
import { formatDate, num } from "../i18n/format";
import { t, tc, tn, tr } from "../i18n/i18n";
import { T } from "../i18n/T";

const bidUid = new ShortUniqueId({ length: 6 });
const EPSILON = 1e-9;
const qort = (value: number) => `${formatPrice(value)} QORT`;

export interface NameViewer {
  /** The viewer's address (null: signed out). */
  address: string | null;
  /** The name they act as (bids are published under it). */
  name: string | null;
  /** Their account's public key, as Hub gave it (a sale they sign names it). */
  publicKey: string | null;
  /** Every name they own. */
  names: ReadonlySet<string>;
  signIn: () => void;
}

type Notice = { severity: "success" | "info" | "warning" | "error"; text: string };

function noticeOf(result: NameTxResult, sent: string): Notice | null {
  if (result.kind === "sent") return { severity: "success", text: sent };
  if (result.kind === "declined") return { severity: "info", text: t("You declined in Hub. Nothing was sent.") };
  return { severity: "error", text: result.message };
}

function dateOf(ms: number): string {
  return formatDate(ms, { year: "numeric", month: "short", day: "numeric" });
}

export function NameDialog({
  item,
  viewer,
  pending,
  onClose,
  onChanged,
}: {
  item: MarketItem;
  viewer: NameViewer;
  pending: PendingName | undefined;
  onClose: () => void;
  /** Something was sent: the page's list reads again. */
  onChanged: () => void;
}) {
  // The name as Core has it now; read again after something was sent, and once it's in a block.
  const [nonce, setNonce] = useState(0);
  const [read, setRead] = useState<{ key: string; value: NameState | null } | null>(null);
  const readKey = `${item.name}\n${nonce}\n${pending?.at ?? 0}`;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const mine = !!viewer.address && item.owner === viewer.address;
  const sellerName = useSellerName(item.owner);

  useEffect(() => {
    let alive = true;
    void fetchNameState(item.name).then((value) => alive && setRead({ key: readKey, value }));
    return () => {
      alive = false;
    };
  }, [item.name, readKey]);
  const state: NameState | null | "loading" = read?.key === readKey ? read.value : "loading";
  const readState = () => setNonce((n) => n + 1);
  // Its price now, as Core has it (the list may be a minute old).
  const live = state !== "loading" && state !== null ? state : null;
  const stillYours = live ? live.owner === item.owner : true;
  const price = live ? (live.forSale ? live.price : null) : item.price;

  const act = async (run: () => Promise<NameTxResult>, sent: string) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const result = await run();
    setBusy(false);
    setConfirming(false);
    setNotice(noticeOf(result, sent));
    if (result.kind === "sent") onChanged();
  };

  const buy = () => {
    if (!viewer.address) return viewer.signIn();
    if (price === null) return;
    void act(() => buyName(item.name, viewer.address as string), t("Sent. {name} is yours once the next block confirms it (about a minute).", { name: item.name }));
  };

  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      title={item.name}
      maxWidth="sm"
      busy={busy}
      actions={
        <Button color="inherit" onClick={onClose} disabled={busy}>
          {t("Close")}
        </Button>
      }
    >
      <Stack spacing={2.5}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, minWidth: 0 }}>
          <NameAvatar name={item.name} size={88} eager />
          <Box sx={{ minWidth: 0 }}>
            <Typography component="h2" sx={{ fontWeight: 700, fontSize: 24, lineHeight: 1.25, overflowWrap: "anywhere" }}>
              {item.name}
            </Typography>
            {mine ? (
              <Typography variant="body2" color="text.secondary">
                {tc("name", "Yours")}
              </Typography>
            ) : (
              <SellerLine owner={item.owner} />
            )}
            {item.registered && (
              <Typography variant="body2" color="text.secondary">
                {t("Registered {date}", { date: dateOf(item.registered) })}
              </Typography>
            )}
          </Box>
        </Box>

        <Box component="section" aria-label={t("What comes with it")} sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
          <Typography sx={{ fontWeight: 700 }}>{t("What comes with it")}</Typography>
          <Typography variant="body2" color="text.secondary">
            {t("Everything published under {name} goes to its buyer with it; private items stay encrypted to the people they were sent to.", { name: item.name })}
          </Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
            <ExplorerButton address={item.owner} name={item.name} />
            {/* This name's own link (qdn/links.ts nameLink), to share its sale. */}
            <CopyLinkButton link={nameLink(item.name)} label={t("Copy link")} />
          </Box>
        </Box>

        {!stillYours ? (
          <Alert severity="info">{t("It has changed hands since this list was read: it's no longer for sale here.")}</Alert>
        ) : item.auction ? (
          <NameAuctionBox key={auctionKey(item.auction)} auction={item.auction} nameState={live} mine={mine} viewer={viewer} sellerName={sellerName} pending={pending} onChanged={() => {
            onChanged();
            readState();
          }} />
        ) : (
          <Box component="section" aria-label={t("Price")} sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            {price === null ? (
              <Alert severity="info">{state === "loading" ? t("Checking it's still for sale…") : t("It's no longer for sale.")}</Alert>
            ) : (
              <>
                <AmountTag value={price} coin="QORT" size="large" />
                {mine ? (
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                    <Button variant="outlined" color="inherit" disabled={busy || !!pending} onClick={() => void act(() => cancelNameSale(item.name), t("Sent. It comes off sale once the next block confirms it."))} sx={{ minHeight: 44 }}>
                      {pending ? t("Waiting for the next block…") : t("Take it off sale")}
                    </Button>
                  </Box>
                ) : confirming ? (
                  <Alert
                    severity="warning"
                    action={
                      <Box sx={{ display: "flex", gap: 1 }}>
                        <Button color="inherit" onClick={() => setConfirming(false)} disabled={busy} sx={{ minHeight: 44 }}>
                          {t("Cancel")}
                        </Button>
                        <Button variant="contained" onClick={buy} disabled={busy} sx={{ minHeight: 44 }}>
                          {busy ? t("Buying…") : t("Buy")}
                        </Button>
                      </Box>
                    }
                  >
                    {t("Buy {name} for {price}? It moves to your account with everything above. Hub shows the fee and asks you to confirm; a purchase can't be undone.", { name: item.name, price: qort(price) })}
                  </Alert>
                ) : (
                  <Button variant="contained" size="large" disabled={busy || !!pending} onClick={() => (viewer.address ? setConfirming(true) : viewer.signIn())} sx={{ minHeight: 48, alignSelf: "flex-start" }}>
                    {pending ? t("Waiting for the next block…") : viewer.address ? t("Buy for {price}", { price: qort(price) }) : t("Sign in to buy")}
                  </Button>
                )}
              </>
            )}
          </Box>
        )}
        {notice && (
          <Alert severity={notice.severity} role="status">
            {notice.text}
          </Alert>
        )}
      </Stack>
    </ResponsiveDialog>
  );
}

/** The auction as it stands, live: bids while it runs, then each side's next step. */
function NameAuctionBox({
  auction,
  nameState,
  mine,
  viewer,
  sellerName,
  pending,
  onChanged,
}: {
  auction: NameAuction;
  nameState: NameState | null;
  mine: boolean;
  viewer: NameViewer;
  sellerName: string | null;
  pending: PendingName | undefined;
  onChanged: () => void;
}) {
  const reader = useCallback((options: { fresh?: boolean }) => fetchNameBids(auction, options), [auction]);
  const a = useAuction(auctionKey(auction), auction.terms, auction.name, reader);
  const { state, now, winner } = a;
  // What shows: the viewer's own bids on their way already in; the result goes by `state`.
  const shown = a.shown;
  const [amountText, setAmountText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showBids, setShowBids] = useState(false);
  const high = shown.high;
  const iWon = !!winner && viewer.names.has(winner.bidder);
  const iLead = !!high && viewer.names.has(high.bidder);
  const typed = amountText.trim() ? parseAmount(amountText) : shown.minNext;
  const seller = sellerName ?? shortAddress(auction.owner);

  const bid = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setNotice(null);
    if (!viewer.address) return viewer.signIn();
    if (!viewer.name) return setNotice({ severity: "info", text: t("Bids are published under your Qortal name: register one in Hub to bid.") });
    if (!Number.isFinite(typed) || typed + EPSILON < shown.minNext) return setNotice({ severity: "error", text: t("Bid at least {price}.", { price: qort(shown.minNext) }) });
    if (typed > MAX_BID) return setNotice({ severity: "error", text: t("A bid can be at most {price}.", { price: qort(MAX_BID) }) });
    setBusy(true);
    const uid = bidUid();
    const outcome = await placeBid({
      name: viewer.name,
      productId: `nameauc:${auction.uid}`,
      storeId: "",
      seller: auction.name,
      amount: typed,
      uid,
      latest: a.refresh,
      build: (at) => buildNameBidPublish({ bidder: viewer.name as string, auction, amount: typed, uid, now: at }),
    });
    setBusy(false);
    if (outcome.kind === "placed") {
      a.notePlaced(outcome.bid);
      setAmountText("");
      setNotice({ severity: "success", text: t("Bid placed: {price}.", { price: qort(outcome.bid.amount) }) });
    } else if (outcome.kind === "declined") setNotice({ severity: "info", text: t("You declined in Hub. No bid was placed.") });
    else if (outcome.kind === "outbid") setNotice({ severity: "warning", text: t("Someone bid meanwhile: the least you can bid now is {price}.", { price: qort(outcome.state.minNext) }) });
    else if (outcome.kind === "closed") setNotice({ severity: "info", text: outcome.state.phase === "ended" ? t("Bidding has closed.") : t("Bidding hasn't opened yet.") });
    else setNotice({ severity: "error", text: outcome.message });
  };

  const send = async (run: () => Promise<NameTxResult>, sent: string) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const result = await run();
    setBusy(false);
    setNotice(noticeOf(result, sent));
    if (result.kind === "sent") onChanged();
  };

  /** The latest bids, before anything is sent on their account; says so when the node can't give them. */
  const latestBids = async () => {
    const read = await a.refresh();
    if (read?.told) return read.state;
    setNotice({ severity: "error", text: read && !read.complete ? tr(TOO_MANY_BIDS) : t("Couldn't read the latest bids from your node, so nothing was sent. Try again in a moment.") });
    return null;
  };

  /** Whether `winner` still is the one by the latest bids. */
  const stillWins = async (winner: Bid) => {
    setNotice(null);
    const latest = await latestBids();
    if (!latest) return false;
    if (latest.winner && isSameBid(latest.winner, winner)) return true;
    setNotice({ severity: "warning", text: t("The winning bid has changed meanwhile, so nothing was sent.") });
    return false;
  };

  const endAuction = async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const latest = await latestBids();
    setBusy(false);
    if (!latest) return;
    if (latest.phase === "ended" ? latest.winner : latest.accepted.length > 0) return setNotice({ severity: "warning", text: t("Someone bid meanwhile, so the auction wasn't ended.") });
    await send(async () => {
      try {
        await qortalRequest(buildNameAuctionEnd(auction.name) as never);
        invalidateQdnSearches((url) => url.includes(NAME_AUCTION_ID));
        return { kind: "sent" };
      } catch (error) {
        if (isHubDecline(error)) return { kind: "declined" };
        return { kind: "failed", message: errorMessage(error, t("Couldn't end the auction. Try again.")) };
      }
    }, t("Sent. The auction ends once QDN has it."));
  };

  return (
    <Box component="section" aria-label={t("Auction")} sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <Chip icon={<GavelOutlinedIcon />} label={t("Auction")} variant="outlined" />
        <Typography variant="body2" color="text.secondary">
          {state.phase === "upcoming"
            ? t("Bidding opens in {time}", { time: timeLeft(auction.terms.start - now) })
            : state.phase === "live"
              ? state.end > auction.terms.end
                ? t("Ends in {time} (extended by a late bid)", { time: timeLeft(state.end - now) })
                : t("Ends in {time}", { time: timeLeft(state.end - now) })
              : t("Ended {date}", { date: dateOf(state.end) })}
        </Typography>
      </Box>
      <Box>
        <Typography variant="body2" color="text.secondary">
          {high ? tn(shown.accepted.length, "Leading bid, {n} bid", "Leading bid, {n} bids") : t("Starting bid")}
        </Typography>
        <AmountTag value={high?.amount ?? auction.terms.startingBid} coin="QORT" size="large" />
        {auction.terms.reserve !== undefined && high && (
          <Typography variant="body2" color="text.secondary">
            {state.reserveMet ? t("Reserve met.") : t("Reserve not met yet.")}
          </Typography>
        )}
        {high && state.phase === "live" && (
          <Typography variant="body2" component="div" sx={{ fontWeight: iLead ? 600 : 400, mt: 0.5 }}>
            {iLead ? (
              a.pending.has(high) ? t("You lead (your bid is on its way to your node).") : t("You lead.")
            ) : (
              <T text="Leading: {name}" vars={{ name: <Bidder name={high.bidder} size={20} /> }} />
            )}
          </Typography>
        )}
      </Box>
      {shown.accepted.length > 0 && (
        <Box>
          <Button size="small" onClick={() => setShowBids((v) => !v)} aria-expanded={showBids} aria-controls="name-auction-bids" sx={{ minHeight: 44, ml: -1 }}>
            {showBids ? t("Hide bids") : t("Show bids ({n})", { n: num(shown.accepted.length) })}
          </Button>
          <Collapse in={showBids} unmountOnExit>
            <BidList id="name-auction-bids" bids={shown.accepted} now={now} mine={viewer.names} pending={a.pending} />
          </Collapse>
        </Box>
      )}
      {nameState?.forSale && nameState.price !== null && !winner && state.phase !== "ended" && (
        <Typography variant="body2" color="text.secondary">
          {t("Also for sale on chain at {price}: anyone can buy it at that price at any time.", { price: qort(nameState.price) })}
        </Typography>
      )}

      {a.status === "failed" && (
        <Alert
          severity="warning"
          action={
            <Button color="inherit" onClick={() => void a.refresh()} sx={{ minHeight: 44 }}>
              {t("Try again")}
            </Button>
          }
        >
          {state.phase === "live" && !mine
            ? t("The bids couldn't be loaded from your node, so bidding waits until they are.")
            : t("The bids couldn't be loaded from your node.")}
        </Alert>
      )}
      {a.incomplete && <Alert severity="warning">{tr(TOO_MANY_BIDS)}</Alert>}
      <LeftOutNote late={a.late} unread={a.unread} />

      {state.phase === "live" && !mine && a.status !== "failed" && (
        <Box component="form" onSubmit={bid} noValidate sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "flex-start" }}>
          <TextField
            label={t("Your bid")}
            value={amountText}
            onChange={(e) => setAmountText(sanitizeAmountInput(e.target.value))}
            placeholder={formatPrice(shown.minNext)}
            helperText={t("At least {price}", { price: qort(shown.minNext) })}
            slotProps={{ htmlInput: { inputMode: "decimal", autoComplete: "off" }, input: { endAdornment: <InputAdornment position="end">QORT</InputAdornment> }, inputLabel: { shrink: true } }}
            sx={{ flex: "1 1 180px" }}
          />
          <Button type="submit" variant="contained" disabled={busy} sx={{ minHeight: 56 }}>
            {busy ? t("Placing…") : viewer.address ? t("Place bid") : t("Sign in to bid")}
          </Button>
        </Box>
      )}
      {state.phase === "live" && !mine && (
        <Typography variant="body2" color="text.secondary">
          {t("A bid is published under your name, so everyone can see it. If you win, the seller signs the sale over to you and you buy it here.")}
        </Typography>
      )}

      {mine && state.phase !== "ended" && a.status === "ready" && !a.incomplete && state.accepted.length === 0 && (
        <Button variant="outlined" color="inherit" onClick={() => void endAuction()} disabled={busy} sx={{ minHeight: 44, alignSelf: "flex-start" }}>
          {t("End auction")}
        </Button>
      )}
      {mine && state.phase !== "ended" && state.accepted.length > 0 && (
        <Typography variant="body2" color="text.secondary">
          {t("It has bids, so it runs to its end.")}
        </Typography>
      )}

      {a.settling && <SettlingNote />}
      {a.untold && <UntoldNote onCheck={a.refresh} />}
      {a.final && !winner && (
        <Alert
          severity="info"
          action={
            mine ? (
              <Button color="inherit" onClick={() => void endAuction()} disabled={busy} sx={{ minHeight: 44 }}>
                {t("Close it")}
              </Button>
            ) : undefined
          }
        >
          {state.high ? t("It ended below the reserve: no winner.") : t("It ended without bids.")}
        </Alert>
      )}
      {winner && (mine || iWon) && (
        <AuctionEnd auction={auction} winner={winner} nameState={nameState} mine={mine} viewer={viewer} seller={seller} pending={pending} stillWins={() => stillWins(winner)} onChanged={onChanged} />
      )}
      {winner && !mine && !iWon && <Alert severity="info">{t("Won by {name} at {price}.", { name: winner.bidder, price: qort(winner.amount) })}</Alert>}
      {notice && (
        <Alert severity={notice.severity} role="status">
          {notice.text}
        </Alert>
      )}
    </Box>
  );
}
