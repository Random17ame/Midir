import type { PlayerStats } from '@/protocols';

// Bundled registries identify the condition and skill. No charge count or
// cooldown reset is inferred from these observations.
export const TIME_SHIFT_CONDITION_ID = 487;
export const TIME_SHIFT_SKILL_ID = 58005;
export const TIME_SHIFT_WINDOW_MS = 40_000;
export type TimeShiftCategory = 'without-time-shift' | 'with-time-shift';
export const timeShiftLabel = (value: TimeShiftCategory) => value === 'with-time-shift' ? 'TS Burstboard' : 'Leaderboard';
export type TimeShiftInterval = [number, number];
export interface TimeShiftStatus {
  usesAtMs: number[];
  conditionIntervals: TimeShiftInterval[];
  classificationIntervals: TimeShiftInterval[];
}

/** Raw use timestamps and recorded condition intervals, in absolute Unix ms. */
export function timeShiftObservations(player: PlayerStats) {
  const usesAtMs = [...new Set((player.skillActivations || []).filter(use => Number(use.skillId) === TIME_SHIFT_SKILL_ID && Number.isFinite(use.atMs) && use.atMs > 0).map(use => use.atMs))].sort((a,b)=>a-b);
  const conditionIntervals: TimeShiftInterval[] = [];
  for (const iv of player.overallStats?.conditions?.[TIME_SHIFT_CONDITION_ID]?.intervals || []) {
    const start = iv.start * 1000, end = iv.end * 1000;
    if (Number.isFinite(start) && Number.isFinite(end) && start > 0 && end >= start) conditionIntervals.push([start,end]);
  }
  conditionIntervals.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  return {usesAtMs,conditionIntervals};
}

/** Half-open board-classification spans: a use reserves the full 40 seconds,
 * even if its condition ends earlier. Recorded condition intervals also qualify
 * historical sessions without an explicit use. A zero-duration observation
 * is treated as a point, not an invented 40-second activation. */
export function timeShiftEvidence(player: PlayerStats, observations = timeShiftObservations(player)): TimeShiftInterval[] {
  const {usesAtMs,conditionIntervals}=observations;
  const spans:TimeShiftInterval[] = usesAtMs.map(at=>[at,at+TIME_SHIFT_WINDOW_MS]);
  // Conditions use second precision; an interval starting within one second
  // of a use is the same evidence, and must not extend the exact 40s window.
  // Unmatched historical condition intervals qualify for their recorded span,
  // capped at 40s to avoid a missing disable extending it indefinitely.
  let i=0;
  for (const [lo,hi] of conditionIntervals) {
    while(i<usesAtMs.length && usesAtMs[i]<lo-1000)i++;
    if(i<usesAtMs.length && usesAtMs[i]<=lo+1000)continue;
    spans.push([lo,Math.min(lo+TIME_SHIFT_WINDOW_MS,Math.max(lo+1,hi))]);
  }
  spans.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const merged: TimeShiftInterval[] = [];
  for (const span of spans) {
    const last = merged[merged.length-1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1],span[1]);
    else merged.push(span);
  }
  return merged;
}

/** Keep observed evidence separate from the derived classification envelope.
 * Optional report bounds filter the evidence without clipping its timestamps:
 * an activation preceding the winning burst still matters to Companion. */
export function timeShiftStatus(player: PlayerStats, startMs = -Infinity, endMs = Infinity): TimeShiftStatus {
  const observations = timeShiftObservations(player);
  const overlaps = ([lo,hi]:TimeShiftInterval) => lo < endMs && Math.max(lo+1,hi) > startMs;
  return {
    usesAtMs: observations.usesAtMs.filter(at => overlaps([at,at+TIME_SHIFT_WINDOW_MS])),
    conditionIntervals: observations.conditionIntervals.filter(overlaps),
    classificationIntervals: timeShiftEvidence(player,observations).filter(overlaps),
  };
}
