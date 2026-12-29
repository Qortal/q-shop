/**
 * The product page's auction (auctions/rules.ts): where it stands and the
 * time left, bidding and buy now, the bids so far, and once it ends, the
 * result. The winner pays the winning bid through the shop's checkout, in
 * QORT; the seller sees who won and can message them.
 */
import { Suspense, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import ShortUniqueId from "short-unique-id";
import { Alert, Box, Button, Chip, CircularProgress, Collapse, InputAdornment, Link, Skeleton, TextField, Typography } from "@mui/material";
import GavelOutlinedIcon from "@mui/icons-material/GavelOutlined";
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";
import MailOutlinedIcon from "@mui/icons-material/MailOutlined";
import EmojiEventsOutlinedIcon from "@mui/icons-material/EmojiEventsOutlined";
import type { RootState } from "../state/store";
import { setCatalogueHashMap } from "../state/features/globalSlice";
import { useShellActions } from "../components/layout/shellState";
import { AmountTag } from "../components/money/PriceTag";
import { CoinIcon } from "../components/money/CoinIcon";
import { formatPrice } from "../money/pricing";
import { mailToLink } from "../qdn/links";
import { searchQdn } from "../qdn/search";
import { shopOrdersPrefix, shortStoreIdOf } from "../qdn/identifiers";
import { parseAmount, sanitizeAmountInput } from "../seller/productDraft";
import { usePendingOrders } from "../pages/Cart/usePendingOrders";
import type { CheckoutBuyer } from "../money/checkout";
import { useAuction } from "./useAuction";
import { isSameBid } from "./confirm";
import { Bidder, BidList } from "./BidList";
import { LeftOutNote, SettlingNote, UntoldNote } from "./ResultNotes";
import { placeBid, TOO_MANY_BIDS } from "./placeBid";
import { auctionCheckoutShop, wonLine } from "./auctionCheckout";
import { isAuctionPaid, noteAuctionPaid } from "./paid";
import { auctionTermsOf, MAX_BID, timeLeft, type AuctionTerms, type Bid } from "./rules";
import { whenText } from "./format";
import { fetchCatalogue } from "../utils/fetchCatalogues";
import { lazyWithRetry } from "../utils/lazyWithRetry";
import { t, tc, tn, tr } from "../i18n/i18n";
import { num } from "../i18n/format";
import { T } from "../i18n/T";

const CheckoutDialog = lazyWithRetry(() => import("../pages/Cart/CheckoutDialog").then((m) => ({ default: m.CheckoutDialog })));
const bidUid = new ShortUniqueId({ length: 6 });
const EPSILON = 1e-9;

const qort = (value: number) => `${formatPrice(value)} QORT`;

type Notice = { severity: "success" | "info" | "warning" | "error"; text: string };

export function AuctionPanel({
  terms,
  product,
  productId,
  catalogueId,
  owner,
  storeId,
  shop,
  isOwner,
  preview = false,
}: {
  terms: AuctionTerms;
  product: Record<string, unknown>;
  productId: string;
  catalogueId: string;
  /** The shop's owner: the seller, whose own bids never count. */
  owner: string;
  storeId: string;
  shop: unknown;
  isOwner: boolean;
  /** The seller looking as a buyer would (the product page's View as customer): the bid form shows but doesn't work. */
  preview?: boolean;
}) {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const user = useSelector((state: RootState) => state.auth.user);
  const { signIn, authenticating } = useShellActions();
  const auction = useAuction(productId, terms, owner);
  const { state, now, winner } = auction;
  const [amountText, setAmountText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showBids, setShowBids] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkout, setCheckout] = useState<Bid | null>(null);
  const [paidNow, setPaidNow] = useState<string | null>(null);
  const pendingOrders = usePendingOrders(user?.name);

  const myNames = useMemo(() => new Set([user?.name, ...(user?.names ?? []).map((n) => n.name)].filter((n): n is string => !!n)), [user]);
  const buyer: CheckoutBuyer | null =
    user?.name && user.address && user.publicKey ? { name: user.name, address: user.address, publicKey: user.publicKey } : null;
  // What shows (the viewer's own bids on their way already in); the result and paying go by `state`.
  const shown = auction.shown;
  const high = shown.high;
  const iLead = !!high && myNames.has(high.bidder);
  const iWon = !!winner && myNames.has(winner.bidder);
  const paid = !!winner && (paidNow === winner.id || isAuctionPaid(productId, winner.id));
  const unfinished = pendingOrders.some((order) => order.details && Object.prototype.hasOwnProperty.call(order.details, productId));
  const extended = state.end > terms.end && !state.boughtNow;
  const orderedSince = useOrderedSince(iWon && !paid && winner ? winner.bidder : null, storeId, state.end);
  const live = state.phase === "live";
  const loading = auction.status === "loading";

  const typed = amountText.trim() ? parseAmount(amountText) : shown.minNext;
  // Buy now costs the buy-now price, or the least bid allowed when that is already more (a bid just under it leads).
  const buyNowPrice = terms.buyNow !== undefined ? Math.max(terms.buyNow, shown.minNext) : undefined;
  // A bid at the buy-now price or above buys it at that price.
  const amount = buyNowPrice !== undefined && typed + EPSILON >= buyNowPrice ? buyNowPrice : typed;
  const canBuyNow = live && buyNowPrice !== undefined && (!high || high.amount + EPSILON < buyNowPrice);

  const submit = async (value: number) => {
    if (busy) return;
    setNotice(null);
    if (!user) return signIn();
    if (!user.name) {
      setNotice({ severity: "info", text: t("Bids are published under your Qortal name: register one in Hub to bid.") });
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      setNotice({ severity: "error", text: t("Type your bid in QORT.") });
      return;
    }
    if (value + EPSILON < shown.minNext) {
      setNotice({ severity: "error", text: t("Bid at least {price}.", { price: qort(shown.minNext) }) });
      return;
    }
    if (value > MAX_BID) {
      setNotice({ severity: "error", text: t("A bid can be at most {price}.", { price: qort(MAX_BID) }) });
      return;
    }
    setBusy(true);
    const outcome = await placeBid({ name: user.name, productId, storeId, seller: owner, amount: value, uid: bidUid(), latest: auction.refresh });
    setBusy(false);
    if (outcome.kind === "placed") {
      auction.notePlaced(outcome.bid);
      setAmountText("");
      setNotice({ severity: "success", text: t("Bid placed: {price}.", { price: qort(outcome.bid.amount) }) });
    } else if (outcome.kind === "declined") {
      setNotice({ severity: "info", text: t("You declined in Hub. No bid was placed.") });
    } else if (outcome.kind === "outbid") {
      setNotice({ severity: "warning", text: t("Someone bid meanwhile: the least you can bid now is {price}.", { price: qort(outcome.state.minNext) }) });
    } else if (outcome.kind === "closed") {
      setNotice({ severity: "info", text: outcome.state.phase === "ended" ? t("Bidding has closed.") : t("Bidding hasn't opened yet.") });
    } else {
      setNotice({ severity: "error", text: outcome.message });
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit(amount);
  };

  // The winner pays what the latest bids say, never what the page showed earlier; by the auction's terms
  // as they are now, too, as the seller can have voided the bid or moved the end since it was opened.
  const pay = async () => {
    if (checking || !winner) return;
    if (!buyer) {
      if (!user) signIn();
      return;
    }
    setChecking(true);
    setNotice(null);
    const [read, catalogue] = await Promise.all([auction.refresh(), fetchCatalogue(owner, catalogueId, { fresh: true }).catch(() => null)]);
    setChecking(false);
    if (read && !read.complete) return setNotice({ severity: "error", text: tr(TOO_MANY_BIDS) });
    if (!read?.told || !catalogue) return setNotice({ severity: "error", text: t("Couldn't confirm the result with your node. Try again in a moment.") });
    if (JSON.stringify(auctionTermsOf(catalogue.products[productId])) !== JSON.stringify(terms)) {
      dispatch(setCatalogueHashMap(catalogue));
      return setNotice({ severity: "warning", text: t("The seller has changed this auction since you opened it. Check it again.") });
    }
    const latest = read.state.winner;
    if (!latest || !isSameBid(latest, winner)) return setNotice({ severity: "warning", text: t("The result changed with the latest bids. Check it again.") });
    setCheckout(latest);
  };

  let phaseText: string;
  if (state.phase === "upcoming") phaseText = t("Starts in {time}", { time: timeLeft(terms.start - now) });
  else if (live) phaseText = t("Ends in {time}", { time: timeLeft(state.end - now) });
  else if (auction.settling) phaseText = t("Just ended");
  else phaseText = t("Ended");

  const whenLine =
    state.phase === "upcoming"
      ? t("Bidding opens {start} and closes {end}.", { start: whenText(terms.start), end: whenText(terms.end) })
      : live
        ? extended
          ? t("Closes {date}, extended by late bids.", { date: whenText(state.end) })
          : t("Closes {date}.", { date: whenText(state.end) })
        : state.boughtNow
          ? t("Bought now {date}.", { date: whenText(state.end) })
          : t("Closed {date}.", { date: whenText(state.end) });

  const ignored = auction.status === "ready" ? Math.max(0, auction.read - state.accepted.length) : 0;

  let action: ReactNode = null;
  if (state.phase === "ended" && !auction.final) {
    // No result to show yet, or none that can be told (the bids are loading, couldn't be read, or are too many: said above).
    if (auction.settling) action = <SettlingNote />;
    else if (auction.untold) action = <UntoldNote onCheck={auction.refresh} />;
  } else if (isOwner) {
    action =
      state.phase !== "ended" ? (
        <Alert severity="info">{t("This is your auction. Bids show here as they come in; you can't bid on it yourself.")}</Alert>
      ) : winner ? (
        <Alert
          severity="success"
          icon={<EmojiEventsOutlinedIcon />}
          action={
            <Button color="inherit" href={mailToLink(winner.bidder)} startIcon={<MailOutlinedIcon />} sx={{ minHeight: 44 }}>
              {tc("verb", "Message")}
            </Button>
          }
        >
          {t("{name} won it for {price}. They pay through checkout, and the order shows in your shop's orders.", { name: winner.bidder, price: qort(winner.amount) })}
        </Alert>
      ) : (
        <Alert severity="info">
          {high
            ? t("It ended without a sale (the reserve wasn't reached). Edit the product to run it again, or to sell it at a fixed price.")
            : t("It ended without a sale (no bids). Edit the product to run it again, or to sell it at a fixed price.")}
        </Alert>
      );
  } else if (state.phase === "upcoming") {
    action = <Typography color="text.secondary">{t("Bidding opens when the auction starts.")}</Typography>;
  } else if (live) {
    action = !user ? (
      <Button variant="contained" size="large" onClick={signIn} disabled={authenticating} sx={{ minHeight: 48, alignSelf: "flex-start" }}>
        {t("Sign in to bid")}
      </Button>
    ) : auction.status === "failed" ? null : (
      <Box component="form" onSubmit={onSubmit} noValidate sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        <Box sx={{ display: "flex", alignItems: "flex-start", flexWrap: "wrap", gap: 1.5 }}>
          <TextField
            label={t("Your bid")}
            value={amountText}
            onChange={(e) => setAmountText(sanitizeAmountInput(e.target.value))}
            placeholder={String(shown.minNext)}
            helperText={t("At least {price}", { price: qort(shown.minNext) })}
            disabled={busy || loading}
            sx={{ flex: "1 1 180px" }}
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
          <Button
            type="submit"
            variant="contained"
            size="large"
            disabled={busy || loading}
            startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <GavelOutlinedIcon />}
            sx={{ minHeight: 56, flex: "1 1 160px" }}
          >
            {busy ? t("Placing bid…") : Number.isFinite(amount) && amount > 0 ? t("Bid {price}", { price: qort(amount) }) : t("Place bid")}
          </Button>
        </Box>
        {canBuyNow && (
          <Button variant="outlined" size="large" disabled={busy || loading} onClick={() => void submit(buyNowPrice!)} sx={{ minHeight: 48, alignSelf: "flex-start" }}>
            {t("Buy now for {price}", { price: qort(buyNowPrice!) })}
          </Button>
        )}
        <Typography variant="body2" color="text.secondary">
          {t("A bid is a promise to buy: if you win, you pay it through checkout. Hub asks you to confirm each bid (a small publish under your name).")}
        </Typography>
      </Box>
    );
  } else if (winner && iWon) {
    action = paid ? (
      <Alert
        severity="success"
        action={
          <Button color="inherit" onClick={() => navigate("/my-orders")} sx={{ minHeight: 44 }}>
            {t("My orders")}
          </Button>
        }
      >
        {t("You won this auction and paid for it. Follow the order in My orders.")}
      </Alert>
    ) : unfinished ? (
      <Alert
        severity="warning"
        action={
          <Button color="inherit" onClick={() => navigate("/cart")} sx={{ minHeight: 44 }}>
            {t("Cart")}
          </Button>
        }
      >
        {t("Your payment for this went out, and the order is waiting to be finished in your cart. Don't pay again.")}
      </Alert>
    ) : (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        <Alert severity="success" icon={<EmojiEventsOutlinedIcon />}>
          {t("You won! Pay {price} to {name} through checkout to get it.", { price: qort(winner.amount), name: owner })}
          {user?.name !== winner.bidder && ` ${t("You bid as {name}: switch to that name in the name menu to pay.", { name: winner.bidder })}`}
        </Alert>
        <Button
          variant="contained"
          size="large"
          onClick={() => void pay()}
          disabled={checking || user?.name !== winner.bidder || !buyer}
          startIcon={checking ? <CircularProgress size={18} color="inherit" /> : undefined}
          sx={{ minHeight: 48, alignSelf: "flex-start" }}
        >
          {checking ? t("Checking the result…") : t("Pay {price}", { price: qort(winner.amount) })}
        </Button>
        {orderedSince ? (
          <Alert severity="warning">
            {t("You placed an order at this shop after the auction ended. If it was for this, don't pay again: check My orders.")}
          </Alert>
        ) : (
          <Typography variant="body2" color="text.secondary">
            {t("Paid already on another device? Check My orders before you pay.")}
          </Typography>
        )}
      </Box>
    );
  } else if (winner) {
    action = <Typography sx={{ fontWeight: 600 }}>{t("Won by {name} for {price}.", { name: winner.bidder, price: qort(winner.amount) })}</Typography>;
  } else {
    action = <Typography color="text.secondary">{high ? t("It ended without a sale: the reserve wasn't reached.") : t("It ended without a sale: there were no bids.")}</Typography>;
  }

  return (
    <Box
      component="section"
      aria-labelledby="auction-heading"
      sx={{ border: 1, borderColor: "divider", borderRadius: 2, p: { xs: 2, sm: 2.5 }, display: "flex", flexDirection: "column", gap: 1.5, minWidth: 0 }}
    >
      <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
        <Typography id="auction-heading" component="h2" sx={{ display: "inline-flex", alignItems: "center", gap: 0.75, fontSize: 18, fontWeight: 700 }}>
          <GavelOutlinedIcon fontSize="small" aria-hidden />
          {t("Auction")}
        </Typography>
        <Chip
          size="small"
          label={phaseText}
          color={live ? "success" : state.phase === "upcoming" ? "info" : "default"}
          variant={live ? "filled" : "outlined"}
          sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
        />
      </Box>
      <Typography variant="body2" color="text.secondary">
        {whenLine}
      </Typography>

      <Box sx={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" color="text.secondary">
            {winner ? t("Winning bid") : high ? (state.phase === "ended" ? t("Highest bid") : t("Current bid")) : t("Starting bid")}
          </Typography>
          {loading ? (
            <Skeleton width={160} height={40} aria-label={t("Loading bids")} />
          ) : (
            <AmountTag value={high ? high.amount : terms.startingBid} coin="QORT" size="large" sx={{ fontSize: 26 }} />
          )}
        </Box>
        {!loading && auction.status === "ready" && (
          <Typography variant="body2" color="text.secondary" sx={{ pb: 0.5 }}>
            {shown.accepted.length === 0 ? t("No bids yet") : tn(shown.accepted.length, "{n} bid", "{n} bids")}
          </Typography>
        )}
      </Box>

      {(high || terms.reserve !== undefined || terms.buyNow !== undefined) && !loading && (
        <Box component="ul" sx={{ m: 0, pl: 2.5, display: "flex", flexDirection: "column", gap: 0.25 }}>
          {high && state.phase !== "ended" && (
            <Typography component="li" variant="body2" sx={{ fontWeight: iLead ? 700 : 400 }}>
              {iLead ? (
                auction.pending.has(high) ? t("You're the highest bidder (your bid is on its way to your node).") : t("You're the highest bidder.")
              ) : (
                <T text="Highest bidder: {name}" vars={{ name: <Bidder name={high.bidder} size={20} /> }} />
              )}
            </Typography>
          )}
          {terms.reserve !== undefined && (
            <Typography component="li" variant="body2">
              {auction.status !== "ready" || auction.incomplete
                ? t("There is a reserve price.")
                : state.reserveMet
                  ? t("The reserve price is met.")
                  : auction.final
                    ? t("The reserve price wasn't met.")
                    : t("The reserve price isn't met yet.")}
            </Typography>
          )}
          {terms.buyNow !== undefined && state.phase !== "ended" && (
            <Typography component="li" variant="body2">
              {t("Buy now: {price} ends it at once.", { price: qort(terms.buyNow) })}
            </Typography>
          )}
        </Box>
      )}

      {auction.status === "failed" && (
        <Alert
          severity="warning"
          action={
            <Button color="inherit" onClick={() => void auction.refresh()} sx={{ minHeight: 44 }}>
              {t("Try again")}
            </Button>
          }
        >
          {live ? t("The bids couldn't be loaded from your node, so bidding waits until they are.") : t("The bids couldn't be loaded from your node.")}
        </Alert>
      )}
      {auction.stale && <Typography variant="body2" color="text.secondary">{t("Couldn't check for new bids just now; trying again.")}</Typography>}
      {auction.incomplete && <Alert severity="warning">{tr(TOO_MANY_BIDS)}</Alert>}
      <LeftOutNote late={auction.late} unread={auction.unread} />

      {preview ? <Box inert>{action}</Box> : action}

      {auction.placed.map((bid) => (
        <Typography key={bid.id} role="status" variant="body2" color="text.secondary">
          {t("Your bid of {price} is on its way: it counts once your node lists it, usually within a minute or two.", { price: qort(bid.amount) })}
        </Typography>
      ))}
      {notice && (
        <Alert severity={notice.severity} role={notice.severity === "error" ? "alert" : "status"} onClose={() => setNotice(null)}>
          {notice.text}
        </Alert>
      )}

      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
        {auction.status === "ready" && shown.accepted.length > 0 && (
          <Button
            color="inherit"
            variant="text"
            startIcon={<HistoryOutlinedIcon />}
            onClick={() => setShowBids((v) => !v)}
            aria-expanded={showBids}
            aria-controls="auction-bids"
            sx={{ minHeight: 44, textTransform: "none" }}
          >
            {showBids ? t("Hide bids") : t("Show bids ({n})", { n: num(shown.accepted.length) })}
          </Button>
        )}
        <Button
          color="inherit"
          variant="text"
          onClick={() => setShowRules((v) => !v)}
          aria-expanded={showRules}
          aria-controls="auction-rules"
          sx={{ minHeight: 44, textTransform: "none" }}
        >
          {showRules ? t("Hide how it works") : t("How it works")}
        </Button>
      </Box>
      <Collapse in={showBids} unmountOnExit>
        <BidList id="auction-bids" bids={shown.accepted} now={now} mine={myNames} pending={auction.pending} />
        {ignored > 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            {tn(
              ignored,
              "{n} more bid doesn't count: too low when placed, outside the auction's times, the seller's own, changed after it was placed, or voided by the seller.",
              "{n} more bids don't count: too low when placed, outside the auction's times, the seller's own, changed after it was placed, or voided by the seller."
            )}
          </Typography>
        )}
      </Collapse>
      <Collapse in={showRules} unmountOnExit>
        <Box id="auction-rules" component="ul" sx={{ m: 0, pl: 2.5, display: "flex", flexDirection: "column", gap: 0.5 }}>
          <Typography component="li" variant="body2">
            {t("Each bid is a small publish on QDN under the bidder's name, so everyone sees the same bids and the same result.")}
          </Typography>
          <Typography component="li" variant="body2">
            {t("Bids count in the order they were placed, and each must beat the one before by a small step.")}
          </Typography>
          <Typography component="li" variant="body2">
            {t("A bid counts only if a block had it within ten minutes of when it was placed, so the result is final about ten minutes after the end.")}
          </Typography>
          {terms.extendMinutes > 0 && (
            <Typography component="li" variant="body2">
              {tn(
                terms.extendMinutes,
                "A bid in the last {n} minutes moves the end {n} minutes past it, so no one wins by bidding at the last second.",
                "A bid in the last {n} minutes moves the end {n} minutes past it, so no one wins by bidding at the last second."
              )}
            </Typography>
          )}
          <Typography component="li" variant="body2">
            {terms.reserve !== undefined
              ? t("When it ends, the highest bid wins if it reaches the seller's reserve price. The winner pays it through checkout, in QORT, and the seller sends it as with any order.")
              : t("When it ends, the highest bid wins. The winner pays it through checkout, in QORT, and the seller sends it as with any order.")}
          </Typography>
          <Typography component="li" variant="body2">
            {t("A bid changed or deleted after it was placed no longer counts, nor one the seller voids (an absurd bid, or a winner who didn't pay; the next bid can then win).")}{" "}
            <Link component="button" type="button" variant="body2" onClick={() => void auction.refresh()} sx={{ verticalAlign: "baseline" }}>
              {t("Check for new bids")}
            </Link>
          </Typography>
        </Box>
      </Collapse>

      {checkout && buyer && (
        <Suspense fallback={null}>
          <CheckoutDialog
            shop={auctionCheckoutShop(storeId, owner, shop)}
            lines={[wonLine(product, productId, catalogueId, checkout)]}
            leftOut={0}
            buyer={buyer}
            onClose={() => setCheckout(null)}
            onPaid={() => {
              noteAuctionPaid(productId, checkout.id);
              setPaidNow(checkout.id);
            }}
          />
        </Suspense>
      )}
    </Box>
  );
}

/**
 * Whether the winner has an order at this shop placed after the auction
 * ended: likely this one, paid from another device (this device remembers
 * only its own payments). One search of their orders there.
 */
function useOrderedSince(buyer: string | null, storeId: string, since: number): boolean {
  const key = buyer ? `${buyer}\n${storeId}\n${since}` : "";
  const [found, setFound] = useState<{ key: string; value: boolean }>({ key: "", value: false });
  useEffect(() => {
    if (!buyer) return;
    let alive = true;
    searchQdn({ service: "DOCUMENT_PRIVATE", identifier: shopOrdersPrefix(shortStoreIdOf(storeId)), prefix: true, name: buyer, exactmatchnames: true, limit: 20, reverse: true }).then(
      (rows) => alive && setFound({ key, value: rows.some((row) => row.name === buyer && Number(row.created) >= since) }),
      () => alive && setFound({ key, value: false })
    );
    return () => {
      alive = false;
    };
  }, [buyer, storeId, since, key]);
  return found.key === key && found.value;
}
