/**
 * A name auction's next step once it has a winner, for the seller and the
 * winner (anyone else sees who won, in NameDialog).
 *
 * The seller signs the sale for the winner (names/handover.ts): it goes to
 * them privately, and goes on sale only when they buy it. Listing it publicly
 * at the winning bid, as before, stays as the other way. Either way the bids
 * are read again first: nothing is sent for someone who no longer wins. The
 * winner buys a signed sale in one press: Q-Shop puts it on sale with the
 * seller's signature, waits for the next block, then Hub asks them to buy
 * it. A name already on sale at the winning bid is bought as any listed name.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Box, Button } from "@mui/material";
import ShortUniqueId from "short-unique-id";
import { formatPrice } from "../money/pricing";
import { useNow } from "../hooks/useNow";
import type { Bid } from "../auctions/rules";
import { buyName, sellName, type NameTxResult, type PendingName } from "./actions";
import type { NameAuction } from "./auctions";
import { buySignedSale, fetchNameSale, isLiveSale, signSaleFor, type NameSaleNote, type SaleStep } from "./handover";
import type { NameState } from "./market";
import type { NameViewer } from "./NameDialog";
import { formatDate } from "../i18n/format";
import { msg, t, tr } from "../i18n/i18n";

const mailUid = new ShortUniqueId({ length: 8 });
const qort = (value: number) => `${formatPrice(value)} QORT`;
/** While the winner waits for the seller to sign, the sale is looked for again this often. */
export const NAME_SALE_POLL_MS = 60_000;

type Notice = { severity: "success" | "info" | "warning" | "error"; text: string };

const STEP_LABEL: Record<SaleStep, string> = {
  reading: msg("Opening the signed sale…"),
  checking: msg("Checking…"),
  listing: msg("Putting it on sale…"),
  waiting: msg("Waiting for the next block…"),
  buying: msg("Confirm in Hub…"),
};

function whenOf(ms: number): string {
  return formatDate(ms, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function txNotice(result: NameTxResult, sent: string): Notice {
  if (result.kind === "sent") return { severity: "success", text: sent };
  if (result.kind === "declined") return { severity: "info", text: t("You declined in Hub. Nothing was sent.") };
  return { severity: "error", text: result.message };
}

/** The auction's signed sale as its search row says: read once, then every minute while `poll` and the tab shows. */
function useNameSale(auction: NameAuction, enabled: boolean, poll: boolean) {
  const [nonce, setNonce] = useState(0);
  const [read, setRead] = useState<{ note: NameSaleNote | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void fetchNameSale(auction, { fresh: nonce > 0 }).then(
      (note) => alive && setRead({ note }),
      () => alive && setRead((last) => last ?? { note: null })
    );
    return () => {
      alive = false;
    };
  }, [auction, enabled, nonce]);
  useEffect(() => {
    if (!enabled || !poll) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") setNonce((n) => n + 1);
    }, NAME_SALE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, poll]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  return { note: read?.note ?? null, loading: enabled && read === null, refresh };
}

export function AuctionEnd({
  auction,
  winner,
  nameState,
  mine,
  viewer,
  seller,
  pending,
  stillWins,
  onChanged,
}: {
  auction: NameAuction;
  winner: Bid;
  nameState: NameState | null;
  /** The viewer is the seller (otherwise the winner). */
  mine: boolean;
  viewer: NameViewer;
  /** The seller as shown: their name, or a short address. */
  seller: string;
  /** What was sent for the name and waits for the next block (names/actions.ts). */
  pending: PendingName | undefined;
  /** Reads the bids again: whether `winner` still is the one (if not, or if that can't be told, the box says so). */
  stillWins: () => Promise<boolean>;
  onChanged: () => void;
}) {
  const now = useNow(30_000);
  const listed = !!nameState?.forSale && nameState.price !== null && Math.abs(nameState.price - winner.amount) < 1e-8;
  // What runs: signing the sale, a sale or purchase in Hub, or the winner's steps through a signed sale.
  const [running, setRunning] = useState<"sign" | "tx" | "signed" | null>(null);
  const busy = running !== null;
  const [step, setStep] = useState<SaleStep | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // What this seller just signed: shown at once, while QDN lists it.
  const [signed, setSigned] = useState<NameSaleNote | null>(null);
  const sale = useNameSale(auction, !listed, !mine);
  const note = signed ?? sale.note;
  const forWinner = !!note && note.to === winner.bidder && Math.abs(note.amount - winner.amount) < 1e-8;
  const live = isLiveSale(note, winner, now);
  // Something sent for the name waits for the next block (names/actions.ts). For the winner only
  // their purchase counts: a sale on its way is the one they buy, and buying a signed sale copes with it.
  const waiting = mine ? !!pending : pending?.kind === "buy";
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const sendTx = async (run: () => Promise<NameTxResult>, sent: string, allowed = async () => true) => {
    if (busy) return;
    setRunning("tx");
    setNotice(null);
    if (!(await allowed())) return setRunning(null);
    const result = await run();
    setRunning(null);
    setNotice(txNotice(result, sent));
    if (result.kind === "sent") onChanged();
  };

  const listPublicly = () => sendTx(() => sellName(auction.name, winner.amount), t("Sent. Once the next block confirms it, {name} can buy it.", { name: winner.bidder }), stillWins);

  const sign = async () => {
    if (busy || !viewer.address) return;
    setRunning("sign");
    setNotice(null);
    if (!(await stillWins())) return setRunning(null);
    const result = await signSaleFor({ auction, winner, seller: { address: viewer.address, publicKey: viewer.publicKey, name: viewer.name }, mailUid: mailUid() });
    setRunning(null);
    if (result.kind === "sent") {
      setSigned({ to: winner.bidder, amount: winner.amount, until: result.until });
      setNotice({ severity: "success", text: t("Signed and sent to {name}, with a Q-Mail.", { name: winner.bidder }) });
      sale.refresh();
    } else if (result.kind === "declined") setNotice({ severity: "info", text: t("You declined in Hub. Nothing was sent.") });
    else setNotice({ severity: "error", text: result.message });
  };

  const buySigned = async () => {
    if (busy || !viewer.address) return;
    setRunning("signed");
    setNotice(null);
    const result = await buySignedSale({
      auction,
      winner,
      buyerAddress: viewer.address,
      onStep: (next) => {
        if (mounted.current) setStep(next);
      },
      isAlive: () => mounted.current,
    });
    if (!mounted.current || result.kind === "stopped") return;
    setRunning(null);
    setStep(null);
    if (result.kind === "sent") setNotice({ severity: "success", text: t("Sent. {name} is yours once the next block confirms it.", { name: auction.name }) });
    else if (result.kind === "declined") setNotice({ severity: "info", text: t("You declined in Hub. {name} is on sale at your bid now: buy it here before anyone else does.", { name: auction.name }) });
    else setNotice({ severity: "error", text: result.listed ? `${result.message} ${t("It's on sale at your bid: buy it here.")}` : result.message });
    onChanged();
  };

  const buyLabel = waiting ? t("Waiting for the next block…") : t("Buy for {price}", { price: qort(winner.amount) });

  // The seller's two ways, under the text (two buttons beside it leave no room for it on a phone).
  const signButtons = (again: boolean) => (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
      <Button color="inherit" variant="outlined" disabled={busy || waiting} onClick={() => void sign()} sx={{ minHeight: 44 }}>
        {running === "sign" ? t("Signing…") : waiting ? t("Waiting for the next block…") : again ? t("Sign again") : t("Sign the sale")}
      </Button>
      <Button color="inherit" disabled={busy || waiting} onClick={() => void listPublicly()} sx={{ minHeight: 44 }}>
        {t("List publicly")}
      </Button>
    </Box>
  );

  let next: ReactNode;
  if (mine) {
    if (listed) next = <Alert severity="info">{t("Listed at {price} for {name}. You're paid when they buy it.", { price: qort(winner.amount), name: winner.bidder })}</Alert>;
    else if (sale.loading && !signed) next = <Alert severity="info">{t("Checking for a signed sale…")}</Alert>;
    else if (live && note) next = <Alert severity="info">{t("Signed for {name} at {price}. They have until {date} to buy it; you're paid when they do.", { name: winner.bidder, price: qort(winner.amount), date: whenOf(note.until) })}</Alert>;
    else if (forWinner)
      next = (
        <Alert severity="warning">
          {t("{name} didn't buy it in time. Sign the sale again, or list it publicly (anyone could buy it then, until they do).", { name: winner.bidder })}
          {signButtons(true)}
        </Alert>
      );
    else
      next = (
        <Alert severity="success">
          {t(
            "{name} won at {price}. Sign the sale for them: Q-Shop sends it to them privately, with a Q-Mail, and it's on sale only for the minute it takes them to buy it. Hub asks you to sign it, then to publish it. They then have 24 hours.",
            { name: winner.bidder, price: qort(winner.amount) }
          )}
          {signButtons(false)}
        </Alert>
      );
  } else if (listed && running !== "signed") {
    next = (
      <Alert
        severity="success"
        action={
          <Button variant="contained" disabled={busy || waiting} onClick={() => viewer.address && void sendTx(() => buyName(auction.name, viewer.address as string), t("Sent. {name} is yours once the next block confirms it.", { name: auction.name }))} sx={{ minHeight: 44 }}>
            {buyLabel}
          </Button>
        }
      >
        {t("You won. {name} has listed it at your bid: buy it now (anyone could buy it at this price meanwhile).", { name: seller })}
      </Alert>
    );
  } else if (live || running === "signed") {
    next = (
      <Alert severity="success">
        {note
          ? t(
              "You won. {name} has signed the sale over to you: buy it by {date}. Q-Shop puts it on sale with their signature, waits about a minute for the next block, then Hub asks you to buy it. Keep this open until it's done.",
              { name: seller, date: whenOf(note.until) }
            )
          : t("You won. Buying {name}: keep this open until it's done.", { name: auction.name })}
        <Box sx={{ mt: 1 }}>
          <Button variant="contained" disabled={busy || waiting} onClick={() => void buySigned()} sx={{ minHeight: 44 }}>
            {step ? tr(STEP_LABEL[step]) : buyLabel}
          </Button>
        </Box>
      </Alert>
    );
  } else if (sale.loading) {
    next = <Alert severity="success">{t("You won at {price}. Checking for {name}'s signed sale…", { price: qort(winner.amount), name: seller })}</Alert>;
  } else if (forWinner) {
    next = <Alert severity="success">{t("You won at {price}. {name}'s signed sale ran out. Waiting for them to sign it again or list it at your bid; then buy it here.", { price: qort(winner.amount), name: seller })}</Alert>;
  } else {
    next = <Alert severity="success">{t("You won at {price}. Waiting for {name} to sign the sale over to you; then buy it here.", { price: qort(winner.amount), name: seller })}</Alert>;
  }

  return (
    <>
      {next}
      {notice && (
        <Alert severity={notice.severity} role="status">
          {notice.text}
        </Alert>
      )}
    </>
  );
}
