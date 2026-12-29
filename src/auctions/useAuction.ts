/**
 * An auction as its page shows it: the bids on QDN (auctions/bids.ts), the
 * result so far by the rules (auctions/rules.ts), and bids placed from here
 * that the node doesn't list yet.
 *
 * While it runs, the bids are read again every 30 s, and every 10 s from 5
 * minutes before its end to 3 minutes after it. Once it has ended they are
 * read until the result is final (auctions/confirm.ts): about ten minutes, as
 * a bid placed in the last seconds counts when a block has it by then. Only
 * while the tab is shown, backing off to 2 minutes while the node doesn't
 * answer. Before the auction starts, and once its result is final, they are
 * read once.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNow } from "../hooks/useNow";
import { fetchBids, type BidsRead } from "./bids";
import { canStillCount, CONFIRM_GRACE_MS, isSameBid } from "./confirm";
import { auctionState, type AuctionState, type AuctionTerms, type Bid } from "./rules";

export const POLL_MS = 30_000;
export const POLL_NEAR_END_MS = 10_000;
export const NEAR_END_MS = 5 * 60_000;
export const PAST_END_MS = 3 * 60_000;
const MAX_BACKOFF_MS = 120_000;

interface Loaded {
  key: string;
  /** The last bids read (null: none yet). */
  read: BidsRead | null;
  /** The last try failed; `read` is from before it. */
  failed: boolean;
}

/** The bids as the node has them right now. */
export interface LatestBids {
  state: AuctionState;
  /** Every bid was read (false over 1,000). */
  complete: boolean;
  /** How it stands can be told: every bid is known, and once it has ended nothing can change the result. */
  told: boolean;
}

export interface Auction {
  state: AuctionState;
  /**
   * What the page shows: `state` with this viewer's own bids that the node
   * doesn't list yet already in (Simon: "bids to show optimistically for the
   * buyer"). The result, a winner and paying go by `state` alone.
   */
  shown: AuctionState;
  /** The bids in `shown` still on their way. */
  pending: ReadonlySet<Bid>;
  now: number;
  status: "loading" | "ready" | "failed";
  /** It ended, and nothing can change who won (or that nobody did). */
  final: boolean;
  /** Who won, once that is final (null: nobody did, or it isn't). */
  winner: Bid | null;
  /** It ended just now: its last bids are still being checked. */
  settling: boolean;
  /** It ended a while ago, and the node still can't tell the result. */
  untold: boolean;
  /** Bids left out because no block had them in time. */
  late: number;
  /** Bids left out of a final result because the node never got their amounts. */
  unread: number;
  /** More bids than were read (over 1,000): no result can be told. */
  incomplete: boolean;
  /** Asking the node again failed, and it is tried again; what's shown may be behind. */
  stale: boolean;
  /** How many bids were read, counted or not (but for the `late` ones). */
  read: number;
  /** Bids published from here that the node doesn't list yet. */
  placed: Bid[];
  /** Reads the bids again past the cache: how it stands then, or null when the node didn't answer. */
  refresh: () => Promise<LatestBids | null>;
  /** A bid just published from here. */
  notePlaced: (bid: Bid) => void;
}

/** How the bids are read: a product's by default; a name auction passes its own (names/auctions.ts). */
export type BidReader = (options: { fresh?: boolean }) => Promise<BidsRead>;

/** How it stands by these bids. A final result has ended, whatever the time is on this device. */
export function standingBy(terms: AuctionTerms, read: Pick<BidsRead, "bids" | "final"> | null, now: number, seller: string): AuctionState {
  return auctionState(terms, read?.bids ?? [], read?.final ? Infinity : now, seller);
}

/** `id` tells the auction apart: a product's id, or a name auction's own key. */
export function useAuction(id: string, terms: AuctionTerms, seller: string, reader?: BidReader): Auction {
  const now = useNow(1000);
  const key = `${id}\n${seller}\n${JSON.stringify(terms)}`;
  const [loaded, setLoaded] = useState<Loaded>({ key, read: null, failed: false });
  // Another auction, or its terms changed: what was read before isn't about it.
  if (loaded.key !== key) setLoaded({ key, read: null, failed: false });
  const { read, failed } = loaded.key === key ? loaded : { read: null, failed: false };
  const [placed, setPlaced] = useState<Bid[]>([]);

  const readBids = useMemo<BidReader>(() => reader ?? ((options) => fetchBids(id, seller, terms, options)), [reader, id, seller, terms]);
  /** The bids read, or null when the node didn't answer. */
  const load = useCallback(
    (fresh: boolean): Promise<BidsRead | null> =>
      readBids({ fresh })
        .catch(() => null)
        .then((next) => {
          setLoaded((prev) => {
            if (prev.key !== key) return prev;
            if (!next) return { ...prev, failed: true };
            // One that asked the node later can have come in before this one.
            return prev.read && prev.read.nth > next.nth ? prev : { key, read: next, failed: false };
          });
          return next;
        }),
    [key, readBids]
  );

  // The first read may come from the session's cache (2 minutes); polls and refreshes don't.
  useEffect(() => {
    void load(false);
  }, [load]);

  const state = standingBy(terms, read, now, seller);
  const ended = state.phase === "ended";
  const incomplete = !!read && !read.complete;
  const final = ended && !!read?.final && read.complete;
  const checking = ended && !!read && !incomplete && !final;
  const untold = checking && now >= state.end + CONFIRM_GRACE_MS + PAST_END_MS;
  // Past 1,000 rows the result can't be trusted (bidding and paying stop): no polling either.
  const watching = state.phase === "upcoming" ? !read : !final && !incomplete;
  const fast = state.phase !== "upcoming" && now > state.end - NEAR_END_MS && now < state.end + PAST_END_MS;

  const lastRead = useRef(0);
  useEffect(() => {
    if (!watching) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reading = false;
    let failures = 0;
    let stopped = false;
    const every = fast ? POLL_NEAR_END_MS : POLL_MS;
    const clear = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    // One timer at a time: a read in flight schedules the next itself.
    const schedule = () => {
      clear();
      if (stopped || document.hidden) return;
      timer = setTimeout(tick, Math.min(MAX_BACKOFF_MS, every * 2 ** failures));
    };
    const tick = async () => {
      timer = undefined;
      reading = true;
      lastRead.current = Date.now();
      const read = await load(true);
      reading = false;
      failures = read ? 0 : failures + 1;
      schedule();
    };
    const onVisibility = () => {
      if (document.hidden) return clear();
      if (timer !== undefined || reading) return;
      // Back on the tab: read now if the last read is older than a poll, else wait for the next one.
      if (Date.now() - lastRead.current >= every) void tick();
      else schedule();
    };
    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      clear();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [watching, fast, load]);

  const refresh = useCallback(async (): Promise<LatestBids | null> => {
    lastRead.current = Date.now();
    const latest = await load(true);
    if (!latest) return null;
    const state = standingBy(terms, latest, Date.now(), seller);
    return { state, complete: latest.complete, told: latest.complete && (state.phase === "ended" ? latest.final : latest.unread.length === 0) };
  }, [load, terms, seller]);

  const notePlaced = useCallback((bid: Bid) => setPlaced((prev) => [...prev.filter((b) => !isSameBid(b, bid)), bid]), []);

  // Until the node lists them, or no block can have them in time any more.
  const listed = read ? [...read.bids, ...read.late] : [];
  const onTheirWay = placed.filter((p) => !listed.some((b) => isSameBid(b, p)) && canStillCount(p, read?.upTo ?? null));
  const shown = onTheirWay.length > 0 && state.phase === "live" ? auctionState(terms, [...(read?.bids ?? []), ...onTheirWay], now, seller) : state;
  return {
    state,
    shown,
    pending: new Set(onTheirWay),
    now,
    status: read ? "ready" : failed ? "failed" : "loading",
    final,
    winner: final ? state.winner : null,
    settling: checking && !untold,
    untold,
    late: read?.late.length ?? 0,
    unread: final ? read.unread.length : 0,
    incomplete,
    stale: failed && !!read && watching,
    read: read?.bids.length ?? 0,
    placed: onTheirWay,
    refresh,
    notePlaced,
  };
}
