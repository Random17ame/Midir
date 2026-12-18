import type { FightSummary } from '../protocols';
import { findReportEncounters } from './reportEncounters';
import { observedParticipantIds } from './sessionSaveNaming';
import { selectReportPlayers, playerNameKey, type ReportPlayerScope } from './reportPlayers';
import { resolvePlayerArcana, resolvePlayerArcanaForIds } from './arcanaEncounter';
import { getGroupMemberTargetIds } from './targetGrouping';
import { findAlbyRuns } from './albyShineseeker';
import { findFahmesStages } from './fahmesRuin';
import { getReportNaming } from './reportExportNaming';

export type ShareParticipant = { key: string; name: string; private: boolean; arcana: string[] };
export type ShareSummary = { title: string; description: string };
export type SessionShareEvidence = { clears: string[]; participants: ShareParticipant[]; families: string[] };
export const arcanaInitials = (name: string) => name && name !== 'Unknown' && name !== 'None' && name !== 'Unidentified' ? name.split(/\s+/).map(w=>w[0]).join('') : 'Unknown Arcana';
// Escape Discord markdown and neutralize links/mentions; names are data, not formatting.
export const safeDiscordText = (text: string) => text.replace(/[\r\n\x00-\x1f\x7f]/g,' ').replace(/[@<>]/g,c=>c+'\u200b').replace(/[\\`*_{}\[\]()~|>#]/g,'\\$&');
const clearLabel = (label:string):string => {
 const gate=/^Gate ([1-4]) — /.exec(label);if(gate)return `G${gate[1]}`;
 if(label.startsWith('Glenn Bearna — '))return 'Glenn Bearna';
 if(label.startsWith('Crom Bas Abyss — '))return 'Crom Bas Abyss';
 if(label.startsWith('Crom Bas — '))return 'Crom Bas';
 if(label.startsWith('Rabbie Phantasm — ') || label.startsWith('Succubus Queen · '))return 'Rabbie Phantasm';
 return '';
};
export function sessionShareEvidence(summary:FightSummary,scope:ReportPlayerScope,privateIds:readonly string[],target='',privateAll=false,privateNames:readonly string[]=[]):SessionShareEvidence {
 const selected=target?new Set(getGroupMemberTargetIds(target,summary)):undefined;
 // Use the existing recognized encounter detector, not selected arbitrary enemy names.
 const clears=findReportEncounters(summary).filter(e=>e.clear==='observed-zero-hp' && (!selected || e.entityIds.some(id=>selected.has(id)))).map(e=>clearLabel(e.label)).filter(Boolean);
 // Alby has a separate observed final-wave result. Fahmes requires a
 // fully observed 150-enemy stage and positive death evidence on all targets.
 const targets=summary.targets||{};
 for(const run of findAlbyRuns(targets))if(run.completion==='final-wave-defeated'&&(!selected||run.waveIds[4].some(id=>selected.has(id))))clears.push('Alby Shineseeker');
 for(const stage of findFahmesStages(targets))if(stage.entityIds.length===150&&stage.entityIds.every(id=>targets[id]?.seenDead&&targets[id]?.hpHistory?.some(h=>Number(h.maxHp)>0&&Number(h.currentHp)<=0))&&(!selected||stage.entityIds.every(id=>selected.has(id))))clears.push(`Fahmes Stage ${stage.stage}`);
 const ids=observedParticipantIds(summary,selected);
 const participants=selectReportPlayers(summary,scope).filter(p=>ids.has(String(p.id))).map(p=>{
  const arcana=selected?resolvePlayerArcanaForIds(p,[...selected]):resolvePlayerArcana(p,summary);
  return {key:playerNameKey(p.name),name:p.name,private:privateIds.includes(String(p.id)),arcana:arcana.identities.map(a=>arcanaInitials(a.name))};
 });
 // Recipient-only actors may have no outgoing player row in older reports.
 // Do not alter the actual report scope/evidence to list them in the preview.
 if(scope==='all') {
  const masked=new Set(privateNames.map(playerNameKey));
  for(const [id,name] of Object.entries(summary.namingParticipantNames||{}))if(name&&ids.has(id)&&!summary.players[id])participants.push({key:playerNameKey(name),name,private:privateAll||masked.has(playerNameKey(name)),arcana:[]});
 }
 return {clears,participants,families:getReportNaming(summary,target).encounters};
}
export function participantLine(rows:readonly ShareParticipant[]):string {
 const unique=new Map<string,ShareParticipant>();
 for(const p of rows){const prev=unique.get(p.key);unique.set(p.key,prev?{...prev,private:prev.private||p.private,arcana:[...new Set([...prev.arcana,...p.arcana])]}:{...p});}
 const labels:string[]=[]; const masked=new Map<string,number>();
 for(const p of unique.values()) {if(p.private){const label=p.arcana.length?p.arcana.join(' / '):'Unknown Arcana';masked.set(label,(masked.get(label)||0)+1);}else labels.push(safeDiscordText(p.name));}
 for(const [label,n] of masked)labels.push(safeDiscordText(label)+(n>1?` ×${n}`:''));
 return labels.join(' · ') || 'No verified participants';
}
function bounded(text:string,limit:number):string {return text.length<=limit?text:text.slice(0,limit-1)+'…';}
export function sessionShareSummary(rows:readonly SessionShareEvidence[],scheduled=false):ShareSummary {
 const families=[...new Set(rows.flatMap(r=>r.families))];const counts=new Map<string,number>();
 for(const r of rows)for(const clear of r.clears)counts.set(clear,(counts.get(clear)||0)+1);
 // Keep gates explicit; do not infer a complete dungeon clear by adding unrelated gates.
 const order=(label:string)=>/^G[1-4]$/.test(label)?Number(label[1]):10;
 const clearText=[...counts].sort((a,b)=>order(a[0])-order(b[0])).map(([label,n])=>`✅ ${safeDiscordText(label)}${n>1?` ×${n}`:''}`).join(' · ');
 const participants=rows.flatMap(r=>r.participants);const n=new Set(participants.map(p=>p.key)).size;
 const title=scheduled?'Scheduled Party Runs':families.length===1?families[0]:families.length?'Mixed Encounters':'Combat Report';
 return {title:bounded(title+(n?` · ${n} Player${n===1?'':'s'}`:''),256),description:bounded(`${clearText||'No confirmed encounter clears'}\n\n${participantLine(participants)}`,4000)};
}
export function boardShareSummary(arcana:string,category:string,rows:readonly {name:string;arcanaName:string}[]):ShareSummary {
 return {title:bounded(`${arcana} · ${category==='with-time-shift'?'TS Burstboard':'Leaderboard'}`,256),description:bounded(participantLine(rows.map(p=>({key:playerNameKey(p.name),name:p.name,private:false,arcana:[]}))),4000)};
}
