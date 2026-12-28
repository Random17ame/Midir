import type { FightSummary, PlayerDamageTakenStats } from '@/protocols';
import { getGroupMemberTargetIds } from './targetGrouping';

// Both live aggregation and saved replay use "<decimal entity ID>-<skill ID>"
// keys. Never convert the numeric attackerId JSON field back to a string:
// a 64-bit ID can already have been rounded by JSON.parse.
export function scopedDamageTaken(summary: FightSummary, selectedTargetId: string): Omit<PlayerDamageTakenStats, 'events'>[] {
  const rows = Object.values(summary.damageTaken || {});
  if (!selectedTargetId) return rows;
  const sources = new Set(getGroupMemberTargetIds(selectedTargetId, summary).map(String));
  if (!sources.size) return [];
  return rows.flatMap(player => {
    const breakdown = Object.fromEntries(Object.entries(player.breakdown || {}).filter(([key, detail]) => {
      const suffix = '-' + detail.skillId;
      if (!key.endsWith(suffix)) return false;
      const sourceId = key.slice(0, -suffix.length);
      return /^\d+$/.test(sourceId) && sources.has(sourceId);
    }));
    const details = Object.values(breakdown);
    if (!details.length) return [];
    return [{
      playerId: player.playerId,
      playerName: player.playerName,
      breakdown,
      totalDamage: details.reduce((sum, d) => sum + d.totalDamage, 0),
      totalManaDamage: details.reduce((sum, d) => sum + (d.totalManaDamage || 0), 0),
    }];
  });
}
