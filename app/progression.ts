import type { Run, Meta, Result, OwnedGear, JobKey, BattleEnemy } from "./game-types.ts";
import { questProgressFor } from "./game-rules.ts";
import { FINAL_TITLE } from "./wardrobe.ts";
import { lostSupplies, recoverLostSupply, type LostSupplyId } from "./grave-supplies.ts";
export const lostGear=(run:Run)=>[...run.inventory,...Object.values(run.equipment).filter((item):item is OwnedGear=>Boolean(item))].filter(item=>!item.loaned);
export const titleFor=(mastery:number)=>mastery>=30?"百景を越えた者":mastery>=15?"深層の常連":mastery>=5?"坑道の熟練者":"駆け出し探索者";
export const bossArchiveKey=(floor:number)=>`boss-${floor}`;
export function recordBestiary(meta:Meta,run:Pick<Run,"floor"|"testMode">,enemy:BattleEnemy,defeated=false):Meta{
  if(run.testMode||enemy.graveEater)return meta;
  if(enemy.boss&&(run.floor<10||run.floor>100||run.floor%10!==0))return meta;
  const key=enemy.boss?bossArchiveKey(run.floor):enemy.catalogId;
  const prior=meta.bestiary[key];
  if(!defeated&&prior!==undefined)return meta;
  return {...meta,bestiary:{...meta.bestiary,[key]:(prior??0)+Number(defeated)},
    deepestSafeFloor:enemy.boss&&defeated?Math.max(meta.deepestSafeFloor,Math.min(91,run.floor+1)):meta.deepestSafeFloor};
}
export function questMasteryBonus(run:Run,reason:Result["reason"]){
  if(run.testMode||run.route!=="normal"||reason==="abandon")return 0;
  const progress=questProgressFor(run);
  return Number(progress.target>0&&progress.complete);
}
export function updateMetaAfterRun(meta:Meta,run:Run,reason:Result["reason"],score:number):Meta {
  const unlocked=[...meta.unlocked];
  const defeatedFirstBoss=(meta.bestiary[bossArchiveKey(10)]??0)>0||
    run.route==="normal"&&(run.floor>10||run.floor===10&&run.bosses>0);
  if(!run.testMode&&defeatedFirstBoss&&!unlocked.includes("knight"))unlocked.push("knight");
  for(const [floor,job] of [[20,"sage"],[50,"samurai"],[80,"alchemist"]] as [number,JobKey][])if(run.floor>=floor&&!unlocked.includes(job))unlocked.push(job);
  // The three arrival-based jobs can be unlocked by a test, not the boss-defeat reward.
  if(run.testMode)return {...meta,unlocked};
  const mastery={...meta.mastery,[run.job]:(meta.mastery[run.job]??0)+Math.max(1,Math.ceil(run.floor/10))+questMasteryBonus(run,reason)},value=mastery[run.job]??0;
  const title=titleFor(value),lost=lostGear(run);
  return {...meta,bestFloor:Math.max(meta.bestFloor,run.floor),bestScore:Math.max(meta.bestScore,score),totalKills:meta.totalKills+run.kills,
    cleared:meta.cleared||reason==="clear",unlocked,mastery,titles:[...new Set([...meta.titles,title,...(reason==="clear"?[FINAL_TITLE.ja]:[])])],
    itemDiscovery:reason==="clear"&&run.relics.includes("r10")?{...meta.itemDiscovery,r10:Math.max(1,meta.itemDiscovery.r10??0)}:meta.itemDiscovery,
    grave:reason==="dead"?graveFromRun(run):meta.grave,
    jobBest:{...meta.jobBest,[run.job]:Math.max(meta.jobBest[run.job]??0,run.floor)}};
}
export function recoverGraveItem(run:Run,uid:number):Run {
  const item=run.recovery.find(item=>item.uid===uid);
  if(!item||run.phase!=="recoveryChoice"||run.inventory.length>=8)return run;
  return {...run,phase:"explore",recovery:[],nextUid:run.nextUid+1,inventory:[...run.inventory,{...item,uid:run.nextUid}],message:"遺品「"+item.name+"」を回収した。",notice:undefined};
}

/** Build a grave without changing the player's run or existing meta. */
export function graveFromRun(run:Run):Meta["grave"] {
  const items=lostGear(run),supplies=lostSupplies(run);
  return items.length||supplies.length?{floor:run.floor,items,supplies}:null;
}

/** Prepare both halves of recovery together; callers must persist them atomically. */
export function prepareGraveRecovery(run:Run,meta:Meta,choice:{gearUid:number}|{supplyId:LostSupplyId}|{abandon:true}):{run:Run;meta:Meta}|null {
  if(run.phase!=="recoveryChoice"||!meta.grave||meta.grave.floor!==run.floor)return null;
  let next:Run=run;
  if("gearUid" in choice){
    if(!meta.grave.items.some(item=>item.uid===choice.gearUid))return null;
    next=recoverGraveItem(run,choice.gearUid);
  } else if("supplyId" in choice){
    if(!meta.grave.supplies?.some(item=>item.id===choice.supplyId)||!run.recoverySupplies?.some(item=>item.id===choice.supplyId))return null;
    const recovered=recoverLostSupply(run,choice.supplyId);
    if(recovered===run)return null;
    next={...recovered,phase:"explore",recovery:[],message:"遺品を1つ回収した。",notice:undefined};
  } else next={...run,phase:"explore",recovery:[],message:"遺品を残して先へ進んだ。",notice:undefined};
  if(next===run)return null;
  return {run:{...next,recoverySupplies:[]},meta:{...meta,grave:null}};
}
