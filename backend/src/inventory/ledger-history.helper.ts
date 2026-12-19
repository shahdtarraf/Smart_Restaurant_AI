export interface NormalizedAsOfBoundary {
  /** Whether the query should use PostgreSQL clock_timestamp() directly */
  useServerNow: boolean;
  /** ISO-8601 timestamp string passed to PostgreSQL $1::timestamptz when !useServerNow */
  sqlBoundaryIso: string | null;
  /** True for date-only queries (uses < nextDay 00:00:00.000000Z); false for exact timestamps (uses <=) */
  isExclusiveUpperBound: boolean;
  /** Canonical display timestamp returned in HistoricalInventoryBalancesDto.asOfTimestamp */
  displayAsOfIso: string;
}

export interface LedgerChainNode {
  id: string;
  onHandBefore: number;
  onHandAfter: number;
  reservedBefore: number;
  reservedAfter: number;
  /** Optional PostgreSQL physical tuple location `(block,offset)` used only as deterministic tie-breaker */
  ctid?: string | null;
}

export interface LedgerBalanceState {
  onHand: number;
  reserved: number;
}

function roundTo3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

function stateKey(onHand: number, reserved: number): string {
  return `${roundTo3(onHand).toFixed(3)}|${roundTo3(reserved).toFixed(3)}`;
}

function parseCtidTuple(ctid?: string | null): [number, number] {
  if (!ctid) return [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  const match = /^\((\d+),(\d+)\)$/.exec(ctid.trim());
  if (!match) return [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  return [Number(match[1]), Number(match[2])];
}

function compareCtidThenId(a: LedgerChainNode, b: LedgerChainNode): number {
  const [aBlock, aOff] = parseCtidTuple(a.ctid);
  const [bBlock, bOff] = parseCtidTuple(b.ctid);
  if (aBlock !== bBlock) return aBlock - bBlock;
  if (aOff !== bOff) return aOff - bOff;
  return a.id.localeCompare(b.id);
}

/**
 * Computes the next UTC calendar date (`YYYY-MM-DD`) safely across month/year/leap-year boundaries.
 */
export function nextUtcDateString(isoDateOnly: string): string {
  const [yearStr, monthStr, dayStr] = isoDateOnly.split('-');
  const dt = new Date(
    Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr) + 1),
  );
  return dt.toISOString().slice(0, 10);
}

/**
 * Normalizes `asOf` query boundaries with exact microsecond semantics:
 * - Omitted -> uses PostgreSQL `clock_timestamp()` (no app/DB clock skew).
 * - Date-only (`YYYY-MM-DD`) -> half-open exclusive upper bound `< nextDayT00:00:00.000000Z`
 *   so all 999,999 microseconds of that day are included with zero leakage into the next day.
 * - Full ISO-8601 timestamp -> exact inclusive upper bound `<= rawAsOf::timestamptz`
 *   preserving microsecond precision verbatim without artificial `.999` inflation.
 */
export function normalizeAsOfBoundary(
  rawAsOf?: string,
): NormalizedAsOfBoundary {
  const trimmed = rawAsOf?.trim();
  if (!trimmed) {
    return {
      useServerNow: true,
      sqlBoundaryIso: null,
      isExclusiveUpperBound: false,
      displayAsOfIso: new Date().toISOString(),
    };
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const nextDay = nextUtcDateString(trimmed);
    return {
      useServerNow: false,
      sqlBoundaryIso: `${nextDay}T00:00:00.000000Z`,
      isExclusiveUpperBound: true,
      displayAsOfIso: `${trimmed}T23:59:59.999999Z`,
    };
  }

  // Exact timestamp: preserve sub-millisecond microseconds verbatim for PostgreSQL
  const parsed = new Date(trimmed);
  const canonicalDisplay = Number.isNaN(parsed.getTime())
    ? trimmed
    : /\.\d{4,6}(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
      ? trimmed
      : parsed.toISOString();

  return {
    useServerNow: false,
    sqlBoundaryIso: trimmed,
    isExclusiveUpperBound: false,
    displayAsOfIso: canonicalDisplay,
  };
}

/**
 * Deterministically reconstructs true chronological execution order (`earliest -> latest`)
 * for ledger transactions of the same ingredient that share an identical `created_at` timestamp.
 *
 * Uses the mathematical running-balance transition graph:
 *   `(on_hand_before, reserved_before) -> (on_hand_after, reserved_after)`
 * via Hierholzer's Eulerian trail traversal, anchored on the strictly earlier balance state
 * when known, with physical append order (`ctid`) as deterministic secondary tie-breaker.
 */
export function orderSameTimestampMovementsChronologically<
  T extends LedgerChainNode,
>(rows: readonly T[], anchorState?: LedgerBalanceState | null): T[] {
  if (rows.length <= 1) return [...rows];

  interface Edge {
    idx: number;
    node: T;
    from: string;
    to: string;
  }

  const edges: Edge[] = rows.map((node, idx) => ({
    idx,
    node,
    from: stateKey(node.onHandBefore, node.reservedBefore),
    to: stateKey(node.onHandAfter, node.reservedAfter),
  }));

  const adj = new Map<string, Edge[]>();
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();

  for (const edge of edges) {
    const list = adj.get(edge.from) ?? [];
    list.push(edge);
    adj.set(edge.from, list);
    outDegree.set(edge.from, (outDegree.get(edge.from) ?? 0) + 1);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  // Deterministic ordering among parallel edges from the same state
  for (const list of adj.values()) {
    list.sort((a, b) => compareCtidThenId(a.node, b.node));
  }

  // Determine the true chain start state
  let startKey: string | null = null;
  if (anchorState) {
    const candidate = stateKey(anchorState.onHand, anchorState.reserved);
    if ((adj.get(candidate)?.length ?? 0) > 0) {
      startKey = candidate;
    }
  }

  if (!startKey) {
    // Look for Eulerian path start: outDegree > inDegree
    const starts: string[] = [];
    for (const [k, outDeg] of outDegree.entries()) {
      const inDeg = inDegree.get(k) ?? 0;
      if (outDeg > inDeg) {
        starts.push(k);
      }
    }
    if (starts.length === 1) {
      startKey = starts[0];
    } else if (starts.length > 1) {
      starts.sort((ka, kb) => {
        const ea = adj.get(ka)![0].node;
        const eb = adj.get(kb)![0].node;
        return compareCtidThenId(ea, eb);
      });
      startKey = starts[0];
    }
  }

  if (!startKey) {
    // Pure cycle with no external anchor: start at earliest physical insertion (`ctid`)
    const sortedByCtid = [...edges].sort((a, b) =>
      compareCtidThenId(a.node, b.node),
    );
    startKey = sortedByCtid[0].from;
  }

  // Hierholzer's algorithm for directed Eulerian trail
  const used = new Set<number>();
  const cursor = new Map<string, number>();
  const vertexStack: string[] = [startKey];
  const edgeStack: Array<Edge | null> = [null];
  const reversedTrail: Edge[] = [];

  while (vertexStack.length > 0) {
    const current = vertexStack[vertexStack.length - 1];
    const outgoing = adj.get(current) ?? [];
    let pos = cursor.get(current) ?? 0;

    while (pos < outgoing.length && used.has(outgoing[pos].idx)) {
      pos += 1;
    }
    cursor.set(current, pos);

    if (pos < outgoing.length) {
      const nextEdge = outgoing[pos];
      cursor.set(current, pos + 1);
      used.add(nextEdge.idx);
      vertexStack.push(nextEdge.to);
      edgeStack.push(nextEdge);
    } else {
      vertexStack.pop();
      const poppedEdge = edgeStack.pop();
      if (poppedEdge) {
        reversedTrail.push(poppedEdge);
      }
    }
  }

  const ordered = reversedTrail.reverse().map((e) => e.node);

  // Append any disconnected residual edges (defensive fallback)
  if (ordered.length < rows.length) {
    const remaining = edges
      .filter((e) => !used.has(e.idx))
      .sort((a, b) => compareCtidThenId(a.node, b.node))
      .map((e) => e.node);
    ordered.push(...remaining);
  }

  return ordered;
}
