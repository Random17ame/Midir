import { exactConditionSource } from './conditionSource';
import type { FightSummary, PlayerStats } from '@/protocols';

export const SONG_OF_TUAN_CONDITION_ID = 1124;

/** Saved recipient condition history, not inferred casts or achievement credit.
 * Preserve the whole recorded player history even in a burst-only report. */
export function songOfTuanEvidence(player: PlayerStats, summary: FightSummary, entityId: string) {
  const intervals = (player.overallStats?.conditions?.[SONG_OF_TUAN_CONDITION_ID]?.intervals || [])
    .filter(iv => Number.isFinite(iv.start) && iv.start > 0 && Number.isFinite(iv.end) && iv.end >= iv.start)
    .map(iv => ({ start: iv.start, end: iv.end, attackerId: exactConditionSource(iv),
      metadata: iv.metaData || null }));
  return { schemaVersion: 1 as const, conditionId: SONG_OF_TUAN_CONDITION_ID,
    scope: 'recording-player' as const, timeUnit: 'seconds' as const, timeOrigin: 'unix' as const,
    evidence: 'saved-condition-intervals' as const, recordingId: summary.recordingId || null,
    playerId: String(player.id || entityId), intervals };
}
export type SongOfTuanEvidence = ReturnType<typeof songOfTuanEvidence>;
