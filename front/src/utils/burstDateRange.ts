import type { Session } from '@/types';
import type { FightSummary } from '@/protocols';
import { burstSessionSignature, computeSessionBursts, newBurstIndex, BURST_INDEX_VERSION, MIXED_BURST_BOARD, type BurstIndex, type BurstRecord } from './burstLeaderboard';

export interface BurstDateRange { from: string; through: string; timeZone: string }
export interface ResolvedBurstDateRange extends BurstDateRange { startMs: number; endExclusiveMs: number }

function localDay(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error('Enter a valid date.');
  const y = Number(match[1]), m = Number(match[2]), d = Number(match[3]);
  const date = new Date(0);
  date.setFullYear(y, m - 1, d); date.setHours(0, 0, 0, 0);
  if (y < 1 || date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) throw new Error('Enter a valid date.');
  return date;
}

/** Inclusive local calendar dates; open bounds allowed. No UTC string parsing or fixed 24h day. */
export function resolveBurstDateRange(from: string, through: string): ResolvedBurstDateRange {
  if (!from && !through) throw new Error('Choose at least one date.');
  const startMs = from ? localDay(from).getTime() : -Infinity;
  const end = through ? localDay(through) : null;
  if (end) end.setDate(end.getDate() + 1);
  const endExclusiveMs = end ? end.getTime() : Infinity;
  if (startMs >= endExclusiveMs) throw new Error('The start date must not be after the end date.');
  return { from, through, startMs, endExclusiveMs, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local time' };
}
export function inBurstDateRange(seconds: number, range: ResolvedBurstDateRange): boolean {
  const ms = seconds * 1000;
  return Number.isFinite(ms) && ms > 0 && ms >= range.startMs && ms < range.endExclusiveMs;
}
export function burstRangeLabel(range: BurstDateRange): string {
  return `${range.from || 'Earliest'} – ${range.through || 'Latest'} (recording start; ${range.timeZone})`;
}
export function burstRangeFilename(range: BurstDateRange): string {
  return `${range.from || 'earliest'}_to_${range.through || 'latest'}`;
}
export function sessionsInBurstRange(sessions: Session[], range: ResolvedBurstDateRange): Session[] {
  return sessions.filter(s => s.id !== 'live' && s.id !== 'live-session.ndjson' && s.id.endsWith('.ndjson') && inBurstDateRange(s.startTime, range));
}

/** Build a disposable index using per-recording winners, NEVER the ranked all-time winners.
 * Only reuse entries whose saved-file signature is still current. Neither cache is mutated.
 */
export async function buildBurstRangeIndex(
  sessions: Session[], range: ResolvedBurstDateRange, primary: BurstIndex, previous: BurstIndex | null,
  load: (id: string) => Promise<FightSummary>,
  progress: (done: number, total: number, name: string) => void = () => {},
  cancelled: () => boolean = () => false,
): Promise<{ index: BurstIndex; failures: number; reused: number; total: number; cancelled: boolean }> {
  const candidates = sessionsInBurstRange(sessions, range);
  const index = newBurstIndex();
  let failures = 0, reused = 0, done = 0;
  for (const session of candidates) {
    if (cancelled()) return { index, failures, reused, total: candidates.length, cancelled: true };
    progress(done, candidates.length, session.name);
    const signature = burstSessionSignature(session);
    const cached = [previous?.version === BURST_INDEX_VERSION ? previous.sessions[session.id] : undefined, primary.version === BURST_INDEX_VERSION ? primary.sessions[session.id] : undefined].find(e => e?.signature === signature);
    try {
      if (cached) {
        index.sessions[session.id] = { signature, records: cached.records.map(r => ({ ...r, sessionName: session.name, sessionStartMs: session.startTime * 1000 })) };
        reused++;
      } else {
        const summary = await load(session.id);
        if (cancelled()) return { index, failures, reused, total: candidates.length, cancelled: true };
        index.sessions[session.id] = { signature, records: computeSessionBursts(summary, session.id, session.name).map(r => ({ ...r, sessionStartMs: session.startTime * 1000 })) };
      }
    } catch { failures++; }
    progress(++done, candidates.length, session.name);
    // Let the UI paint even when most sessions are cached.
    if (!cached || done % 32 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  return { index, failures, reused, total: candidates.length, cancelled: cancelled() };
}

/** Full selected-Arcana ranking; protect user-controlled spreadsheet cells from formulas. */
export function buildBurstRangeCsv(records: BurstRecord[], arcana: string, range: BurstDateRange): string {
  const cell = (value: string | number) => {
    let text = String(value);
    if (typeof value === 'string' && /^[\s\u0000-\u001f]*[=+\-@\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const rows: (string | number)[][] = [['Rank','Character','Arcana','30s Damage','30s DPS','Observed Hits','Session','Recording Start (ISO)','Burst Start (ISO)','From (inclusive)','Through (inclusive)','Time Zone','Time Shift Category']];
  const iso = (ms: number | undefined) => ms && Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : '';
  records.forEach((r, i) => rows.push([i+1, r.playerName, arcana === MIXED_BURST_BOARD ? r.arcanaName : arcana, r.damage, Math.round(r.damage / 30), r.hits, r.sessionName, iso(r.sessionStartMs), iso(r.startMs), range.from, range.through, range.timeZone,r.timeShiftCategory]));
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
