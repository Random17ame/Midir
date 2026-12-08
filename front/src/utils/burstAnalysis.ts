import type { ComparisonPlayer, ComparisonEvent } from './burstComparisonExport';
import { isExcludedBurstSkill } from './burstLeaderboard';
import { relevantPlayerCondition, relevantTargetCondition } from './burstConditions';
import { SONGS, type BurstContext } from './burstContext';
export { burstContext, type BurstContext } from './burstContext';

const scored=(e:ComparisonEvent)=>!isExcludedBurstSkill(e.skillId)&&!e.excluded;
function median(v:number[]):number|null{return v.length?(v[Math.floor((v.length-1)/2)]+v[Math.floor(v.length/2)])/2:null}
export interface SequenceTrend { skills:number[]; players:string[]; occurrences:number; counts:{name:string;count:number}[]; medianGapsMs:[number,number] }
export interface SkillComparison {id:number; name:string; aDamage:number; bDamage:number; aHits:number; bHits:number; aMedian:number|null; bMedian:number|null; aSamples:number; bSamples:number }
export interface ContextComparison { name:string; measure:string; a:number|null; b:number|null; delta:number|null; significant:boolean }
export interface PairAnalysis { skills:SkillComparison[]; notes:string[]; focus:'rotation'|'conditions'|'gear'|'damage'|'none'; conditions:ContextComparison[]; rotationNoteCount?:number; secondaryFocus?:'conditions'|'gear'|'damage'; takeaway?:string }
const materialCount=(x:number,y:number)=>Math.abs(x-y)>=2&&Math.abs(x-y)>=0.25*Math.max(x,y);
const signed=(n:number)=>`${n>=0?'+':''}${n.toFixed(1)}`;
const amount=(n:number)=>Math.round(n).toLocaleString('en-US');
const materialSkill=(s:SkillComparison,a:ComparisonPlayer,b:ComparisonPlayer,share:number)=>
  (a.damage>0&&s.aDamage>=share*a.damage)||(b.damage>0&&s.bDamage>=share*b.damage);
type SkillStats = {id:number;name:string;damage:number;hits:number;median:number|null;samples:number};
export interface PreparedBurstPlayer {
  player:ComparisonPlayer; skills:Map<number,SkillStats>;
  firstHits:Map<number,number>; transitions:Map<string,number[]>; sequences:Map<string,[number,number][]>;
}
/** One pass over each player's hits. Explicit activation markers are retained
 * in the report, but never interpreted as part of the leaderboard comparison. */
export function prepareBurstAnalysis(player:ComparisonPlayer):PreparedBurstPlayer {
  const skills=new Map<number,SkillStats>();
  const samples=new Map<number,number[]>();
  const firstHits=new Map<number,number>();
  for(const s of player.skills)if(!isExcludedBurstSkill(s.id)&&!s.excluded&&s.hits>0)skills.set(s.id,{id:s.id,name:s.name,damage:s.damage,hits:s.hits,median:null,samples:0});
  const hits=player.events.filter(e=>e.kind==='hit'&&scored(e)&&Number.isFinite(e.t)&&Number.isFinite(e.skillId)).sort((a,b)=>a.t-b.t);
  for(const hit of hits){
    if(hit.skillId<=0)continue;
    if(!firstHits.has(hit.skillId))firstHits.set(hit.skillId,hit.t);
    if(hit.critical===false&&Number.isFinite(hit.damage)){
      const values=samples.get(hit.skillId)||[];values.push(hit.damage!);samples.set(hit.skillId,values);
    }
  }
  for(const [id,values] of samples){const s=skills.get(id);if(s){s.samples=values.length;s.median=median(values.sort((a,b)=>a-b));}}
  // Collapse consecutive hits of the same skill, not into casts, but to avoid
  // a multi-hit skill inventing many adjacent skill transitions. Ties with
  // distinct skills break the ordered chain rather than imposing an order.
  const transitions=new Map<string,number[]>(),sequences=new Map<string,[number,number][]>();
  let chain:{id:number;first:number;last:number}[]=[];
  for(let i=0;i<hits.length;){
    let j=i+1;while(j<hits.length&&hits[j].t===hits[i].t)j++;
    const id=hits[i].skillId,t=hits[i].t;
    if(id<=0||hits.slice(i,j).some(h=>h.skillId!==id)){chain=[];i=j;continue;}
    const last=chain[chain.length-1];
    if(last&&last.id===id){last.last=t;i=j;continue;}
    if(last&&t-last.last>3000)chain=[];
    const prev=chain[chain.length-1],prior=chain[chain.length-2];
    if(prev){const key=`${prev.id},${id}`,row=transitions.get(key)||[];row.push(t-prev.last);transitions.set(key,row);}
    if(prior&&prev&&prior.id!==id){const key=`${prior.id},${prev.id},${id}`,row=sequences.get(key)||[];row.push([prev.first-prior.last,t-prev.last]);sequences.set(key,row);}
    chain.push({id,first:t,last:t});if(chain.length>2)chain.shift();i=j;
  }
  for(const values of transitions.values())values.sort((a,b)=>a-b);
  return {player,skills,firstHits,transitions,sequences};
}
function sharedPreparedSequences(players:PreparedBurstPlayer[]):SequenceTrend[]{
  const result=new Map<string,{counts:{name:string;count:number}[];gaps:[number,number][]}>();
  for(const p of players)for(const [key,gaps] of p.sequences){
    const row=result.get(key)||{counts:[],gaps:[]};row.counts.push({name:p.player.name,count:gaps.length});for(const gap of gaps)row.gaps.push(gap);result.set(key,row);
  }
  return [...result.entries()].filter(([,r])=>r.counts.length>=2).sort((a,b)=>b[1].counts.length-a[1].counts.length||b[1].gaps.length-a[1].gaps.length||a[0].localeCompare(b[0])).slice(0,8).map(([key,r])=>({skills:key.split(',').map(Number),players:r.counts.map(c=>c.name),counts:r.counts,occurrences:r.gaps.length,medianGapsMs:[median(r.gaps.map(g=>g[0]).sort((a,b)=>a-b))!,median(r.gaps.map(g=>g[1]).sort((a,b)=>a-b))!]}));
}
export function sharedSequences(players:ComparisonPlayer[]):SequenceTrend[]{return sharedPreparedSequences(players.map(prepareBurstAnalysis));}
function compareConditions(ac:BurstContext|undefined,bc:BurstContext|undefined):ContextComparison[]{
  const rows:ContextComparison[]=[];
  const push=(name:string,measure:string,a:number|null,b:number|null,threshold:number,eligible=true)=>{
    const delta=a!==null&&b!==null?a-b:null;
    rows.push({name,measure,a,b,delta,significant:eligible&&delta!==null&&Math.abs(delta)>=threshold});
  };
  if(!ac||!bc)return rows;
  for(const song of SONGS){
    const x=ac.music.find(m=>m.id===song.id),y=bc.music.find(m=>m.id===song.id);
    if(!x&&!y)continue;
    push(song.name,'Active time %',ac.observedMs?100*(x?.coveredMs||0)/ac.observedMs:null,bc.observedMs?100*(y?.coveredMs||0)/bc.observedMs:null,10);
    for(const [key,label] of song.metrics){
      const m=x?.metrics.find(v=>v.key===key),n=y?.metrics.find(v=>v.key===key);
      if(m||n)push(song.name,`${label} %`,m?.average??null,n?.average??null,5,!!m&&!!n&&m.coveredMs>=5000&&n.coveredMs>=5000);
    }
  }
  for(const [left,right,measure] of [[ac.playerConditions,bc.playerConditions,'Player active time %'],[ac.targetConditions,bc.targetConditions,'Boss hit exposure %']] as const){
    const l=left||[],r=right||[];
    const ids=new Set([...l,...r].map(c=>c.id));
    for(const id of ids){
      if(!(measure==='Player active time %'?relevantPlayerCondition(id):relevantTargetCondition(id)))continue;
      if(measure==='Player active time %'&&SONGS.some(s=>s.id===id))continue;
      const x=l.find(c=>c.id===id),y=r.find(c=>c.id===id);
      push(x?.name||y?.name||`Condition ${id}`,measure,x?.percent??0,y?.percent??0,10);
    }
  }
  return rows.sort((x,y)=>Number(y.significant)-Number(x.significant)||Math.abs(y.delta??0)-Math.abs(x.delta??0)||x.name.localeCompare(y.name));
}
/** Compare skill choice, raw hit counts and ordered damage patterns only. */
function compareHitPatterns(ap:PreparedBurstPlayer,bp:PreparedBurstPlayer,skills:SkillComparison[]):string[] {
  const a=ap.player,b=bp.player;
  const notes:string[]=[];
  const name=(id:number)=>ap.skills.get(id)?.name||bp.skills.get(id)?.name||`Skill ${id}`;
  for(const s of skills){
    if(s.id<=0)continue;
    const exclusive=(s.aHits===0)!==(s.bHits===0);
    if(!materialCount(s.aHits,s.bHits)&&!(exclusive&&materialSkill(s,a,b,0.1)))continue;
    const more=s.aHits>s.bHits?a:b,less=more===a?b:a;
    const count=Math.abs(s.aHits-s.bHits),moreDamage=more===a?s.aDamage:s.bDamage,lessDamage=more===a?s.bDamage:s.aDamage;
    notes.push(`${more.name} landed ${count} more ${s.name} hit${count===1?'':'s'} than ${less.name} (${Math.max(s.aHits,s.bHits)} vs ${Math.min(s.aHits,s.bHits)}). Skill totals: ${amount(moreDamage)} vs ${amount(lessDamage)} damage.`);
  }
  // A one-off reversal of the first damaging hits of material shared skills
  // is worth noting even when frequency is identical. Do not order ties.
  const shared=skills.filter(s=>s.id>0&&s.aHits>0&&s.bHits>0&&materialSkill(s,a,b,0.1)&&ap.firstHits.has(s.id)&&bp.firstHits.has(s.id));
  const reversals=new Set<number>();
  for(let i=0;i<shared.length;i++)for(let j=i+1;j<shared.length;j++){
    const x=shared[i].id,y=shared[j].id;
    const l=ap.firstHits.get(x)!-ap.firstHits.get(y)!,r=bp.firstHits.get(x)!-bp.firstHits.get(y)!;
    if(l*r<0){reversals.add(x);reversals.add(y);}
  }
  if(reversals.size){const order=(p:PreparedBurstPlayer)=>{
    const groups=new Map<number,string[]>();
    for(const id of [...reversals].sort((x,y)=>p.firstHits.get(x)!-p.firstHits.get(y)!||x-y)){const at=p.firstHits.get(id)!;const row=groups.get(at)||[];row.push(name(id));groups.set(at,row);}
    return [...groups.values()].map(row=>row.join(' + ')).join(' → ');
  };
    notes.push(`Different first-hit order: ${a.name}: ${order(ap)}; ${b.name}: ${order(bp)}.`);}
  for(const key of new Set([...ap.transitions.keys(),...bp.transitions.keys()])){
    const l=ap.transitions.get(key)||[],r=bp.transitions.get(key)||[],seq=key.split(',').map(Number).map(name).join(' → ');
    if(materialCount(l.length,r.length))notes.push(`${l.length>r.length?a.name:b.name} had the hit sequence ${seq} ${Math.abs(l.length-r.length)} more times (${l.length} vs ${r.length}, ${a.name} / ${b.name}).`);
    if(l.length>=2&&r.length>=2){const lm=median(l)!,rm=median(r)!;if(Math.abs(lm-rm)>=750&&Math.abs(lm-rm)>=0.25*Math.max(lm,rm))notes.push(`${lm<rm?a.name:b.name} had a ${(Math.abs(lm-rm)/1000).toFixed(2)}s shorter hit gap for ${seq} (${(lm/1000).toFixed(2)}s vs ${(rm/1000).toFixed(2)}s, ${a.name} / ${b.name}).`);}
  }
  for(const key of new Set([...ap.sequences.keys(),...bp.sequences.keys()])){
    const l=ap.sequences.get(key)?.length||0,r=bp.sequences.get(key)?.length||0;
    if(materialCount(l,r))notes.push(`${l>r?a.name:b.name} had the hit sequence ${key.split(',').map(Number).map(name).join(' → ')} ${Math.abs(l-r)} more times (${l} vs ${r}, ${a.name} / ${b.name}).`);
  }
  return notes;
}

/** Secondary damage-strength observations are independent of rank. */
function compareHitStrength(a:ComparisonPlayer,b:ComparisonPlayer,skills:SkillComparison[],hasPatternDifferences:boolean) {
  // Rotation first; report a secondary strength gap at 20% across a majority
  // of comparable skills (at least two), or 30% for an individual skill.
  // Count comparable skills without a gap too, so an outlier cannot masquerade
  // as an across-the-board increase. Prefer noncritical medians to raw averages.
  const comparable=skills.flatMap(s=>{
    if(s.id<=0||!s.aHits||!s.bHits||!materialSkill(s,a,b,0.05))return [];
    const noncrit=s.aSamples>=2&&s.bSamples>=2&&s.aMedian!==null&&s.bMedian!==null;
    const x=noncrit?s.aMedian!:s.aDamage/s.aHits,y=noncrit?s.bMedian!:s.bDamage/s.bHits;
    if(!Number.isFinite(x)||!Number.isFinite(y)||Math.min(x,y)<=0)return [];
    const ratio=Math.max(x,y)/Math.min(x,y);
    return [{ratio,side:x>=y?'a':'b',supported:noncrit||Math.min(s.aHits,s.bHits)>=3,note:`${x>y?a.name:b.name} dealt ${((ratio-1)*100).toFixed(0)}% more ${s.name} damage per hit (${noncrit?'median noncritical':'average'}: ${amount(x)} vs ${amount(y)}, ${a.name} / ${b.name}).`}];
  });
  const supported=comparable.filter(h=>h.supported);
  const perHit=comparable.filter(h=>h.ratio>=1.2);
  const broadSide=['a','b'].find(side=>{
    const matching=supported.filter(h=>h.side===side&&h.ratio>=1.2).length;
    return matching>=2&&matching>supported.length/2;
  });
  const hitFindings=hasPatternDifferences?perHit.filter(h=>h.supported&&(h.ratio>=1.3||h.side===broadSide)):perHit;
  return {supported,hitFindings};
}

/** Compare cached player statistics; keep the report about hit differences. */
function comparePreparedPair(ap:PreparedBurstPlayer,bp:PreparedBurstPlayer):PairAnalysis {
  const a=ap.player,b=bp.player;
  const ids=new Set([...ap.skills.keys(),...bp.skills.keys()]);
  const skills=[...ids].map(id=>{
    const x=ap.skills.get(id),y=bp.skills.get(id);
    return {id,name:x?.name||y?.name||`Skill ${id}`,aDamage:x?.damage||0,bDamage:y?.damage||0,aHits:x?.hits||0,bHits:y?.hits||0,aMedian:x?.median??null,bMedian:y?.median??null,aSamples:x?.samples||0,bSamples:y?.samples||0};
  }).sort((x,y)=>Math.max(y.aDamage,y.bDamage)-Math.max(x.aDamage,x.bDamage)||x.id-y.id);
  const notes=compareHitPatterns(ap,bp,skills);
  const rotationNoteCount=notes.length;
  const ac=a.context,bc=b.context;
  const {supported,hitFindings}=compareHitStrength(a,b,skills,rotationNoteCount>0);
  const rotationTakeaway = 'Compare the damage patterns in both directions; a higher score does not automatically mean a better rotation.';
  if(rotationNoteCount&&!hitFindings.length)return {skills,notes,focus:'rotation',conditions:[],takeaway:rotationTakeaway};
  const conditions=compareConditions(ac,bc),material=conditions.filter(c=>c.significant);
  const sameTarget=!!ac&&!!bc&&ac.targets.length===1&&bc.targets.length===1&&ac.targets[0].raceId>0&&ac.targets[0].raceId===bc.targets[0].raceId;
  // In a reconstructed context, absent conditions count as zero coverage.
  const hasContext=!!ac&&!!bc;
  let secondaryFocus:'conditions'|'gear'|'damage'|undefined;
  if(material.length&&hitFindings.length){
    secondaryFocus='conditions';
    for(const c of material)notes.push(`Significant difference in ${c.name} (${c.measure}): ${signed(c.delta!)} percentage points (${a.name} − ${b.name}).`);
  }else if(hitFindings.length){
    if(sameTarget&&hasContext){secondaryFocus='gear';notes.push('Likely gear/build difference.');}
    else {secondaryFocus='damage';if(!sameTarget)notes.push('Different or unknown boss targets.');}
  }
  notes.push(...hitFindings.map(h=>h.note));
  if(rotationNoteCount)return {skills,notes,focus:'rotation',conditions,rotationNoteCount,secondaryFocus,takeaway:rotationTakeaway};
  if(secondaryFocus){
    const coverage=(side:'a'|'b',p:ComparisonPlayer)=>p.damage>0&&skills.reduce((sum,s)=>sum+(s.aHits>0&&s.bHits>0?(side==='a'?s.aDamage:s.bDamage):0),0)>=0.75*p.damage;
    const similarHits=skills.reduce((sum,s)=>sum+Math.min(s.aHits,s.bHits),0)>=3&&coverage('a',a)&&coverage('b',b);
    const lower=a.damage<b.damage?a:b.damage<a.damage?b:null;
    const strongerSide=lower===a?'b':lower===b?'a':null;
    const strengthGap=!!strongerSide&&supported.some(h=>h.side===strongerSide&&h.ratio>=1.2);
    const takeaway=similarHits&&lower&&strengthGap
      ? `${lower.name} had a similar damaging skill mix and hit frequency. The hit-strength gap is not a reason to assume a worse rotation.`
      : undefined;
    return {skills,notes,focus:secondaryFocus,conditions,takeaway};
  }
  // Keep a useful direct comparison when pattern and strength differences are small.
  for(const s of skills){
    if(!materialSkill(s,a,b,0.05)||Math.abs(s.aDamage-s.bDamage)<0.2*Math.max(s.aDamage,s.bDamage))continue;
    notes.push(`${s.aDamage>s.bDamage?a.name:b.name} dealt ${amount(Math.abs(s.aDamage-s.bDamage))} more ${s.name} damage (${s.aHits} vs ${s.bHits} hits, ${a.name} / ${b.name}).`);
  }
  if(!notes.length)notes.push('No major differences in damaging skill mix, hit frequency, hit order or hit strength.');
  return {skills,notes,focus:notes.length===1&&notes[0].startsWith('No major')?'none':'damage',conditions:[],takeaway:undefined};
}

export function compareBurstPair(a:ComparisonPlayer,b:ComparisonPlayer):PairAnalysis{return comparePreparedPair(prepareBurstAnalysis(a),prepareBurstAnalysis(b));}
/** Export path: exactly one player preprocessing pass per selected player. */
export function buildBurstAnalysis(players:ComparisonPlayer[]){
  const prepared=players.map(prepareBurstAnalysis);
  const pairs=prepared.flatMap((a,i)=>prepared.slice(i+1).map((b,j)=>({a:i,b:i+j+1,...comparePreparedPair(a,b)})));
  return {pairs,trends:sharedPreparedSequences(prepared)};
}
