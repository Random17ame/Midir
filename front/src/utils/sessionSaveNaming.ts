import type { FightSummary, TargetStats } from '@/protocols';
import { findCromAttempts } from './cromEncounter';
import { getReportNaming, getReportEncounterTargetIds } from './reportExportNaming';
import { findReportEncounters } from './reportEncounters';

/** Maximum grace for direct combat with an identified encounter target. */
export const PARTICIPANT_GRACE_SECONDS = 120;

/** Count observed participants, not nearby entities or a party roster.
 * A positive hit on a recognized target is direct evidence. Other positive
 * damage or received healing/shield activity must occur in encounter combat;
 * only target-linked combat may use the bounded pre/post grace period.
 * Never substitute recording-wide healing/damage-taken totals or skill casts.
 */
export function observedParticipantIds(summary: FightSummary, selected?: ReadonlySet<string>): Set<string> {
  const ids = new Set<string>();
  const add = (id: string) => { if (/^[1-9]\d*$/.test(id)) ids.add(id); };
  const targets = summary.targets || {};
  const recognized = getReportEncounterTargetIds(summary);
  if (selected) for (const id of recognized) if (!selected.has(id)) recognized.delete(id);
  const windows = new Map<string, {start: number; end: number}>();
  for (const id of recognized) {
    const target = targets[id];
    const start = Number(target?.startTime), end = Number(target?.endTime);
    if (Number.isFinite(start) && start > 0 && Number.isFinite(end) && end >= start) {
      windows.set(id, {start, end});
    }
  }
  // Merge overlapping core intervals, never bridge a long inter-gate gap.
  const core: {start: number; end: number}[] = [];
  for (const w of [...windows.values()].sort((a,b) => a.start-b.start)) {
    const last = core.at(-1);
    if (last && w.start <= last.end) last.end = Math.max(last.end,w.end);
    else core.push({...w});
  }
  const qualifies = (at: number, relatedId?: string) => {
    if (!Number.isFinite(at) || at <= 0) return false;
    const linked = relatedId ? windows.get(relatedId) : undefined;
    if (linked && at >= linked.start-PARTICIPANT_GRACE_SECONDS && at <= linked.end+PARTICIPANT_GRACE_SECONDS) return true;
    // Binary search for the last core start at or before the observation.
    let lo = 0, hi = core.length;
    while (lo < hi) { const mid = (lo+hi) >>> 1; if (core[mid].start <= at) lo = mid+1; else hi = mid; }
    return lo > 0 && at <= core[lo-1].end;
  };
  for (const [id, player] of Object.entries(summary.players || {})) {
    const playerId = player.id || id;
    // Per-target totals are scoped evidence, including legacy delayed damage.
    if (Object.entries(player.damageByTarget || {}).some(([target, stats]) => recognized.has(target) && Number(stats.totalDamage) > 0) ||
        (player.damageEvents || []).some(hit => Number(hit.damage) > 0 && qualifies(Math.floor(hit.atMs/1000),hit.targetId))) add(playerId);
  }
  for (const [id, activity] of Object.entries(summary.namingActivity || {})) {
    if (activity.some(point => qualifies(point.at,point.relatedId))) add(id);
  }
  return ids;
}

export function observedParticipantCount(summary: FightSummary): number {
  return observedParticipantIds(summary).size;
}

/** Positive remaining HP on the final observed boss supports an unfinished
 * attempt suggestion only. It does not establish a wipe or instance exit. */
function observedUnfinishedBoss(target: TargetStats | undefined): boolean {
  if (!target || target.seenDead) return false;
  const history = (target.hpHistory || []).filter(h => Number.isFinite(h.time) &&
    Number.isFinite(h.currentHp) && Number.isFinite(h.maxHp) && h.maxHp > 0);
  return history.length > 0 && history.every(h => h.currentHp > 0);
}

/** Pure, presentation-only suggestion for the full live recording. Never
 * rename an existing session, change encounter results, or infer a party roster. */
export function suggestSessionSaveName(summary: FightSummary, fallback: string): string {
  const {encounters} = getReportNaming(summary);
  if (!encounters.length) return fallback;
  if (encounters.length > 1) {
    // A union of encounter participants can include roster changes. Avoid a party-size
    // suggestion beyond the largest standard group (eight) in this naming scheme.
    const count = observedParticipantCount(summary);
    return count > 0 && count <= 8 ? `Variety ${count}p` : 'Variety';
  }
  const family = encounters[0];
  const shortNames: Record<string, string> = {
    'Crom Bas': 'Crom', 'Crom Bas Abyss': 'Crom Abyss',
    'Glenn Bearna': 'Glenn', 'Bri Leith': 'Bri', 'Rabbie Phantasm': 'Phantasm',
  };
  let name = shortNames[family] || family;
  if (family === 'Bri Leith') {
    // Gates belong to one family, but only recorded terminal clears count
    // toward the save label. Gate 1 uses the linked replacement-form result.
    const cleared = new Set<number>();
    for (const encounter of findReportEncounters(summary)) {
      const gate = /^Gate ([1-4]) — /.exec(encounter.label);
      if (gate && encounter.clear === 'observed-zero-hp') cleared.add(Number(gate[1]));
    }
    const gates = [...cleared].sort((a,b) => a-b);
    if (!gates.length) name = 'Bri Attempt';
    else if (gates.join(',') === '1,2,3') name = 'Bri';
    else if (gates.length === 1) name = `Gate ${gates[0]}`;
    else name = `Gate ${gates.slice(0,-1).join(', ')} & ${gates.at(-1)}`;
  }
  if (family === 'Crom Bas') {
    const attempts = findCromAttempts(summary.targets || {});
    const outcomes = attempts.map(a => a.completion === 'verified-clear' ? 'Clear' :
      observedUnfinishedBoss(summary.targets[a.glasId || a.irusanId || '']) ? 'Fail' : '');
    if (outcomes.length && outcomes[0] && outcomes.every(o => o === outcomes[0])) name += ' ' + outcomes[0];
  }
  const capacity = family === 'Glenn Bearna' || family === 'Bri Leith' ? 8 :
    family === 'Crom Bas' || family === 'Rabbie Phantasm' ? 4 : 0;
  if (capacity) {
    const count = observedParticipantCount(summary);
    if (count > 0 && count < capacity) name += ` ${count}p`;
  }
  return name;
}
