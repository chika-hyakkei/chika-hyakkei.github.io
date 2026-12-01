import { pathToFileURL } from "node:url";
import { JOB_IDS } from "../shared/jobs.ts";
import { createRun } from "../app/run-factory.ts";
import { descendTo, stepDungeon } from "../app/exploration.ts";
import { buyFromMerchant, equipFromBag, inventoryBlocksGear, merchantOffers, sellToMerchant } from "../app/shop-rules.ts";
import { atIntroExit, firstDescentRewards, relicOffers, SKILL_COSTS, stats, supplyUnavailableReason, W } from "../app/game-rules.ts";
import { forecastEnemyTurn, resolveBattleAction, resolveEnemyTurn, resolveSupply } from "../app/battle-engine.ts";
import { BOSS_TACTICS, monsterRecordFor } from "../app/monsters.ts";
import { ENEMY_IMPACT_DELAY_MS, PLAYER_IMPACT_DELAY_MS } from "../app/battle-presentation.ts";

const directions=[[0,-1],[-1,0],[0,1],[1,0]];
const builds={
 attack:{atk:5,def:2,hp:.25,mp:.4,passives:{critical:2,lastStand:1.3}},
 guard:{atk:2.5,def:5,hp:.4,mp:.45,passives:{guardCounter:1.6,statusResist:.85}},
 sustain:{atk:3.4,def:3,hp:.4,mp:.55,passives:{vampire:1.55,mpFlow:2.2}},
};
const checkpoints=[3,10,20,30,40,50,60,70,80,90,100];
const gearKinds=["weapon","armor","accessory"];
const key=({x,y})=>y*W+x;

function gearValue(item,build){
 if(!item)return 0;
 return (item.atk??0)*build.atk+(item.def??0)*build.def+(item.hp??0)*build.hp+(item.mp??0)*build.mp
  +(build.passives[item.passive]??.16)*(item.passiveValue??0);
}

function prepareEquipment(run,build){
 for(const kind of gearKinds){
  const upgraded=run.inventory.filter(item=>item.kind===kind).reduce(
   (best,item)=>gearValue(item,build)>gearValue(best,build)?item:best,run.equipment[kind]);
  if(upgraded&&upgraded!==run.equipment[kind])run=equipFromBag(run,upgraded.uid);
 }
 return run;
}

function trade(run,build){
 run=prepareEquipment(run,build);
 for(const item of run.inventory)run=sellToMerchant(run,item.uid);
 run=buyFromMerchant(run,"potion").run;
 const upgrades=merchantOffers(run.floor).map(item=>({item,benefit:gearValue(item,build)-gearValue(run.equipment[item.kind],build)}))
  .filter(offer=>offer.benefit>0).sort((a,b)=>b.benefit/b.item.price-a.benefit/a.item.price);
 for(const {item} of upgrades){
  if(item.price>run.gold||inventoryBlocksGear(run,item))continue;
  run=buyFromMerchant(run,item).run;
 }
 return {...run,phase:"explore"};
}

// Search only tiles the same player can already see. Frontier cells extend the revealed map.
function nextStep(run,visit,shopped,chestsOnFloor,style){
 const queue=[{...run.player,steps:0,direction:null}],visited=new Set([key(run.player)]);
 let best=null,score=-Infinity;
 const statsNow=stats(run),low=run.hp/statsNow.maxHp<.36;
 for(const current of queue){
  const {x,y,steps,direction}=current,tile=run.map[y][x],index=key(current);
  const frontier=directions.some(([dx,dy])=>run.seen[y+dy]?.[x+dx]===false);
  if(direction){
   let value=-Infinity;
   if(tile==="S"&&!shopped)value=30;
   if(tile==="$"&&!run.opened.includes(index))value=chestsOnFloor<2?(low?17:24):11;
   if(tile===">")value=low?30:chestsOnFloor===0?16:25;
   if(frontier)value=Math.max(value,style==="guard"?12:10);
   const candidate=value-steps*.58-(visit.get(index)??0)*2;
   if(candidate>score){score=candidate;best=direction;}
  }
  for(const [dx,dy] of directions){
   const next={x:x+dx,y:y+dy},id=key(next);
   if(!run.seen[next.y]?.[next.x]||run.map[next.y]?.[next.x]==="#"||visited.has(id))continue;
   visited.add(id);
   queue.push({...next,steps:steps+1,direction:direction??[dx,dy]});
  }
 }
 if(best)return best;
 return directions.filter(([dx,dy])=>run.map[run.player.y+dy]?.[run.player.x+dx]&&run.map[run.player.y+dy][run.player.x+dx]!=="#")
  .sort(([ax,ay],[bx,by])=>(visit.get(key({x:run.player.x+ax,y:run.player.y+ay}))??0)-(visit.get(key({x:run.player.x+bx,y:run.player.y+by}))??0))[0];
}

function actionFor(run,readWarnings,lastAction){
 const enemy=run.battle,{maxHp,atk}=stats(run);
 const ratio=run.hp/maxHp,weak=run.hp<Math.max(8,maxHp*.38),boss=enemy.boss;
 const skill1=run.mp>=SKILL_COSTS[run.job][0],skill2=run.mp>=SKILL_COSTS[run.job][1];
 const has=(id)=>!supplyUnavailableReason(run,id);
 const trait=(boss?BOSS_TACTICS[run.floor]?.trait:undefined)??monsterRecordFor(enemy.catalogId).trait;
 const plan=readWarnings?forecastEnemyTurn(run):null;
 const danger=plan?plan.hit[1]+plan.ongoing:0;
 const vulnerable=readWarnings?(enemy.intent!=="guard"):true;
 const calm=readWarnings&&danger<maxHp*.16;
 const strongHeal=skill1&&(run.job==="priest"||run.job==="sage")?"skill1":skill2&&run.job==="alchemist"?"skill2":null;
 const reliableAttack=enemy.hp<=Math.max(1,atk-enemy.def)*.55&&!run.statuses.some(s=>s.kind==="blind"||s.kind==="paralysis");
 if(readWarnings&&reliableAttack&&vulnerable)return "attack";
 if(readWarnings&&run.bombs&&vulnerable&&(enemy.hp<=Math.max(24,Math.ceil(enemy.maxHp*.38)+run.floor)*.55||boss&&ratio>.6))return "bomb";
 if(strongHeal&&(ratio<(calm?.77:.56))&&danger<Math.max(run.hp,maxHp*.54))return strongHeal;
 if(run.potions&&(weak||calm&&ratio<.56||run.statuses.length>=2)&&danger<Math.min(maxHp,run.hp+Math.max(18,Math.ceil(maxHp*.45))))return "potion";
 if(readWarnings&&weak&&!boss&&danger>=run.hp&&has("c7"))return "c7";
 if(readWarnings&&enemy.intent==="heavy"&&plan.guarded[1]+plan.ongoing<run.hp&&(danger>maxHp*.31||danger>=run.hp)&&lastAction!=="guard"){
  if(skill2&&run.job==="knight"&&danger>maxHp*.6)return "skill2";
  if(skill2&&run.job==="samurai"&&danger>maxHp*.6)return "skill2";
  return "guard";
 }
 if(readWarnings&&enemy.intent==="status"&&ratio>.48&&lastAction!=="guard"&&!run.statuses.length&&enemy.hp>atk*2)return "guard";
 if(readWarnings&&calm&&run.statuses.some(s=>s.kind==="curse")&&has("c8"))return "c8";
 if(readWarnings&&calm&&run.statuses.some(s=>s.kind==="bleed")&&has("c9"))return "c9";
 if(readWarnings&&calm&&run.statuses.length&&has("c2"))return "c2";
 if(readWarnings&&calm&&run.mp<4&&has("c10"))return "c10";
 if(vulnerable){
  if(run.bombs&&(boss||weak))return "bomb";
  if(readWarnings&&trait!=="magicMirror"&&(boss||weak)){
   for(const supply of (trait==="fireAbsorb"?["c5","c6"]:["c5","c6","c4"]))if(has(supply))return supply;
  }
  if(run.job==="mage"&&(!readWarnings||trait!=="magicMirror")){
   if(skill2&&readWarnings&&trait==="fireAbsorb")return "skill2";
   if(skill1&&(!readWarnings||trait!=="fireAbsorb"))return "skill1";
   if(skill2&&boss)return "skill2";
  }
  if(run.job==="sage"&&skill2&&(!readWarnings||trait!=="magicMirror"))return "skill2";
  if(!["priest","mage","sage"].includes(run.job)&&skill1&&(enemy.hp>atk||boss))return "skill1";
 }
 return "attack";
}

export function simulateCampaign(seed,job,buildName="attack",readWarnings=true,{intro=false}={}){
 const build=builds[buildName];
 let run=createRun(job,1,seed,"AUDIT",`audit-${seed}-${job}`,intro);
 let steps=0,turns=0,encounters=0,shopVisits=0,cause=null,lastAction=null,shopped=false,visits=new Map();
 let floorChestStart=0,resourceLessTurns=0,waitMs=0,turnsInBattle=0;
 const reached={1:{level:1,hp:run.hp,potions:1}}, defeatedBosses=[];
 for(let event=0;event<20000;event++){
  const previousFloor=run.floor,previousPhase=run.phase;
  if(run.phase==="explore"&&atIntroExit(run)){
   const item=firstDescentRewards().reduce((best,choice)=>gearValue(choice,build)>gearValue(best,build)?choice:best,null);
   if(item)run=equipFromBag({...run,nextUid:run.nextUid+1,inventory:[...run.inventory,{...item,uid:run.nextUid}]},run.nextUid);
   run=descendTo(run,4);
  }else if(run.phase==="explore"){
   run=prepareEquipment(run,build);
   const next=nextStep(run,visits,shopped,run.chestsOpened-floorChestStart,buildName);
   if(!next){cause="unreachable";break;}
   visits.set(key(run.player),(visits.get(key(run.player))??0)+1);
   run=stepDungeon(run,...next);
   steps++;
   if(run.phase==="battle"){encounters++;lastAction=null;turnsInBattle=0;}
  }else if(run.phase==="shop"){
   run=trade(run,build);
   if(!shopped)shopVisits++;
   shopped=true;
  }else if(run.phase==="battle"){
   if(++turnsInBattle>100){cause="stalemate";break;}
   const action=actionFor(run,readWarnings,lastAction);
   if(!run.potions&&run.hp/stats(run).maxHp<.4)resourceLessTurns++;
   lastAction=action;
   const outcome=action.startsWith("c")?resolveSupply(run,action):resolveBattleAction(run,action);
   run=outcome.run;
   turns++;
   waitMs+=PLAYER_IMPACT_DELAY_MS;
   if(outcome.death){cause=outcome.death.cause;break;}
   if(outcome.victory?.boss)defeatedBosses.push(run.floor);
   const pending=run.pendingEnemyTurn;
   if(pending){
    const reply=resolveEnemyTurn({...run,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip);
    run=reply.run;
    waitMs+=ENEMY_IMPACT_DELAY_MS+210;
    if(reply.death){cause=reply.death.cause;break;}
    if(reply.victory?.boss)defeatedBosses.push(run.floor);
   }
  }else if(run.phase==="relicChoice"){
   const choices=relicOffers(run),order=buildName==="attack"?["r7","r6","r3","r4","r1","r9","r8","r5","r2"]:["r3","r4","r9","r1","r7","r8","r5","r6","r2"];
   choices.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));
   run={...run,phase:"bossChoice",relics:choices.length?[...run.relics,choices[0].id]:run.relics};
  }else if(run.phase==="bossChoice")run=descendTo(run,run.floor+1);
  else if(run.phase==="ending")break;
  else {cause="unexpected_phase";break;}
  if(run.floor!==previousFloor){
   reached[run.floor]={level:run.level,hp:run.hp,potions:run.potions};
   floorChestStart=run.chestsOpened;
   visits=new Map();shopped=false;
  }
  if(previousPhase==="battle"&&run.phase!=="battle")turnsInBattle=0;
 }
 const cleared=run.phase==="ending"&&defeatedBosses.includes(100);
 return {seed,job,build:buildName,readWarnings,intro,floor:run.floor,cleared,cause:cleared?null:cause??"step_limit",
  reached,defeatedBosses,steps,turns,encounters,shopVisits,opened:run.chestsOpened,resourceLessTurns,
  potions:run.potions,level:run.level,hp:run.hp,estimatedMinutes:(steps*.29+turns*.8+waitMs/1000)/60};
}

export function runCampaignAudit(seeds=1000,options={}){
 const jobs=options.jobs??JOB_IDS,loadouts=options.builds??Object.keys(builds),tactics=options.tactics??[false,true];
 const cohorts=[];
 for(const readWarnings of tactics)for(const job of jobs)for(const build of loadouts){
  const row={job,build,readWarnings,trials:seeds,clears:0,reached:{},deaths:{},failuresByFloor:{},deathsWithoutPotion:0,resourceLessTurns:0,
   totalMinutes:0,clearMinutes:0,shopVisits:0,opened:0};
  for(let i=1;i<=seeds;i++){
   const result=simulateCampaign(Math.imul(i,0x9e3779b1)>>>0,job,build,readWarnings,options);
   row.clears+=Number(result.cleared);
   if(result.cause){
    row.deaths[result.cause]=(row.deaths[result.cause]??0)+1;
    row.failuresByFloor[result.floor]=(row.failuresByFloor[result.floor]??0)+1;
   }
   if(["enemy","heavy","status","reflect"].includes(result.cause)&&!result.potions)row.deathsWithoutPotion++;
   row.totalMinutes+=result.estimatedMinutes;
   if(result.cleared)row.clearMinutes+=result.estimatedMinutes;
   row.shopVisits+=result.shopVisits;
   row.opened+=result.opened;
   row.resourceLessTurns+=result.resourceLessTurns;
   for(const floor of checkpoints){
    const sample=result.reached[floor];
    if(!sample)continue;
    const target=row.reached[floor]??={count:0,hp:0,potions:0,level:0};
    target.count++;target.hp+=sample.hp;target.potions+=sample.potions;target.level+=sample.level;
   }
  }
  cohorts.push(row);
 }
 return {kind:"production-campaign-audit",seeds,trials:seeds*cohorts.length,intro:Boolean(options.intro),
  route:"Production map movement, combat, drops, shops and floor transitions; deterministic bot decisions. Timing assumes 0.29 s/move and 0.8 s/decision plus animation.",
  cohorts};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const option=(name)=>process.argv.find(arg=>arg.startsWith(`--${name}=`))?.split("=")[1];
 const seeds=Number(option("seeds")??100);
 const report=runCampaignAudit(seeds,{intro:process.argv.includes("--intro"),jobs:option("job")?[option("job")]:undefined});
 const summaries=[false,true].map(readWarnings=>{
  const cohorts=report.cohorts.filter(row=>row.readWarnings===readWarnings);
  const total=cohorts.reduce((sum,row)=>sum+row.trials,0);
  return {readWarnings,total,clears:cohorts.reduce((sum,row)=>sum+row.clears,0),
   reached:Object.fromEntries(checkpoints.map(floor=>[floor,cohorts.reduce((sum,row)=>sum+(row.reached[floor]?.count??0),0)]))};
 });
 console.log(JSON.stringify(process.argv.includes("--summary")?{...report,cohorts:undefined,summaries}:{...report,summaries},null,2));
}
