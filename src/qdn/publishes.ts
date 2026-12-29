/**
 * The transaction behind something on QDN. A search row names it
 * (`latestSignature`, in Core since 6.1), and its publisher can't make up
 * what it says: the account that published it, and the block that has it.
 */
import { limiter } from "../utils/limiter";
import { within } from "../utils/within";
import type { QdnResourceSummary } from "./search";

export interface PublishTx {
  creatorAddress: string;
  /** Missing while no block has it. */
  blockHeight?: number;
  /** Missing when it was published without a title, description and tags. */
  metadataHash?: string;
}

/** Core's error for a transaction it doesn't have. */
const TRANSACTION_UNKNOWN = 311;

const known = new Map<string, Promise<PublishTx | null>>();
const queue = limiter(6);

/**
 * The transaction with that signature, asked for once when a block has it.
 * Null when the node doesn't have it (it drops one that no block took in a
 * day, while searches still list what it published); rejects when it can't
 * say.
 */
export function fetchPublishTx(signature: string): Promise<PublishTx | null> {
  let hit = known.get(signature);
  if (!hit) {
    hit = queue(async () => {
      const response = await fetch(`/transactions/signature/${encodeURIComponent(signature)}`);
      const tx = (await response.json()) as (PublishTx & { error?: unknown }) | null;
      if (tx?.error === TRANSACTION_UNKNOWN) return null;
      if (!response.ok || typeof tx?.creatorAddress !== "string") throw new Error(`The node couldn't give a transaction (${response.status})`);
      return tx;
    });
    known.set(signature, hit);
    const forget = () => known.delete(signature);
    hit.then((tx) => typeof tx?.blockHeight !== "number" && forget(), forget);
  }
  return hit;
}

type Metadata = NonNullable<QdnResourceSummary["metadata"]>;
type MetadataAnswer = Promise<Metadata | null | undefined>;

/** The node can ask others for metadata for twelve seconds; a read waits this long. */
const METADATA_WAIT_MS = 5_000;
/** The node looks for it again after a minute. */
const METADATA_AGAIN_MS = 60_000;
/**
 * Few at a time, as everything else the app asks for has to wait behind them,
 * and of what is published side by side (one auction's bids) fewer still, so
 * that the rest has a turn.
 */
const metadataQueue = limiter(3);
const lanes = new Map<string, ReturnType<typeof limiter>>();

/** The queue of everything with the same identifier up to its last part. */
function laneOf(identifier: string): ReturnType<typeof limiter> {
  const key = identifier.replace(/-[^-]*$/, "");
  const lane = lanes.get(key) ?? limiter(2);
  lanes.set(key, lane);
  return lane;
}

const asked = new Map<string, { answer: MetadataAnswer; answered: number }>();

/**
 * The metadata of a search row that came without it: null when it was
 * published with none, undefined while the node doesn't have it.
 */
export async function fetchMetadata(row: QdnResourceSummary): MetadataAnswer {
  const { service, name, identifier, latestSignature: signature } = row;
  if (!signature) return undefined;
  let hit = asked.get(signature);
  if (!hit || Date.now() > hit.answered + METADATA_AGAIN_MS) {
    const ask = async () => {
      const tx = await fetchPublishTx(signature);
      if (!tx) return undefined;
      if (!tx.metadataHash) return null;
      const response = await fetch(`/arbitrary/metadata/${[service, name, identifier].map(encodeURIComponent).join("/")}`);
      return response.ok ? ((await response.json()) as Metadata) : undefined;
    };
    const answer = laneOf(identifier)(() => metadataQueue(ask)).catch(() => undefined);
    // Not again while it is still being asked for.
    const entry = { answer, answered: Infinity };
    void answer.then(() => (entry.answered = Date.now()));
    asked.set(signature, (hit = entry));
  }
  return within(hit.answer, METADATA_WAIT_MS, undefined);
}

/** For tests. */
export function resetPublishCaches(): void {
  known.clear();
  asked.clear();
  lanes.clear();
}
