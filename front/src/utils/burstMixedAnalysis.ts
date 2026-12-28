import type { ComparisonPlayer } from './burstComparisonExport';
import { isExcludedBurstSkill, BURST_WINDOW_MS } from './burstLeaderboard';
export interface MixedSkill { id:number; name:string; damage:number; hits:number; }
export interface MixedMatch { a:MixedSkill; b:MixedSkill; timing:boolean; damage:boolean; }
type Evidence = MixedSkill & { times:number[] };
/** Positive material recorded hits only; not casts or skill equivalence. */
export function prepareMixedSkills(player:ComparisonPlayer):Evidence[] {
  const names=new Map(player.skills.map(s=>[s.id,s.name]));
  const skills=new Map<number,Evidence>();
  for(const e of player.events){
    if(e.kind!=='hit'||e.excluded||isExcludedBurstSkill(e.skillId)||e.skillId<=0||!Number.isFinite(e.skillId)||!Number.isFinite(e.t)||e.t<0||e.t>=(player.windowSeconds ? player.windowSeconds*1000 : BURST_WINDOW_MS)||!Number.isFinite(e.damage)||e.damage!<=0)continue;
    const s=skills.get(e.skillId)||{id:e.skillId,name:names.get(e.skillId)||`Skill ${e.skillId}`,damage:0,hits:0,times:[]};
    s.damage+=e.damage!;s.hits++;s.times.push(e.t);skills.set(s.id,s);
  }
  return [...skills.values()].filter(s=>s.damage>=player.damage*.05).map(s=>({...s,times:s.times.sort((a,b)=>a-b)}));
}
const ratio=(a:number,b:number)=>Math.min(a,b)/Math.max(a,b);
// Five quantile samples of elapsed time since first hit, independent of damage.
function timingDistance(a:Evidence,b:Evidence):number {
  let sum=0;for(let i=0;i<5;i++){const q=i/4;sum+=Math.abs((a.times[Math.round(q*(a.hits-1))]-a.times[0])-(b.times[Math.round(q*(b.hits-1))]-b.times[0]));}return sum/5;
}
export function matchMixedSkills(a:Evidence[],b:Evidence[]):MixedMatch[] {
  const candidates=a.flatMap(x=>b.flatMap(y=>{
    const count=ratio(x.hits,y.hits),value=ratio(x.damage,y.damage),distance=timingDistance(x,y);
    const timing=x.hits>=3&&y.hits>=3&&count>=.75&&x.times[x.hits-1]-x.times[0]>=2000&&y.times[y.hits-1]-y.times[0]>=2000&&distance<=2500;
    const damage=value>=.8;
    return timing||damage?[{x,y,timing,damage,timingScore:count*(1-distance/2500),value}]:[];
  }));
  type Candidate=typeof candidates[number];
  const choose=(rows:Candidate[],score:(c:Candidate)=>number)=>{
    const left=new Set<number>(),right=new Set<number>(),out:Candidate[]=[];
    rows.sort((x,y)=>score(y)-score(x)||Math.min(y.x.damage,y.y.damage)-Math.min(x.x.damage,x.y.damage)||x.x.id-y.x.id||x.y.id-y.y.id);
    for(const c of rows){if(left.has(c.x.id)||right.has(c.y.id))continue;out.push(c);left.add(c.x.id);right.add(c.y.id);if(out.length===3)break;}return out;
  };
  const timing=choose(candidates.filter(c=>c.timing),c=>c.timingScore),damage=choose(candidates.filter(c=>c.damage),c=>c.value);
  const out=new Map<string,MixedMatch>();
  const skill=({id,name,damage,hits}:Evidence):MixedSkill=>({id,name,damage,hits});
  for(const c of [...timing,...damage])out.set(`${c.x.id},${c.y.id}`,{a:skill(c.x),b:skill(c.y),timing:c.timing,damage:c.damage});
  return [...out.values()];
}
