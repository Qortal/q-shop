/**
 * Publishes the seller's catalogues and product index and shows what landed
 * (it replaces the original's MultiplePublish dialog). Deletes go through it
 * too (`verb="delete"`, `order="given"`: seller/deletes.ts).
 *
 * - Up to 20 resources go in one PUBLISH_MULTIPLE_QDN_RESOURCES, exactly as
 *   the original sent them, with Hub's 30-minute budget.
 * - More go in batches of 20 (qdn/publishBatches.ts): before each batch the
 *   node is asked whether the seller's account has room (Core refuses a 26th
 *   unconfirmed transaction), and the product index goes last, in a batch of
 *   its own, only once every catalogue it names is on QDN (retries too).
 * - When Hub names resources that failed, only those are retried. A decline
 *   is quiet. A timeout is not a failure: Hub keeps going, so QDN is checked
 *   (the content, not only the identifier, since catalogues and the index
 *   replace older versions) before anything is offered again, because every
 *   retry costs a fee.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  LinearProgress,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Typography,
  CircularProgress,
} from "@mui/material";
import CheckCircleOutlinedIcon from "@mui/icons-material/CheckCircleOutlined";
import ErrorOutlineOutlinedIcon from "@mui/icons-material/ErrorOutlineOutlined";
import HelpOutlineOutlinedIcon from "@mui/icons-material/HelpOutlineOutlined";
import ReportProblemOutlinedIcon from "@mui/icons-material/ReportProblemOutlined";
import ScheduleOutlinedIcon from "@mui/icons-material/ScheduleOutlined";
import { ResponsiveDialog } from "../components/common/mobile";
import { errorMessage, isHubDecline, isHubTimeout } from "../qdn/hubErrors";
import { base64ToJson, type PublishResource } from "../qdn/payloads";
import { QdnDeletedError, QdnFetchError, fetchQdnJson, isTombstone, mapWithConcurrency } from "../qdn/search";
import {
  MAX_UNCONFIRMED_PER_ACCOUNT,
  RESOURCES_PER_BATCH,
  batchesWithIndexLast,
  formatQort,
  isProductIndex,
  publishUnitFee,
  roomTiming,
  splitPublishBatches,
  waitForRoom,
} from "../qdn/publishBatches";
import { PUBLISH_TIMEOUT_MS } from "../money/checkout";
import { msg, t, tn, tr } from "../i18n/i18n";
import { num } from "../i18n/format";

type RowState = "queued" | "waiting" | "checking" | "done" | "failed" | "missing" | "unknown";
/** "ready": a publish in batches waits for Start; "room": waiting for the network between batches. */
type Phase = "ready" | "room" | "publishing" | "checking" | "settled";

type Verb = "publish" | "delete";

const STATE_TEXT: Record<Verb, Record<RowState, string>> = {
  publish: {
    queued: msg("Not sent yet"),
    waiting: msg("Publishing"),
    checking: msg("Checking QDN"),
    done: msg("Published"),
    failed: msg("Failed"),
    missing: msg("Not on QDN yet"),
    unknown: msg("Not confirmed"),
  },
  delete: {
    queued: msg("Not sent yet"),
    waiting: msg("Sending"),
    checking: msg("Checking QDN"),
    done: msg("Done"),
    failed: msg("Failed"),
    missing: msg("Not on QDN yet"),
    unknown: msg("Not confirmed"),
  },
};

/** The words that differ between a publish and a delete, shown with tr(). */
const WORDS: Record<
  Verb,
  {
    doing: string;
    notConfirmed: string;
    failed: string;
    paused: string;
    incomplete: string;
    start: string;
    failedParts: string;
    unchecked: string;
    sends: string;
    checking: string;
    listLast: string;
  }
> = {
  publish: {
    doing: msg("Publishing"),
    notConfirmed: msg("Publish not confirmed"),
    failed: msg("Publish failed"),
    paused: msg("Publish paused"),
    incomplete: msg("Publish incomplete"),
    start: msg("Start publishing"),
    failedParts: msg("Some parts were not published."),
    unchecked: msg("Could not check QDN. Hub may still be publishing, so check again before you publish again."),
    sends: msg("Hub asks you to confirm, then publishes."),
    checking: msg("Checking QDN for what was published…"),
    listLast: msg("Your product list goes last, once every product is on QDN."),
  },
  delete: {
    doing: msg("Deleting"),
    notConfirmed: msg("Delete not confirmed"),
    failed: msg("Delete failed"),
    paused: msg("Delete paused"),
    incomplete: msg("Delete incomplete"),
    start: msg("Start deleting"),
    failedParts: msg("Some parts didn't go through."),
    unchecked: msg("Could not check QDN. Hub may still be publishing, so check again before you try again."),
    sends: msg("Hub asks you to confirm, then sends the delete."),
    checking: msg("Checking QDN for what went through…"),
    listLast: msg("Your product list goes last, once every catalogue is updated."),
  },
};

/** What a publish can send, and the title while it does. */
const PUBLISHING = {
  products: msg("Publishing products"),
  collections: msg("Publishing collections"),
  prices: msg("Publishing prices"),
  "your shop's order": msg("Publishing your shop's order"),
};

/** Batches of `perBatch`, in the order given. */
function batchesInOrder<T>(resources: T[], perBatch = RESOURCES_PER_BATCH): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < resources.length; i += perBatch) parts.push(resources.slice(i, i + perBatch));
  return parts;
}

/** After this long without an answer from Hub, "Stop waiting" checks QDN instead. */
export const STOP_WAITING_AFTER_MS = 60_000;

/** The same JSON, whatever the key order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** The resource a publish sends is a tombstone (a delete, qdn/payloads.ts). */
function sendsTombstone(resource: PublishResource): boolean {
  try {
    return isTombstone(base64ToJson(resource.data64));
  } catch {
    return false;
  }
}

/**
 * Is exactly this resource on QDN? "done" when the node serves the content
 * this publish sent (for a delete, a tombstone or the delete marker),
 * "missing" when it serves something else or nothing, "unknown" when the
 * node can't be asked.
 */
export async function checkOnQdn(resource: PublishResource): Promise<"done" | "missing" | "unknown"> {
  const deleting = sendsTombstone(resource);
  try {
    const body = await fetchQdnJson(resource.service, resource.name, resource.identifier, { fresh: true });
    if (deleting) return "missing";
    return canonical(body) === canonical(base64ToJson(resource.data64)) ? "done" : "missing";
  } catch (error) {
    if (error instanceof QdnDeletedError) return deleting ? "done" : "missing";
    return error instanceof QdnFetchError ? "missing" : "unknown";
  }
}

function StateIcon({ state, verb }: { state: RowState; verb: Verb }) {
  const title = tr(STATE_TEXT[verb][state]);
  if (state === "done") return <CheckCircleOutlinedIcon sx={{ color: "success.main" }} titleAccess={title} />;
  if (state === "failed") return <ErrorOutlineOutlinedIcon sx={{ color: "error.main" }} titleAccess={title} />;
  if (state === "missing") return <ReportProblemOutlinedIcon sx={{ color: "warning.main" }} titleAccess={title} />;
  if (state === "unknown") return <HelpOutlineOutlinedIcon sx={{ color: "text.secondary" }} titleAccess={title} />;
  if (state === "queued") return <ScheduleOutlinedIcon sx={{ color: "text.secondary" }} titleAccess={title} />;
  return <CircularProgress size={20} aria-label={title} />;
}

export interface PublishProductsDialogProps {
  open: boolean;
  /** The catalogues, then the product index, as buildProductPublish returns them; or a delete's, in order. */
  resources: PublishResource[];
  /** A readable name per identifier ("Catalogue · 10 products", "Product list"). */
  labels: Record<string, string>;
  /** The seller's public key, for the room check between batches. */
  publicKey?: string;
  /** Everything is on QDN. */
  onDone: () => void;
  /** Closed before everything was on QDN (declined, cancelled, or closed after a failure). */
  onClose: (published: string[]) => void;
  /**
   * "index-last" (a product publish): the catalogues in batches, then the
   * product index on its own once every catalogue is on QDN. "given": in the
   * order given (a delete sends the shop or the product index first).
   */
  order?: "index-last" | "given";
  /** A delete's words ("Deleting", "Delete failed", "Start deleting"). */
  verb?: Verb;
  /** Under a result that isn't complete: what the shop shows meanwhile. */
  settledNote?: string;
  /** What a publish sends, for its title ("Publishing products"): the key itself, never translated. */
  what?: keyof typeof PUBLISHING;
}

export function PublishProductsDialog({
  open,
  resources,
  labels,
  publicKey,
  onDone,
  onClose,
  order = "index-last",
  verb = "publish",
  settledNote = t("Your shop shows the changes once its product list is published. Until then your drafts stay under Publish changes."),
  what = "products",
}: PublishProductsDialogProps) {
  const batched = resources.length > RESOURCES_PER_BATCH;
  const indexLast = order === "index-last";
  const words = WORDS[verb];
  const plan = useMemo(() => (indexLast ? splitPublishBatches(resources) : batchesInOrder(resources)), [indexLast, resources]);
  const [phase, setPhase] = useState<Phase>(batched ? "ready" : "publishing");
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const rowsRef = useRef(rows);
  const [batch, setBatch] = useState({ index: 0, count: plan.length });
  const [unconfirmed, setUnconfirmed] = useState<number | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [unitFee, setUnitFee] = useState<number | null>(null);
  // Requests to Hub so far, and the one that has waited a minute without an answer.
  const [round, setRound] = useState(0);
  const [slowRound, setSlowRound] = useState(0);
  const alive = useRef(true);
  const finished = useRef(false);
  const started = useRef(false);
  // Each run through the batches is numbered: Pause, Stop waiting and Close end the one before.
  const sequence = useRef(0);
  // Each request to Hub is numbered; Stop waiting detaches the current one.
  const attempt = useRef(0);
  const detached = useRef(0);
  const inFlight = useRef<PublishResource[]>([]);
  const roomWait = useRef<AbortController | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      roomWait.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!batched) return;
    let active = true;
    void publishUnitFee().then((fee) => {
      if (active) setUnitFee(fee);
    });
    return () => {
      active = false;
    };
  }, [batched]);

  // Hub has no cancel for a publish; after a minute, offer to check QDN instead of waiting.
  useEffect(() => {
    if (phase !== "publishing") return;
    const timer = window.setTimeout(() => setSlowRound(round), STOP_WAITING_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [phase, round]);
  const slow = phase === "publishing" && round > 0 && slowRound === round;

  const mark = useCallback((ids: string[], state: RowState) => {
    if (ids.length === 0) return;
    const next = { ...rowsRef.current };
    for (const id of ids) next[id] = state;
    rowsRef.current = next;
    if (alive.current) setRows(next);
  }, []);

  const publishedIds = useCallback(
    () => resources.filter((r) => rowsRef.current[r.identifier] === "done").map((r) => r.identifier),
    [resources]
  );
  const allDone = useCallback(() => resources.every((r) => rowsRef.current[r.identifier] === "done"), [resources]);

  const finish = useCallback(() => {
    if (finished.current || !alive.current) return;
    finished.current = true;
    onDone();
  }, [onDone]);

  const verify = useCallback(
    async (list: PublishResource[]) => {
      const ids = list.map((r) => r.identifier);
      setPhase("checking");
      mark(ids, "checking");
      const results = await mapWithConcurrency(list, 4, checkOnQdn);
      if (!alive.current) return;
      list.forEach((r, i) => {
        if (rowsRef.current[r.identifier] === "checking") mark([r.identifier], results[i]);
      });
      if (allDone()) finish();
      else setPhase("settled");
    },
    [mark, allDone, finish]
  );

  /** One request to Hub for one batch. */
  const run = useCallback(
    async (part: PublishResource[]): Promise<"next" | "stop"> => {
      const ids = part.map((r) => r.identifier);
      const n = ++attempt.current;
      setRound(n);
      inFlight.current = part;
      mark(ids, "waiting");
      setPhase("publishing");
      setErrorText(null);
      const notDone = () => ids.filter((id) => rowsRef.current[id] !== "done");
      try {
        await qortalRequestWithTimeout({ action: "PUBLISH_MULTIPLE_QDN_RESOURCES", resources: part }, PUBLISH_TIMEOUT_MS);
      } catch (error: any) {
        if (!alive.current || detached.current === n) return "stop";
        if (isHubDecline(error)) {
          mark(notDone(), "queued");
          if (publishedIds().length === 0) onClose([]);
          else setPhase("settled");
          return "stop";
        }
        const unsuccessful: string[] = (error?.error?.unsuccessfulPublishes || [])
          .map((item: { identifier?: string }) => item?.identifier)
          .filter((id: unknown): id is string => typeof id === "string" && ids.includes(id));
        if (unsuccessful.length > 0) {
          mark(
            ids.filter((id) => !unsuccessful.includes(id)),
            "done"
          );
          mark(unsuccessful, "failed");
          if (allDone()) finish();
          // Nothing of the batch landed: the next ones would fare the same.
          if (ids.every((id) => unsuccessful.includes(id))) {
            setPhase("settled");
            return "stop";
          }
          return "next";
        }
        if (isHubTimeout(error)) {
          await verify(part.filter((r) => rowsRef.current[r.identifier] !== "done"));
          return "stop";
        }
        // Hub's checks before it publishes anything (name, balance, space): nothing of this batch is on QDN.
        mark(notDone(), "failed");
        setErrorText(errorMessage(error, t("Publishing failed")));
        setPhase("settled");
        return "stop";
      }
      if (!alive.current) return "stop";
      mark(ids, "done");
      // A late answer after Stop waiting still counts.
      if (detached.current === n) {
        if (allDone()) finish();
        return "stop";
      }
      return "next";
    },
    [mark, publishedIds, onClose, allDone, finish, verify]
  );

  const runAll = useCallback(
    async (list: PublishResource[]) => {
      const mine = ++sequence.current;
      const current = () => alive.current && sequence.current === mine;
      // Batched, the index is always a batch of its own, retries included, so
      // the check below covers every catalogue. A delete goes in the order given.
      const parts = !batched ? [list] : indexLast ? batchesWithIndexLast(list) : batchesInOrder(list);
      mark(
        list.map((r) => r.identifier),
        "queued"
      );
      setErrorText(null);
      for (let i = 0; i < parts.length; i++) {
        if (!current()) return;
        let part = parts[i];
        // The index names every catalogue: it goes only once they are all on QDN.
        if (batched && indexLast && part.some(isProductIndex)) {
          const here = new Set(part.map((r) => r.identifier));
          const left = resources.some(
            (r) => !isProductIndex(r) && !here.has(r.identifier) && rowsRef.current[r.identifier] !== "done"
          );
          if (left) part = part.filter((r) => !isProductIndex(r));
          if (part.length === 0) continue;
        }
        setBatch({ index: i, count: parts.length });
        // A delete always waits for room, however small: Hub carries on past a refused part, and a
        // product list landing without its catalogues would leave deleted products orderable.
        if ((batched || verb === "delete") && publicKey) {
          setUnconfirmed(null);
          setPhase("room");
          const controller = new AbortController();
          roomWait.current = controller;
          await waitForRoom(publicKey, part.length, {
            signal: controller.signal,
            onWaiting: (count) => {
              if (current()) setUnconfirmed(count);
            },
            unknownWaitMs: i > 0 ? roomTiming.unknownMs : 0,
          });
          if (roomWait.current === controller) roomWait.current = null;
          if (controller.signal.aborted || !current()) return;
        }
        if ((await run(part)) === "stop") return;
      }
      if (!current()) return;
      if (allDone()) finish();
      else setPhase("settled");
    },
    [batched, indexLast, verb, mark, resources, publicKey, run, allDone, finish]
  );

  useEffect(() => {
    if (started.current || batched || resources.length === 0) return;
    started.current = true;
    void runAll(resources);
  }, [batched, resources, runAll]);

  const stateOf = (id: string): RowState => rows[id] ?? "queued";
  const count = (state: RowState) => resources.filter((r) => stateOf(r.identifier) === state).length;
  const total = resources.length;
  const doneCount = count("done");
  const failedCount = count("failed");
  const missingCount = count("missing");
  const unknownCount = count("unknown");
  const queuedCount = count("queued");
  const retryable = resources.filter((r) => ["failed", "missing", "queued"].includes(stateOf(r.identifier)));
  const uncertain = resources.filter((r) => ["missing", "unknown"].includes(stateOf(r.identifier)));
  const settled = phase === "settled";

  const close = () => {
    sequence.current += 1;
    roomWait.current?.abort();
    onClose(publishedIds());
  };
  const pause = () => {
    sequence.current += 1;
    roomWait.current?.abort();
    setPhase("settled");
  };
  const stopWaiting = () => {
    detached.current = attempt.current;
    sequence.current += 1;
    void verify(inFlight.current.filter((r) => rowsRef.current[r.identifier] !== "done"));
  };
  const start = () => {
    started.current = true;
    void runAll(resources);
  };

  const title =
    phase === "ready"
      ? verb === "delete"
        ? tn(plan.length, "Delete in {n} batch", "Delete in {n} batches")
        : tn(plan.length, "Publish in {n} batch", "Publish in {n} batches")
      : phase === "room"
        ? t("Waiting for the network")
        : phase === "publishing"
          ? batched
            ? verb === "delete"
              ? t("Deleting batch {number} of {total}", { number: num(batch.index + 1), total: num(batch.count) })
              : t("Publishing batch {number} of {total}", { number: num(batch.index + 1), total: num(batch.count) })
            : verb === "delete"
              ? t("Deleting")
              : tr(PUBLISHING[what])
          : phase === "checking"
            ? t("Checking QDN")
            : unknownCount > 0
              ? tr(words.notConfirmed)
              : failedCount === total
                ? tr(words.failed)
                : queuedCount > 0 && failedCount === 0 && missingCount === 0
                  ? tr(words.paused)
                  : tr(words.incomplete);

  const counts = { done: num(doneCount), total: num(total) };
  const progress = verb === "delete" ? t("{done} of {total} done.", counts) : t("{done} of {total} published.", counts);

  return (
    <ResponsiveDialog
      open={open}
      // While Hub publishes, the title bar's X (phone: Back) stops waiting and checks QDN; Hub carries on.
      onClose={phase === "publishing" ? stopWaiting : phase === "room" ? pause : phase === "checking" ? () => {} : close}
      title={title}
      maxWidth="sm"
      dismissible={false}
      // Checking QDN after a timeout must finish before anything else is offered.
      busy={phase === "checking"}
      actions={
        phase === "ready" ? (
          <>
            <Button color="inherit" onClick={close}>
              {t("Cancel")}
            </Button>
            <Button variant="contained" onClick={start}>
              {tr(words.start)}
            </Button>
          </>
        ) : phase === "room" ? (
          <Button color="inherit" onClick={pause}>
            {t("Pause")}
          </Button>
        ) : settled ? (
          <>
            <Button color="inherit" onClick={close}>
              {t("Close")}
            </Button>
            {uncertain.length > 0 && (
              <Button variant="outlined" onClick={() => void verify(uncertain)}>
                {t("Check again")}
              </Button>
            )}
            {retryable.length > 0 && (
              <Button variant="contained" onClick={() => void runAll(retryable)}>
                {failedCount > 0 ? t("Retry failed") : missingCount > 0 ? t("Retry missing") : t("Continue")}
              </Button>
            )}
          </>
        ) : phase === "publishing" && slow ? (
          <Button color="inherit" onClick={stopWaiting}>
            {t("Stop waiting")}
          </Button>
        ) : undefined
      }
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {phase === "ready" ? (
          <>
            <Typography>
              {unitFee
                ? tn(total, "{n} publish in {batches} batches of up to {max}, {fee} in fees.", "{n} publishes in {batches} batches of up to {max}, {fee} in fees.", {
                    batches: num(plan.length),
                    max: RESOURCES_PER_BATCH,
                    fee: formatQort(unitFee * total),
                  })
                : tn(total, "{n} publish in {batches} batches of up to {max}.", "{n} publishes in {batches} batches of up to {max}.", { batches: num(plan.length), max: RESOURCES_PER_BATCH })}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t(
                "Qortal takes at most {max} unconfirmed publishes per account, so each batch waits for the network to confirm the one before; a block comes about once a minute. Hub asks you to confirm each batch.",
                { max: MAX_UNCONFIRMED_PER_ACCOUNT }
              )}
              {indexLast ? ` ${tr(words.listLast)}` : ""} {t("Keep this tab open until it finishes.")}
            </Typography>
          </>
        ) : phase === "room" ? (
          <Box>
            <LinearProgress aria-label={t("Waiting for the network")} />
            <Typography sx={{ mt: 1.5 }}>
              {batch.index === 0
                ? t("Your account has publishes waiting for a block. Qortal takes at most {max} per account, so the first batch goes once they are confirmed.", { max: MAX_UNCONFIRMED_PER_ACCOUNT })
                : t("Batch {number} of {total} is sent. The next goes once the network has confirmed it, about a minute.", { number: num(batch.index), total: num(batch.count) })}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              {unconfirmed !== null ? `${tn(unconfirmed, "{n} still unconfirmed.", "{n} still unconfirmed.")} ` : ""}
              {progress}
            </Typography>
          </Box>
        ) : phase === "publishing" ? (
          <Box>
            <LinearProgress aria-label={tr(words.doing)} />
            <Typography sx={{ mt: 1.5 }}>
              {tr(words.sends)} {t("Keep this tab open.")} {batched ? progress : ""}
            </Typography>
            {slow && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                {t("Hub hasn't answered yet. Stop waiting checks QDN for what has landed; Hub keeps publishing either way.")}
              </Typography>
            )}
          </Box>
        ) : phase === "checking" ? (
          <Box>
            <LinearProgress aria-label={t("Checking QDN")} />
            <Typography sx={{ mt: 1.5 }}>{tr(words.checking)}</Typography>
          </Box>
        ) : (
          <Box>
            <LinearProgress variant="determinate" value={total ? (doneCount / total) * 100 : 0} aria-label={verb === "delete" ? t("Done") : t("Published")} />
            <Typography sx={{ mt: 1.5, fontWeight: 600 }}>
              {verb === "delete" ? t("{done} of {total} done", counts) : t("{done} of {total} published", counts)}
            </Typography>
          </Box>
        )}

        {errorText && <Alert severity="error">{errorText}</Alert>}
        {settled && failedCount > 0 && (
          <Alert severity="warning">
            {tr(words.failedParts)} {t("Retry sends only those; if it keeps failing, wait a minute and try again.")}
          </Alert>
        )}
        {settled && queuedCount > 0 && failedCount === 0 && (
          <Alert severity="info">
            {tn(queuedCount, "{n} part hasn't been sent yet. Continue sends it.", "{n} parts haven't been sent yet. Continue sends them.")}
          </Alert>
        )}
        {settled && missingCount > 0 && (
          <Alert severity="warning">
            {t("Some parts are not on QDN yet. Hub may still be publishing them, so check again before you retry: each retry costs a new fee.")}
          </Alert>
        )}
        {settled && unknownCount > 0 && (
          <Alert severity="warning">{tr(words.unchecked)}</Alert>
        )}
        {settled && settledNote && (
          <Typography variant="body2" color="text.secondary">
            {settledNote}
          </Typography>
        )}

        <List dense disablePadding aria-label={verb === "delete" ? t("What is sent") : t("What is published")}>
          {resources.map((r) => {
            const state = stateOf(r.identifier);
            return (
              <ListItem key={r.identifier} divider sx={{ minHeight: 48, px: 0 }}>
                <ListItemText primary={labels[r.identifier] ?? r.identifier} secondary={tr(STATE_TEXT[verb][state])} />
                <ListItemIcon sx={{ minWidth: 0, ml: 1 }}>
                  <StateIcon state={state} verb={verb} />
                </ListItemIcon>
              </ListItem>
            );
          })}
        </List>
      </Box>
    </ResponsiveDialog>
  );
}
