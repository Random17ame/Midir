import type { TargetStats } from '@/protocols';
import { CROM_IRUSAN, CROM_GLAS_VARIANTS, CROM_MERCH, CROM_MINOR_RACES, CROM_DISCIPLE_RACES } from './cromRaceIds';
import { partitionMinorRuns } from './instanceMinorGrouping';

export const ABYSS_BARRIER = 193814;
export const ABYSS_BOSS = 193810;
export const ABYSS_GLAS = 193809;
export const ABYSS_APPARITIONS = new Set([193811,193812,193813]);
export const ABYSS_MECHANICS = new Set([ABYSS_BARRIER,ABYSS_GLAS,...ABYSS_APPARITIONS]);
// Candidates, not difficulty identifiers. Shared race IDs retain the normal/basic
// classifier unless there is a locally observed Abyss barrier or known boss.
export const ABYSS_CANDIDATE_RACES = new Set([
  193800,193801,193802,193803,193804,193805,193806,193807,193808,
  ABYSS_GLAS,193811,193812,193813,ABYSS_BARRIER,193815,193816,193817,
]);
const GAP_SECONDS = 15 * 60;
const isNormalEvidence = (race: number) => race === CROM_IRUSAN || CROM_GLAS_VARIANTS.has(race) ||
  race === CROM_MERCH || CROM_MINOR_RACES.has(race) ||
  (CROM_DISCIPLE_RACES.has(race) && !ABYSS_CANDIDATE_RACES.has(race));
const isAbyssAnchor = (race: number) => race === ABYSS_BARRIER || race === ABYSS_GLAS || race === ABYSS_BOSS;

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
  // Use engagement END times so a long boss fight does not create a false gap.
  const segments: {members:typeof entries}[]=[];
  let end=0;
  for(const t of entries){
    if(!segments.length || t.startTime-end>GAP_SECONDS)segments.push({members:[]});
    segments.at(-1)!.members.push(t);
    end=Math.max(end,t.endTime);
  }
  // A boss-only retry after a break still belongs to the previous run unless
  // another difficulty or a new pre-boss anchor intervenes.
  for(let i=1;i<segments.length;){
    const a=segments[i-1].members,b=segments[i].members;
    if(a.some(t=>isAbyssAnchor(t.race)) && b.some(t=>t.race===ABYSS_BOSS) &&
       !b.some(t=>t.race===ABYSS_BARRIER||t.race===ABYSS_GLAS||isNormalEvidence(t.race)) &&
       !a.some(t=>isNormalEvidence(t.race)&&t.startTime>a.filter(x=>isAbyssAnchor(x.race)).at(-1)!.startTime)){
      a.push(...b);segments.splice(i,1);
    }else i++;
  }
  const runs: {bossId:string|null;bossIds:string[];mechanicIds:string[];attempts:{bossId:string;mechanicIds:string[]}[];minorIds:string[];entityIds:string[];startTime:number}[] = [];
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
    // New barrier or a second Glas starts a new run. Folamh retries do not.
    const groups: {startUnixSeconds:number;endUnixSeconds:number;anchors:typeof entries}[]=[];
    for(const anchor of anchors){
      const prev=groups.at(-1);
      const competing=prev && normal.some(n=>n.startTime>prev.anchors.at(-1)!.startTime&&n.startTime<=anchor.startTime);
      const restart=prev && (anchor.race===ABYSS_BARRIER ||
        (anchor.race===ABYSS_GLAS && prev.anchors.some(t=>t.race===ABYSS_GLAS||t.race===ABYSS_BOSS)));
      if(!prev||competing||restart)groups.push({startUnixSeconds:anchor.startTime,endUnixSeconds:anchor.endTime,anchors:[anchor]});
      else {prev.anchors.push(anchor);prev.endUnixSeconds=Math.max(prev.endUnixSeconds,anchor.endTime);}
    }
    // Preserve midpoint estimation for pre-barrier rooms, without inactivity
    // splitting an already anchored run across retry breaks.
    const parts=partitionMinorRuns(owned,groups,Infinity);
    for(const part of parts){
      if(!part.members.some(t=>isAbyssAnchor(t.race)))continue;
      const bosses=part.members.filter(t=>t.race===ABYSS_BOSS);
      const mechanics=part.members.filter(t=>ABYSS_MECHANICS.has(t.race));
      const attempts=bosses.map(b=>({bossId:b.id,mechanicIds:[] as string[]}));
      for(const m of mechanics){
        if(!attempts.length)break;
        // Pre-boss targets belong once to the first Folamh attempt; apparitions
        // belong to the most recently started Folamh instance.
        let index=0;
        if(ABYSS_APPARITIONS.has(m.race))for(let i=1;i<bosses.length;i++)if(bosses[i].startTime<=m.startTime)index=i;
        attempts[index].mechanicIds.push(m.id);
      }
      runs.push({bossId:bosses[0]?.id||null,bossIds:bosses.map(t=>t.id),mechanicIds:mechanics.map(t=>t.id),attempts,
        minorIds:part.members.filter(t=>t.race!==ABYSS_BOSS&&!ABYSS_MECHANICS.has(t.race)).map(t=>t.id),
        entityIds:part.members.map(t=>t.id),startTime:part.members[0].startTime});
    }
  }
  return runs;
}
