import { BURST_INDEX_VERSION, BURST_DURATIONS, normalizeBurstPlayerName, type BurstRecord } from './burstLeaderboard';

export interface ImportSource { sessionId: string; signature: string; }
export interface ImportStep { source: ImportSource; records?: BurstRecord[]; }

/** Pure preparation only. Never changes localStorage. Recompute a whole entry
 * if any winner is malformed: loadBurstIndex's permissive filtering is not safe
 * for a one-time authoritative migration. Preserve the old insertion order for
 * surviving cached sessions, then append missing sessions in server list order.
 */
export function planBurstDatabaseImport(raw: string | null, sources: readonly ImportSource[], arcana: ReadonlySet<string>): ImportStep[] {
  const byId = new Map(sources.map(s => [s.sessionId, s]));
  if (byId.size !== sources.length) throw new Error('Duplicate saved recording in import plan.');
  let sessions: Record<string, unknown> = {};
  try {
    const value = raw ? JSON.parse(raw) : null;
    if (value?.version === BURST_INDEX_VERSION && value.sessions && typeof value.sessions === 'object' && !Array.isArray(value.sessions)) sessions = value.sessions;
  } catch { /* A malformed browser index is not reusable. */ }
  const steps: ImportStep[] = [];
  const safePositive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
  const validRecord = (v: unknown, id: string): v is BurstRecord => {
    if (!v || typeof v !== 'object') return false;
    const r = v as BurstRecord;
    const allowed = new Set(['playerName','playerId','playerKey','arcanaName','timeShiftCategory','damage','hits','startMs','endMs','sessionId','sessionName','sessionStartMs']);
    return Object.keys(r).every(k=>allowed.has(k)) && r.sessionId === id && typeof r.sessionName === 'string' &&
      typeof r.playerName === 'string' && r.playerName.length <= 512 && typeof r.playerKey === 'string' && r.playerKey.length <= 512 &&
      !!r.playerKey && normalizeBurstPlayerName(r.playerName) === r.playerKey &&
      (r.playerId === undefined || (typeof r.playerId === 'string' && r.playerId.length <= 128)) &&
      arcana.has(r.arcanaName) && (r.timeShiftCategory === 'with-time-shift' || r.timeShiftCategory === 'without-time-shift') &&
      Number.isFinite(r.damage) && r.damage > 0 && safePositive(r.hits) && safePositive(r.startMs) && safePositive(r.endMs) &&
      BURST_DURATIONS.some(d=>d===r.endMs-r.startMs) && (r.sessionStartMs === undefined || safePositive(r.sessionStartMs));
  };
  for (const [id, item] of Object.entries(sessions)) {
    const source = byId.get(id);
    if (!source) continue;
    // Even a stale existing entry retains its old order when rescored, matching
    // the current incremental index's property replacement semantics.
    const entry = item as {signature?: unknown; records?: unknown} | null;
    let records: BurstRecord[] | undefined;
    if (entry && entry.signature === source.signature && Array.isArray(entry.records) && entry.records.every(v=>validRecord(v,id))) {
      const seen = new Set(entry.records.map(r=>JSON.stringify([r.playerKey,r.arcanaName,r.timeShiftCategory,r.endMs-r.startMs])));
      if (seen.size === entry.records.length) records = entry.records;
    }
    steps.push({source, ...(records === undefined ? {} : {records})});
    byId.delete(id);
  }
  for (const source of sources) if (byId.has(source.sessionId)) steps.push({source});
  return steps;
}
