import type { PlayerStats, FightSummary, ConditionStats } from '@/protocols';
import { BURST_WINDOW_MS, type AssignedHit } from './burstLeaderboard';
import { relevantPlayerCondition, relevantTargetCondition } from './burstConditions';

export const SONGS = [
  { id:680, name:'Battlefield Overture', metrics:[['MCMBAMAX','Max attack']] },
  { id:192, name:'Vivace', metrics:[['LSMA','Magic attack'],['MFCP','Casting speed']] },
  { id:193, name:'March Song', metrics:[] },
  { id:681, name:'Enduring Melody', metrics:[] },
];
export interface MusicMetric { key:string; label:string; average:number; min:number; max:number; coveredMs:number }
export interface MusicEvidence { id:number; name:string; coveredMs:number; metrics:MusicMetric[] }
export interface ConditionExposure { id:number; name:string; percent:number; }
export interface BurstContext { observedMs:number; targets:{raceId:number; name:string; hits:number}[]; music:MusicEvidence[]; playerConditions?:ConditionExposure[]; targetConditions?:ConditionExposure[] }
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
export function burstContext(p:PlayerStats, summary:FightSummary, hits:AssignedHit[], start:number, conditionNames:Record<number,string>={}):BurstContext {
  const end = Math.min(start+BURST_WINDOW_MS,hits[0].encounterEndMs+1);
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
      const values=new Map<string,number>();for(const part of String(iv.metaData||'').split(';')){
        const [key,type,value]=part.split(':');if(['f','i','d','8'].includes(type)&&value?.trim()&&Number.isFinite(Number(value)))values.set(key,Number(value));
      }return [{lo,hi,values}];
    });
    if(!intervals.length)continue;
    const boundaries=[...new Set(intervals.flatMap(iv=>[iv.lo,iv.hi]))].sort((a,b)=>a-b);
    const metrics=song.metrics.map(([key,label])=>({key,label,total:0,min:Infinity,max:-Infinity,coveredMs:0}));let coveredMs=0;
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
    return ms>0&&observedMs>0?[{id,name:name(id),percent:100*ms/observedMs}]:[];
  });
  // Compare the actual boss conditions at eligible hit timestamps; never borrow an
  // add's conditions or merge conditions from different bosses into one interval.
  const exposure=new Map<number,number>();
  const byTarget=new Map<string,AssignedHit[]>();
  for(const hit of hits){const row=byTarget.get(hit.targetId)||[];row.push(hit);byTarget.set(hit.targetId,row);}
  for(const [targetId,targetHits] of byTarget)for(const [key,c] of Object.entries(summary.targets[targetId]?.conditions||{})){
    const id=Number(key); if(!relevantTargetCondition(id))continue;
    const ivs=clippedIntervals(c,start,end).sort((a,b)=>a[0]-b[0]);
    // Hits are already sorted by the winning window. Advance interval starts
    // and retain the furthest end, including overlapping intervals.
    let i=0,furthest=-Infinity,count=0;
    for(const h of targetHits){while(i<ivs.length&&ivs[i][0]<=h.atMs){furthest=Math.max(furthest,ivs[i][1]);i++;}if(h.atMs<furthest)count++;}
    if(count)exposure.set(id,(exposure.get(id)||0)+count);
  }
  const targetConditions=[...exposure].map(([id,count])=>({id,name:name(id),percent:100*count/hits.length}));
  return {observedMs,targets:[...targets.values()],music,playerConditions,targetConditions};
}

