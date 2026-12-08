import type { PlayerStats, FightSummary, ConditionStats } from '@/protocols';
import { BURST_WINDOW_MS, type BurstDuration, type AssignedHit } from './burstLeaderboard';
import { relevantPlayerCondition, relevantTargetCondition, canonicalBurstTargetCondition, BURST_CONDITION_GROUPS } from './burstConditions';

import { SONGS, readMusicMetrics } from './musicStrength';
export { SONGS } from './musicStrength';
export interface MusicMetric { key:string; label:string; average:number; min:number; max:number; coveredMs:number }
export interface MusicEvidence { id:number; name:string; coveredMs:number; metrics:MusicMetric[] }
export interface ConditionExposure { id:number; name:string; percent:number; activeMs?:number; }
export interface GroupedConditionEvidence { key:string; activeMs:number }
export interface BurstContext { groupedConditions?:GroupedConditionEvidence[]; observedMs:number; targets:{raceId:number; name:string; hits:number}[]; music:MusicEvidence[]; playerConditions?:ConditionExposure[]; targetConditions?:ConditionExposure[] }
function clippedIntervals(condition:ConditionStats|undefined,start:number,end:number):[number,number][] {
  return (condition?.intervals||[]).flatMap(iv=>{
    const lo=Math.max(start,iv.start*1000),hi=Math.min(end,iv.end*1000);
    return Number.isFinite(lo)&&Number.isFinite(hi)&&hi>lo?[[lo,hi] as [number,number]]:[];
  });
}
function unionMs(intervals:[number,number][]):number {
  let total=0,end=-Infinity;
  for(const [lo,hi] of intervals.sort((a,b)=>a[0]-b[0])){total+=Math.max(0,hi-Math.max(lo,end));end=Math.max(end,hi);}
  return total;
}

/** Window-clipped music evidence. Ambiguous overlapping values are not averaged. */
export function burstContext(p:PlayerStats, summary:FightSummary, hits:AssignedHit[], start:number, conditionNames:Record<number,string>={}, duration: BurstDuration = BURST_WINDOW_MS):BurstContext {
  const end = Math.min(start+duration,hits[0].encounterEndMs+1);
  const observedMs = Math.max(0,end-start);
  const targets = new Map<number,{raceId:number;name:string;hits:number}>();
  for(const h of hits){
    const target=summary.targets[h.targetId], raceId=Number(target?.raceId)||0;
    const entry=targets.get(raceId)||{raceId,name:target?.name||'Unknown target',hits:0};entry.hits++;targets.set(raceId,entry);
  }
  const music:MusicEvidence[]=[];
  for(const song of SONGS){
    const intervals=(p.overallStats?.conditions?.[song.id]?.intervals||[]).flatMap(iv=>{
      if(!Number.isFinite(iv.start)||!Number.isFinite(iv.end))return [];
      const lo=Math.max(start,iv.start*1000),hi=Math.min(end,iv.end*1000);if(hi<=lo)return [];
      const values=new Map(readMusicMetrics(iv.metaData||'',song.metrics).map(m=>[m.key,m.value]));
      return [{lo,hi,values}];
    });
    if(!intervals.length)continue;
    const boundaries=[...new Set(intervals.flatMap(iv=>[iv.lo,iv.hi]))].sort((a,b)=>a-b);
    const metrics=song.metrics.map(({key,label})=>({key,label,total:0,min:Infinity,max:-Infinity,coveredMs:0}));let coveredMs=0;
    for(let i=1;i<boundaries.length;i++){
      const lo=boundaries[i-1],hi=boundaries[i],active=intervals.filter(iv=>iv.lo<=lo&&iv.hi>=hi);if(!active.length)continue;
      const ms=hi-lo;coveredMs+=ms;
      for(const m of metrics){const vals=active.map(iv=>iv.values.get(m.key));const v=vals[0];if(v===undefined||!vals.every(x=>x===v))continue;
        m.total+=v*ms;m.coveredMs+=ms;m.min=Math.min(m.min,v);m.max=Math.max(m.max,v);}
    }
    music.push({id:song.id,name:song.name,coveredMs,metrics:metrics.filter(m=>m.coveredMs>0).map(({total,...m})=>({...m,average:total/m.coveredMs}))});
  }
  const name=(id:number)=>conditionNames[id]||SONGS.find(s=>s.id===id)?.name||`Condition ${id}`;
  const playerConditions=Object.entries(p.overallStats?.conditions||{}).flatMap(([key,c])=>{
    const id=Number(key); if(!relevantPlayerCondition(id))return [];
    const ms=unionMs(clippedIntervals(c,start,end));
    return ms>0&&observedMs>0?[{id,name:name(id),percent:100*ms/observedMs,activeMs:ms}]:[];
  });
  // Keep hit exposure for compatibility, but also record the actual window-
  // clipped union of status intervals on the exact boss entities hit.
  const exposure=new Map<number,number>();
  const durationIntervals=new Map<number,[number,number][]>();
  const byTarget=new Map<string,AssignedHit[]>();
  for(const hit of hits){const row=byTarget.get(hit.targetId)||[];row.push(hit);byTarget.set(hit.targetId,row);}
  for(const [targetId,targetHits] of byTarget){
    const target=summary.targets[targetId];
    const byCondition=new Map<number,[number,number][]>();
    for(const [key,c] of Object.entries(target?.conditions||{})){
      const rawId=Number(key); if(!relevantTargetCondition(rawId))continue;
      const id=canonicalBurstTargetCondition(rawId);
      const ivs=byCondition.get(id)||[];
      const lo=Number(target?.startTime)>0?Math.max(start,Number(target.startTime)*1000):start;
      const hi=Number(target?.endTime)>0?Math.min(end,Number(target.endTime)*1000+1):end;
      ivs.push(...clippedIntervals(c,lo,hi));byCondition.set(id,ivs);
    }
    for(const [id,ivs] of byCondition){
      if(!ivs.length)continue;
      ivs.sort((a,b)=>a[0]-b[0]);
      const durations=durationIntervals.get(id)||[];durations.push(...ivs);durationIntervals.set(id,durations);
      let i=0,furthest=-Infinity,count=0;
      for(const h of targetHits){while(i<ivs.length&&ivs[i][0]<=h.atMs){furthest=Math.max(furthest,ivs[i][1]);i++;}if(h.atMs<furthest)count++;}
      exposure.set(id,(exposure.get(id)||0)+count);
    }
  }
  const targetConditions=[...durationIntervals].map(([id,ivs])=>({id,name:conditionNames[id]||(id===912?conditionNames[913]:undefined)||name(id),percent:100*(exposure.get(id)||0)/hits.length,activeMs:unionMs(ivs)}));
  // Union original clipped intervals across members and scopes. Summing
  // their durations would overcount simultaneous variants/effects.
  const groupedConditions=BURST_CONDITION_GROUPS.flatMap(g=>{
    const ivs:[number,number][]=[];
    for(const id of g.playerIds)ivs.push(...clippedIntervals(p.overallStats?.conditions?.[id],start,end));
    for(const id of new Set(g.targetIds.map(canonicalBurstTargetCondition)))ivs.push(...(durationIntervals.get(id)||[]));
    const activeMs=unionMs(ivs);
    return activeMs>0?[{key:g.key,activeMs}]:[];
  });
  return {groupedConditions,observedMs,targets:[...targets.values()],music,playerConditions,targetConditions};
}

