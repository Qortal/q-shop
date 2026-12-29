/**
 * A made-up chain for tests: what the node says of its blocks, and of the
 * transactions behind QDN's search rows (their `latestSignature`). A block's
 * height is its time here, so there is nothing else to keep.
 */
export interface ChainTx {
  creatorAddress: string;
  /** Missing while no block has it. */
  blockHeight?: number;
  /** Missing when it was published without a title and description. */
  metadataHash?: string;
}

const answered = (status: number, body: unknown) => ({ ok: status === 200, status, json: async () => body, text: async () => JSON.stringify(body) });

export function makeChain(last = Date.now()) {
  const chain = {
    /** When the node's last block was made (null: it doesn't answer). */
    last: last as number | null,
    txs: new Map<string, ChainTx>(),
    /** The transactions the node says it can't give. */
    away: new Set<string>(),
    /** Those it never answers for. */
    silent: new Set<string>(),
    /** A publish by `name` that a block had at `block` (null: none has it): its signature. */
    publish(name: string, identifier: string, block: number | null, tx: Partial<ChainTx> = {}): string {
      const signature = `${name}/${identifier}`;
      chain.txs.set(signature, { creatorAddress: `Q${name}`, metadataHash: "hash", ...(block !== null && { blockHeight: block }), ...tx });
      return signature;
    },
    /** The node's answer, or null when it isn't asked about the chain. */
    answer(url: string) {
      const { pathname } = new URL(url, "http://node");
      if (pathname === "/blocks/last") return chain.last === null ? answered(503, null) : answered(200, { timestamp: chain.last });
      const [, height] = /^\/blocks\/byheight\/(\d+)$/.exec(pathname) ?? [];
      if (height) return answered(200, { height: Number(height), timestamp: Number(height) });
      const [, signature] = /^\/transactions\/signature\/(.+)$/.exec(pathname) ?? [];
      if (!signature) return null;
      const tx = chain.txs.get(decodeURIComponent(signature));
      if (chain.silent.has(decodeURIComponent(signature))) return new Promise<never>(() => undefined);
      if (chain.away.has(decodeURIComponent(signature))) return answered(503, null);
      return tx ? answered(200, tx) : answered(404, { error: 311, message: "transaction unknown" });
    },
  };
  return chain;
}

export type Chain = ReturnType<typeof makeChain>;
