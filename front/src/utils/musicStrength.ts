/** Interpreted display metrics only. Original condition metadata is retained.
 * SPDPC is a movement multiplier; Enduring Melody protective mappings are
 * provisional registry/key interpretations, not tooltip-verified units. */
export interface MusicField { key:string; label:string; short:string; unit:'%'|'stat'; ratio?:boolean }
export interface MusicSong { id:number; name:string; short:string; color:string; metrics:MusicField[] }
const field=(key:string,label:string,short=label,unit:MusicField['unit']='%',ratio=false):MusicField=>({key,label,short,unit,ratio});
export const SONGS:MusicSong[]=[
  {id:680,name:'Battlefield Overture',short:'BFO',color:'#a16b35',metrics:[field('MCMBAMAX','Max attack','Max Att'),field('MCMBBD','Bonus damage','Bonus Dmg')]},
  {id:192,name:'Vivace',short:'Vivace',color:'#7853ad',metrics:[field('LSMA','Magic attack','Magic Att'),field('MFCP','Casting speed','Cast Speed'),field('MCMLSSBBD','Bonus damage','Bonus Dmg')]},
  {id:193,name:'March Song',short:'March',color:'#487f5b',metrics:[field('SPDPC','Walk speed','Walk speed','%',true)]},
  {id:681,name:'Enduring Melody',short:'Enduring',color:'#387e9b',metrics:[field('MCMPD','Defense','Def','stat'),field('MCMPP','Protection','Prot','stat'),field('MCMPMD','Magic Defense','MDef','stat'),field('MCMPMP','Magic Protection','MProt','stat')]},
];
/** Self-contained so the offline viewer uses exactly the same decoder. */
export function readMusicMetrics(metadata:string, fields:MusicField[]) {
  const values=new Map<string,number>();
  for(const part of String(metadata||'').split(';')){
    const [key,type,value]=part.split(':');
    if(['f','i','d','8'].includes(type)&&value?.trim()&&Number.isFinite(Number(value)))values.set(key,Number(value));
  }
  return fields.flatMap(f=>{
    const raw=values.get(f.key);
    if(raw===undefined)return [];
    const value=f.ratio?(raw-1)*100:raw;
    return Number.isFinite(value)?[{...f,value}]:[];
  });
}
