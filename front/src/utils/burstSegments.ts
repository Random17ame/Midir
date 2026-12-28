import type { ComparisonEvent } from './burstComparisonExport';
import { isExcludedBurstSkill } from './burstLeaderboard';

// A fixed-resolution search keeps dense multi-hit skills from dominating the
// alignment and bounds pairwise work independently of raw hit count.
const STEP=500, BIN=1000, LENGTH=10000, BINS=LENGTH/BIN;
export interface SegmentBin { skills:{id:number;hits:number}[]; hits:number; damage:number }
export interface BurstSegment {startMs:number;endMs:number;bins:SegmentBin[];hits:number;damage:number;observations:number}
export interface SegmentMatch {a:BurstSegment;b:BurstSegment;matched:number}
interface Bucket extends SegmentBin { ids:number[] }
export interface PreparedSegments {buckets:Bucket[];windows:BurstSegment[]; peak:BurstSegment}

/** Reuse half-second aggregates to construct all half-open 1s buckets. A
 * skill appearing several times in a bucket counts once for similarity, but
 * every scored hit contributes to the displayed count and damage. */
export function prepareSegments(events:ComparisonEvent[], WINDOW=30000):PreparedSegments {
  const half=Array.from({length:WINDOW/STEP},()=>({skills:new Map<number,number>(),hits:0,damage:0}));
  const eligible:ComparisonEvent[]=[];
  for(const e of events){
    if(e.kind!=='hit'||e.excluded||isExcludedBurstSkill(e.skillId)||!Number.isFinite(e.t)||e.t<0||e.t>=WINDOW||!Number.isFinite(e.skillId)||!Number.isFinite(e.damage)||e.damage!<=0)continue;
    eligible.push(e);
    const b=half[Math.floor(e.t/STEP)];b.hits++;b.damage+=e.damage!;b.skills.set(e.skillId,(b.skills.get(e.skillId)||0)+1);
  }
  const buckets:Bucket[]=half.slice(0,-1).map((a,i)=>{
    const b=half[i+1],counts=new Map(a.skills);for(const [id,n] of b.skills)counts.set(id,(counts.get(id)||0)+n);
    const skills=[...counts].sort((x,y)=>x[0]-y[0]).map(([id,hits])=>({id,hits}));
    return {skills,hits:a.hits+b.hits,damage:a.damage+b.damage,ids:skills.map(s=>s.id).filter(id=>id>0)};
  });
  const windows=Array.from({length:(WINDOW-LENGTH)/STEP+1},(_,i)=>{
    const selected=Array.from({length:BINS},(_,j)=>buckets[i+j*BIN/STEP]);
    return {startMs:i*STEP,endMs:i*STEP+LENGTH,bins:selected.map(({skills,hits,damage})=>({skills,hits,damage})),hits:selected.reduce((n,b)=>n+b.hits,0),damage:selected.reduce((n,b)=>n+b.damage,0),observations:selected.reduce((n,b)=>n+b.ids.length,0)};
  });
  // Exact peak search, independent of the half-second alignment grid.
  // Any optimal half-open window can start at its first hit or the last
  // permitted start (20s). Keep earliest candidate on equal totals.
  eligible.sort((a,b)=>a.t-b.t);
  let left=0,right=0,total=0,best=-1,start=0;
  const starts=[...new Set([0,...eligible.map(e=>Math.min(e.t,WINDOW-LENGTH)),WINDOW-LENGTH])];
  for(const t of starts){
    while(left<right&&eligible[left].t<t)total-=eligible[left++].damage!;
    if(left===right){while(right<eligible.length&&eligible[right].t<t)right++;left=right;total=0;}
    while(right<eligible.length&&eligible[right].t<t+LENGTH)total+=eligible[right++].damage!;
    if(total>best){best=total;start=t;}
  }
  const exact=Array.from({length:BINS},()=>({skills:new Map<number,number>(),hits:0,damage:0}));
  for(const e of eligible)if(e.t>=start&&e.t<start+LENGTH){const b=exact[Math.floor((e.t-start)/BIN)];b.hits++;b.damage+=e.damage!;b.skills.set(e.skillId,(b.skills.get(e.skillId)||0)+1);}
  const bins=exact.map(b=>({skills:[...b.skills].sort((a,b)=>a[0]-b[0]).map(([id,hits])=>({id,hits})),hits:b.hits,damage:b.damage}));
  const peak={startMs:start,endMs:start+LENGTH,bins,hits:bins.reduce((n,b)=>n+b.hits,0),damage:bins.reduce((n,b)=>n+b.damage,0),observations:bins.reduce((n,b)=>n+b.skills.filter(s=>s.id>0).length,0)};
  return {buckets,windows,peak};
}
function intersection(a:number[],b:number[]):number {
  let i=0,j=0,n=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){n++;i++;j++;}else if(a[i]<b[j])i++;else j++;}return n;
}
/** Weighted ordered bucket matching (LCS), within one second of aligned
 * time. No ordering is inferred inside a bucket, including exact ties. The
 * normalized overlap ignores damage and repeated same-skill hits in a bin.
 * Best pair first; up to two further pairs must not overlap either side. */
export function matchSegments(a:PreparedSegments,b:PreparedSegments):SegmentMatch[]{
  const overlap=a.buckets.map(x=>b.buckets.map(y=>intersection(x.ids,y.ids)));
  const candidates:SegmentMatch[]=[];
  const dp=new Uint32Array((BINS+1)*(BINS+1)),stride=BINS+1;
  for(let i=0;i<a.windows.length;i++)for(let j=0;j<b.windows.length;j++){
    const x=a.windows[i],y=b.windows[j],total=x.observations+y.observations;
    if(Math.min(x.observations,y.observations)<3)continue;
    // Every non-boundary cell is overwritten on each candidate; first row and
    // column stay zero. A bucket on either side can be matched at most once.
    for(let u=1;u<=BINS;u++)for(let v=1;v<=BINS;v++){
      const w=Math.abs(u-v)<=1?overlap[i+(u-1)*BIN/STEP][j+(v-1)*BIN/STEP]:0;
      dp[u*stride+v]=Math.max(dp[(u-1)*stride+v],dp[u*stride+v-1],dp[(u-1)*stride+v-1]+w);
    }
    const matched=dp[BINS*stride+BINS];
    if(matched>=3&&2*matched>=.4*total)candidates.push({a:x,b:y,matched});
  }
  // Discount sparse matches so three coincidental observations do not beat a
  // well-supported near-match just because their overlap fraction is perfect.
  const similarity=(m:SegmentMatch)=>2*m.matched/(m.a.observations+m.b.observations)*Math.min(1,m.matched/6);
  candidates.sort((x,y)=>similarity(y)-similarity(x)||y.matched-x.matched||Math.abs(x.a.startMs-x.b.startMs)-Math.abs(y.a.startMs-y.b.startMs)||x.a.startMs-y.a.startMs||x.b.startMs-y.b.startMs);
  const disjoint=(x:BurstSegment,y:BurstSegment)=>x.endMs<=y.startMs||y.endMs<=x.startMs;
  const best:SegmentMatch[]=[];
  for(const candidate of candidates){if(best.every(m=>disjoint(m.a,candidate.a)&&disjoint(m.b,candidate.b)))best.push(candidate);if(best.length===3)break;}
  return best;
}
