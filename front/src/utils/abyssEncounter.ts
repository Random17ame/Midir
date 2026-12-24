import type { TargetStats } from '@/protocols';
import { CROM_IRUSAN, CROM_GLAS_VARIANTS, CROM_MERCH, CROM_MINOR_RACES, CROM_DISCIPLE_RACES } from './cromRaceIds';
import { partitionMinorRuns } from './instanceMinorGrouping';

export const ABYSS_BARRIER = 193814;
export const ABYSS_BOSS = 193810;
// Candidates, not difficulty identifiers. Shared race IDs retain the normal/basic
// classifier unless there is a locally observed Abyss barrier or known boss.
export const ABYSS_CANDIDATE_RACES = new Set([
  193800,193801,193802,193803,193804,193805,193806,193807,193808,
  193811,193812,193813,ABYSS_BARRIER,193815,193816,193817,
]);
const GAP_SECONDS = 15 * 60;
const isNormalEvidence = (race: number) => race === CROM_IRUSAN || CROM_GLAS_VARIANTS.has(race) ||
  race === CROM_MERCH || CROM_MINOR_RACES.has(race) ||
  (CROM_DISCIPLE_RACES.has(race) && !ABYSS_CANDIDATE_RACES.has(race));
const isAbyssAnchor = (race: number) => race === ABYSS_BARRIER || race === ABYSS_BOSS;

/** Difficulty evidence is local to an inactivity-separated combat segment.
 * With competing normal/basic evidence, compare recorded combat intervals;
 * ambiguity/ties favor normal/basic. Never infer a clear from a barrier.
 * Boss/room boundaries are approximate: TargetStats has no instance token.
 */
export function findAbyssRuns(targets: Record<string, TargetStats>) {
  const entries = Object.entries(targets).map(([id,t]) => ({
    id, race: Number(t.raceId), startTime: Number(t.startTime),
    endTime: Math.max(Number(t.startTime), Number(t.endTime) || 0),
  })).filter(t => Number.isFinite(t.startTime) && t.startTime > 0 &&
    (isAbyssAnchor(t.race) || ABYSS_CANDIDATE_RACES.has(t.race) || isNormalEvidence(t.race)))
    .sort((a,b) => a.startTime-b.startTime || a.id.localeCompare(b.id));
  const distance = (time: number, t: typeof entries[number]) =>
    Math.max(t.startTime-time, time-t.endTime, 0);
  const segments = partitionMinorRuns(entries, [], GAP_SECONDS);
  const runs: {bossId:string|null;minorIds:string[];entityIds:string[];startTime:number}[] = [];
  for (const segment of segments) {
    const anchors = segment.members.filter(t => isAbyssAnchor(t.race));
    if (!anchors.length) continue;
    const normal = segment.members.filter(t => isNormalEvidence(t.race));
    const owned = segment.members.filter(t => {
      if (isAbyssAnchor(t.race)) return true;
      if (!ABYSS_CANDIDATE_RACES.has(t.race)) return false;
      if (!normal.length) return true;
      const abyssDistance = Math.min(...anchors.map(a => distance(t.startTime,a)));
      const normalDistance = Math.min(...normal.map(a => distance(t.startTime,a)));
      return abyssDistance < normalDistance;
    });
    // A distinct barrier can anchor a new attempt even after a quick
    // restart; a subsequent Folamh belongs to that anchor when no competing
    // difficulty intervenes. Use the existing between-anchor midpoint rule.
    const attempts: {startUnixSeconds:number;endUnixSeconds:number;bossId:string|null}[] = [];
    for (const anchor of anchors) {
      const previous=attempts.at(-1);
      if (anchor.race===ABYSS_BOSS && previous && !previous.bossId &&
          !normal.some(n=>n.startTime>previous.startUnixSeconds && n.startTime<=anchor.startTime)) {
        previous.bossId=anchor.id;
        previous.endUnixSeconds=Math.max(previous.endUnixSeconds,anchor.endTime);
      } else {
        attempts.push({startUnixSeconds:anchor.startTime,endUnixSeconds:anchor.endTime,
          bossId:anchor.race===ABYSS_BOSS?anchor.id:null});
      }
    }
    // Include bosses in the partition so boss-only segments still have an anchor.
    const parts = partitionMinorRuns(owned, attempts, GAP_SECONDS);
    for (const part of parts) {
      const boss = part.members.find(t => t.race === ABYSS_BOSS);
      // A segment separated by competing normal evidence must still contain
      // its own Abyss anchor; a shared race alone does not identify difficulty.
      if (!part.members.some(t => isAbyssAnchor(t.race))) continue;
      const minorIds = part.members.filter(t => t.race !== ABYSS_BOSS).map(t => t.id);
      runs.push({bossId:boss?.id || null, minorIds, entityIds:part.members.map(t=>t.id),
        startTime:part.members[0].startTime});
    }
  }
  return runs;
}
