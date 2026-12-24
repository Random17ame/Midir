import type { TargetStats } from '@/protocols';

import { findAbyssRuns } from './abyssEncounter';
import { CROM_IRUSAN, CROM_GLAS_VARIANTS, CROM_MERCH, CROM_DISCIPLE_RACES, CROM_COLORED_DISCIPLES } from './cromRaceIds';
export * from './cromRaceIds';
export const CROM_MINOR_GROUP_ID = 'group_crom_minor_enemies';
export const CROM_IRUSAN_GROUP_PREFIX = 'group_crom_irusan_';
export const CROM_GLAS_GROUP_PREFIX = 'group_crom_glas_';
export const CROM_MERCH_GROUP_PREFIX = 'group_crom_merch_';
export const CROM_DISCIPLES_GROUP_PREFIX = 'group_crom_disciples_';

// A gap cap stops an early/aborted Irusan encounter from consuming a Glas fight
// in a later run when save files combine multiple dungeon entries. It is not
// a claim that a Crom run is always shorter than this interval.
export const CROM_MAX_BOSS_TRANSITION_SECONDS = 15 * 60;

export function findCromAttempts(targets: Record<string, TargetStats>) {
  const bosses = Object.entries(targets)
    .filter(([, t]) => (Number(t.raceId)===CROM_IRUSAN || CROM_GLAS_VARIANTS.has(Number(t.raceId))) && Number(t.startTime) > 0)
    .sort((a,b) => Number(a[1].startTime)-Number(b[1].startTime) || a[0].localeCompare(b[0]));
  const used = new Set<string>();
  const attempts: {firstEntityId:string;entityIds:string[];irusanId:string|null;glasId:string|null;startUnixSeconds:number;endUnixSeconds:number|null;completion:'verified-clear'|'unverified'}[] = [];
  for (let index=0; index<bosses.length; index++) {
    const [id, first] = bosses[index];
    if (used.has(id)) continue;
    used.add(id);
    const start = Number(first.startTime);
    let irusanId: string|null = Number(first.raceId)===CROM_IRUSAN ? id : null;
    let glasId: string|null = CROM_GLAS_VARIANTS.has(Number(first.raceId)) ? id : null;
    if (irusanId) {
      const nextIrusanTime = bosses.slice(index+1).filter(([,t])=>Number(t.raceId)===CROM_IRUSAN)
        .map(([,t])=>Number(t.startTime))[0] ?? Infinity;
      const match = bosses.slice(index+1).find(([candidateId,t]) =>
        !used.has(candidateId) && CROM_GLAS_VARIANTS.has(Number(t.raceId)) &&
        Number(t.startTime) < nextIrusanTime &&
        Number(t.startTime) - start <= CROM_MAX_BOSS_TRANSITION_SECONDS);
      if (match) { glasId = match[0]; used.add(glasId); }
    }
    const ids = [irusanId,glasId].filter((x):x is string=>Boolean(x));
    const last = targets[ids[ids.length-1]];
    const zero = (last?.hpHistory||[]).some(h=>Number(h.maxHp)>0 && Number(h.currentHp)<=0);
    attempts.push({firstEntityId:id,entityIds:ids,irusanId,glasId,startUnixSeconds:start,
      endUnixSeconds:Number(last?.endTime)||null,
      completion:glasId && zero?'verified-clear':'unverified'});
  }
  return attempts.sort((a,b)=>a.startUnixSeconds-b.startUnixSeconds);
}

/** Mechanics are offered separately and never included in a boss-HP pool.
 * Merch Diafol belongs to the Irusan window. Disciples spawned during the
 * Glas encounter belong to Glas; early prep-room disciples do not. */
export function findCromMechanics(targets: Record<string, TargetStats>, attempt: ReturnType<typeof findCromAttempts>[number]) {
  const abyssIds = new Set(findAbyssRuns(targets).flatMap(run => run.entityIds));
  const all = Object.entries(targets).filter(([id]) => !abyssIds.has(id));
  const nextStart = findCromAttempts(targets).filter(a=>a.startUnixSeconds>attempt.startUnixSeconds)
    .map(a=>a.startUnixSeconds).sort((a,b)=>a-b)[0] ?? Infinity;
  const irusan = attempt.irusanId ? targets[attempt.irusanId] : null;
  const glas = attempt.glasId ? targets[attempt.glasId] : null;
  const irusanStart = Number(irusan?.startTime)||Infinity;
  const glasStart = Number(glas?.startTime)||Infinity;
  const irusanEnd = Math.min(glasStart, Number(irusan?.endTime)||Infinity, nextStart);
  const glasEnd = Math.min(Number(glas?.endTime)||Infinity,nextStart);
  const merchIds = all.filter(([,t])=>Number(t.raceId)===CROM_MERCH &&
    Number(t.startTime)>=irusanStart-3 && Number(t.startTime)<=irusanEnd)
    .map(([id])=>id);
  const discipleIds = all.filter(([,t])=>CROM_DISCIPLE_RACES.has(Number(t.raceId)) &&
    Number(t.startTime)>=glasStart && Number(t.startTime)<=glasEnd)
    .map(([id])=>id);
  const coloredDiscipleIds: Record<string,string[]> = {};
  for (const [color,races] of Object.entries(CROM_COLORED_DISCIPLES)) {
    coloredDiscipleIds[color] = discipleIds.filter(id=>races.includes(Number(targets[id]?.raceId)));
  }
  return {merchIds,discipleIds,coloredDiscipleIds};
}
