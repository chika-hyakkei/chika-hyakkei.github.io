import { pathToFileURL } from "node:url";
import { JOB_IDS } from "../shared/jobs.ts";
import { createRun, STARTING_KITS, STARTING_KIT_MASTERY, withStartingKit, withMasteryArt } from "../app/run-factory.ts";
import { ART_MASTERY, MASTERY_ARTS, skillCost } from "../app/skills.ts";
import { descendTo, planTapStep, stepDungeon } from "../app/exploration.ts";
import { buyFromMerchant, equipFromBag, inventoryBlocksGear, merchantOffers, sellToMerchant } from "../app/shop-rules.ts";
import { atIntroExit, firstDescentRewards, relicOffers, stats, supplyUnavailableReason, SUPPLY_IDS, W } from "../app/game-rules.ts";
import { forecastEnemyTurn, resolveBattleAction, resolveEnemyTurn, resolveSupply } from "../app/battle-engine.ts";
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

export function actionFor(run,readWarnings,lastAction){
 const enemy=run.battle,{maxHp,maxMp,atk}=stats(run);
 const ratio=run.hp/maxHp,weak=run.hp<Math.max(8,maxHp*.38);
 const skill1=run.mp>=skillCost(run,0),skill2=run.mp>=skillCost(run,1);
 const healingSkill=skill1&&(run.job==="priest"||run.job==="sage")?"skill1":skill2&&run.job==="alchemist"?"skill2":null;
 if(!readWarnings){
  if(healingSkill&&ratio<.56)return healingSkill;
  if(run.potions&&(weak||run.statuses.length>=2))return "potion";
  if(run.bombs&&(enemy.boss||weak))return "bomb";
  if(run.job==="mage"&&skill1)return "skill1";
  if(run.job==="sage"&&skill2)return "skill2";
  if(!["priest","mage","sage"].includes(run.job)&&skill1&&(enemy.hp>atk||enemy.boss))return "skill1";
  return "attack";
 }
 const plan=forecastEnemyTurn(run);
 const actions=["attack","guard"];
 if(skill1)actions.push("skill1");
 if(skill2)actions.push("skill2");
 if(run.potions&&(run.hp<maxHp||run.statuses.length))actions.push("potion");
 if(run.bombs)actions.push("bomb");
 for(const supply of SUPPLY_IDS){
  if(!supplyUnavailableReason(run,supply)&&(supply!=="c7"||weak))actions.push(supply);
 }
 let best="attack",bestScore=-Infinity;
 const weight=ratio<.5?3.5:ratio<.76?2.45:1.5;
 for(const action of actions){
  // Fixed hypothetical rolls keep planning separate from the actual run's next random value.
  let score=0;
  for(const seed of [0,98765,12345678]){
   const trial={...run,seed};
   const outcome=action.startsWith("c")?resolveSupply(trial,action):resolveBattleAction(trial,action);
   let next=outcome.run,won=Boolean(outcome.victory),died=Boolean(outcome.death);
   if(next.pendingEnemyTurn){
    const pending=next.pendingEnemyTurn;
    const reply=resolveEnemyTurn({...next,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip);
    next=reply.run;won=Boolean(reply.victory);died=Boolean(reply.death);
   }
   if(died){score-=18;continue;}
   if(won){score+=2.4+next.hp/maxHp-(run.potions-next.potions)*.23-(run.bombs-next.bombs)*.2;continue;}
   if(!next.battle){score+=.26;continue;}
   const damage=(enemy.hp-next.battle.hp)/enemy.maxHp;
   const hpValue=(next.hp-run.hp)/maxHp*weight;
   const ailmentValue=(run.statuses.reduce((sum,status)=>sum+status.turns,0)-next.statuses.reduce((sum,status)=>sum+status.turns,0))*.035;
   const manaValue=(next.mp-run.mp)*.064/Math.max(1,maxMp/18)*(plan.finalFocusWindow&&run.mp<maxMp*.1?2.5:1);
   const potionCost=(run.potions-next.potions)*(ratio>.6?.49:.26);
   const bombCost=(run.bombs-next.bombs)*(enemy.boss?.17:.42);
   const supplyCost=action.startsWith("c")?.11:0;
   const danger=forecastEnemyTurn(next);
   const dangerCost=next.hp<=danger.guarded[1]+danger.ongoing?.44:0;
   const repeatCost=action==="guard"&&lastAction==="guard"&&damage<=0?.1:0;
   score+=damage*1.57+hpValue+manaValue+ailmentValue-potionCost-bombCost-supplyCost-dangerCost-repeatCost;
  }
  if(action==="guard"&&plan.hit[1]===0&&!plan.ailment&&!plan.guardFocus)score-=.12;
  if(score>bestScore){bestScore=score;best=action;}
 }
 return best;
}

// Diagnostic only: this result never enters the automated player's decision.
export function survivesPotionTurn(run){
 const start={...run,potions:Math.max(1,run.potions)};
 const result=resolveBattleAction(start,"potion");
 const pending=result.run.pendingEnemyTurn;
 if(!pending||result.death||result.run.potions===start.potions)return false;
 const reply=resolveEnemyTurn({...result.run,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip);
 return !reply.death&&reply.run.hp>0;
}

export function survivesSupplyTurn(run,id){
 if(supplyUnavailableReason(run,id))return false;
 const result=resolveSupply(run,id);
 if(result.death||result.run.hp<=0||result.run.supplies[id]===run.supplies[id])return false;
 const pending=result.run.pendingEnemyTurn;
 return !pending||!resolveEnemyTurn({...result.run,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip).death;
}
const supplyMetrics=()=>Object.fromEntries(SUPPLY_IDS.map(id=>[id,{found:0,used:0,heldOnDeath:0,usableOnDeath:0,couldSurviveWithoutPotion:0}]));

export function simulateCampaign(seed,job,buildName="attack",readWarnings=true,{intro=false,starterKit="classic",introRoute="treasure",art="standard",onFinalFloor,onFinalEntry}={}){
 const build=builds[buildName];
 let run=withStartingKit(createRun(job,1,seed,"AUDIT",`audit-${seed}-${job}`,intro),starterKit,STARTING_KIT_MASTERY);
 if(art==="mastery")run=withMasteryArt(run,MASTERY_ARTS[job].id,ART_MASTERY);
 const alternateCommand=run.masteryArt?(MASTERY_ARTS[job].slot===0?"skill1":"skill2"):null;
 let masteryArtUses=0;
 let steps=0,turns=0,encounters=0,shopVisits=0,cause=null,lastAction=null,shopped=false,visits=new Map();
 let floorChestStart=0,resourceLessTurns=0,waitMs=0,turnsInBattle=0;
 let finalFight=false,finalPhaseTwo=false;
 const potionFlow={fromChests:0,fromShops:0,used:0,emptyButPotionCouldSurvive:0,heldAndPotionCouldSurvive:0};
 const supplyFlow=supplyMetrics();
 const reached={1:{level:1,hp:run.hp,potions:1}}, defeatedBosses=[];
 for(let event=0;event<20000;event++){
  const previousFloor=run.floor,previousPhase=run.phase;
  if(run.phase==="explore"&&atIntroExit(run)){
   const item=firstDescentRewards().reduce((best,choice)=>gearValue(choice,build)>gearValue(best,build)?choice:best,null);
   if(item)run=equipFromBag({...run,nextUid:run.nextUid+1,inventory:[...run.inventory,{...item,uid:run.nextUid}]},run.nextUid);
   run=descendTo(run,4);
  }else if(run.phase==="explore"){
   run=prepareEquipment(run,build);
   let next;
   if(run.intro&&introRoute==="stairs"){
    const y=run.map.findIndex(row=>row.includes(">")),x=run.map[y]?.indexOf(">")??-1;
    const route=planTapStep(run,{x,y});
    if("step" in route)next=[route.step.x-run.player.x,route.step.y-run.player.y];
   }else next=nextStep(run,visits,shopped,run.chestsOpened-floorChestStart,buildName);
   if(!next){cause="unreachable";break;}
   visits.set(key(run.player),(visits.get(key(run.player))??0)+1);
   const stock=run.potions;
   const pack=run.supplies;
   run=stepDungeon(run,...next);
   potionFlow.fromChests+=Math.max(0,run.potions-stock);
   if(pack!==run.supplies)for(const id of SUPPLY_IDS)supplyFlow[id].found+=Math.max(0,(run.supplies[id]??0)-(pack[id]??0));
   steps++;
   if(run.phase==="battle"){encounters++;lastAction=null;turnsInBattle=0;}
  }else if(run.phase==="shop"){
   const stock=run.potions;
   run=trade(run,build);
   potionFlow.fromShops+=Math.max(0,run.potions-stock);
   if(!shopped)shopVisits++;
   shopped=true;
  }else if(run.phase==="battle"){
   if(run.floor===100&&run.battle.boss){
    if(!finalFight)onFinalEntry?.(run,{seed,job,build:buildName,readWarnings});
    finalFight=true;
    finalPhaseTwo ||= run.battle.hp*2<=run.battle.maxHp;
   }
   if(++turnsInBattle>100){cause="stalemate";break;}
   const action=actionFor(run,readWarnings,lastAction);
   const before=run;
   const noteDeath=(death)=>{
    cause=death.cause;
    for(const id of SUPPLY_IDS){
     if(!before.supplies[id])continue;
     supplyFlow[id].heldOnDeath++;
     if(supplyUnavailableReason(before,id))continue;
     supplyFlow[id].usableOnDeath++;
     if(!before.potions&&action!==id&&survivesSupplyTurn(before,id))supplyFlow[id].couldSurviveWithoutPotion++;
    }
    if(action!=="potion"&&survivesPotionTurn(before)){
     if(before.potions)potionFlow.heldAndPotionCouldSurvive++;
     else potionFlow.emptyButPotionCouldSurvive++;
    }
   };
   if(!run.potions&&run.hp/stats(run).maxHp<.4)resourceLessTurns++;
   lastAction=action;
   if(action===alternateCommand)masteryArtUses++;
   const outcome=action.startsWith("c")?resolveSupply(run,action):resolveBattleAction(run,action);
   run=outcome.run;
   if(action.startsWith("c"))supplyFlow[action].used+=(before.supplies[action]??0)-(run.supplies[action]??0);
   potionFlow.used+=Math.max(0,before.potions-run.potions);
   turns++;
   waitMs+=PLAYER_IMPACT_DELAY_MS;
   if(outcome.death){noteDeath(outcome.death);break;}
   if(outcome.victory?.boss)defeatedBosses.push(run.floor);
   const pending=run.pendingEnemyTurn;
   if(pending){
    const reply=resolveEnemyTurn({...run,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip);
    run=reply.run;
    waitMs+=ENEMY_IMPACT_DELAY_MS+210;
    if(reply.death){noteDeath(reply.death);break;}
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
   if(run.floor===100)onFinalFloor?.(run,{seed,job,build:buildName,readWarnings});
   reached[run.floor]={level:run.level,hp:run.hp,potions:run.potions};
   floorChestStart=run.chestsOpened;
   visits=new Map();shopped=false;
  }
  if(previousPhase==="battle"&&run.phase!=="battle")turnsInBattle=0;
 }
 const cleared=run.phase==="ending"&&defeatedBosses.includes(100);
 return {seed,job,build:buildName,readWarnings,intro,introRoute,masteryArt:run.masteryArt,masteryArtUses,floor:run.floor,cleared,cause:cleared?null:cause??"step_limit",
  reached,defeatedBosses,steps,turns,encounters,shopVisits,opened:run.chestsOpened,resourceLessTurns,
  potions:run.potions,potionFlow,supplyFlow,level:run.level,hp:run.hp,finalFight,finalPhaseTwo,estimatedMinutes:(steps*.29+turns*.8+waitMs/1000)/60};
}

export function runCampaignAudit(seeds=1000,options={}){
 const jobs=options.jobs??JOB_IDS,loadouts=options.builds??Object.keys(builds),tactics=options.tactics??[false,true];
 const seedOffset=options.seedOffset??0;
 const starterKit=options.starterKit??"classic";
 const introRoute=options.introRoute??"treasure";
 const art=options.art??"standard";
 if(!STARTING_KITS.some(option=>option.id===starterKit)||options.intro&&starterKit!=="classic")throw new RangeError("Choose classic, blade, or coat; starter loans are disabled for --intro.");
 if(!["treasure","stairs"].includes(introRoute)||!options.intro&&introRoute==="stairs")throw new RangeError("Choose --intro-route=treasure or --intro-route=stairs (only with --intro).");
 if(!["standard","mastery"].includes(art)||options.intro&&art==="mastery")throw new RangeError("Choose --art=standard or --art=mastery (mastery is disabled during --intro).");
 if(!Number.isSafeInteger(seeds)||seeds<1||!Number.isSafeInteger(seedOffset)||seedOffset<0||seedOffset+seeds>0xffffffff)
  throw new RangeError("Use a positive --seeds value and a non-negative --seed-offset within the 32-bit seed range.");
 const cohorts=[];
 for(const readWarnings of tactics)for(const job of jobs)for(const build of loadouts){
  const row={job,build,readWarnings,trials:seeds,clears:0,reached:{},deaths:{},failuresByFloor:{},deathsWithoutPotion:0,resourceLessTurns:0,
   totalMinutes:0,clearMinutes:0,shopVisits:0,opened:0,finalFights:0,finalPhasesTwo:0,masteryArtUses:0,potionFlow:{},supplyFlow:supplyMetrics()};
  for(let i=1;i<=seeds;i++){
   const result=simulateCampaign(Math.imul(i+seedOffset,0x9e3779b1)>>>0,job,build,readWarnings,options);
   row.clears+=Number(result.cleared);
   row.masteryArtUses+=result.masteryArtUses;
   row.finalFights+=Number(result.finalFight);
   row.finalPhasesTwo+=Number(result.finalPhaseTwo);
   for(const [key,count] of Object.entries(result.potionFlow))row.potionFlow[key]=(row.potionFlow[key]??0)+count;
   for(const id of SUPPLY_IDS)for(const [key,count] of Object.entries(result.supplyFlow[id]))row.supplyFlow[id][key]+=count;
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
 return {kind:"production-campaign-audit",seeds,seedOffset,trials:seeds*cohorts.length,intro:Boolean(options.intro),introRoute,starterKit,art,
  route:"Production map movement, combat, drops, shops and floor transitions; deterministic bot decisions. Timing assumes 0.29 s/move and 0.8 s/decision plus animation.",
  cohorts};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const option=(name)=>process.argv.find(arg=>arg.startsWith(`--${name}=`))?.split("=")[1];
 const seeds=Number(option("seeds")??100);
 const report=runCampaignAudit(seeds,{seedOffset:Number(option("seed-offset")??0),intro:process.argv.includes("--intro"),introRoute:option("intro-route"),starterKit:option("starter"),art:option("art"),jobs:option("job")?[option("job")]:undefined});
 const summaries=[false,true].map(readWarnings=>{
  const cohorts=report.cohorts.filter(row=>row.readWarnings===readWarnings);
  const total=cohorts.reduce((sum,row)=>sum+row.trials,0);
  const clears=cohorts.reduce((sum,row)=>sum+row.clears,0);
  return {readWarnings,total,clears,
   finalFights:cohorts.reduce((sum,row)=>sum+row.finalFights,0),
   finalPhasesTwo:cohorts.reduce((sum,row)=>sum+row.finalPhasesTwo,0),
   averageClearMinutes:clears?Number((cohorts.reduce((sum,row)=>sum+row.clearMinutes,0)/clears).toFixed(1)):null,
   reached:Object.fromEntries(checkpoints.map(floor=>[floor,cohorts.reduce((sum,row)=>sum+(row.reached[floor]?.count??0),0)])),
   byJob:Object.fromEntries([...new Set(cohorts.map(row=>row.job))].map(job=>{
    const group=cohorts.filter(row=>row.job===job);
    return [job,{reach100:group.reduce((sum,row)=>sum+(row.reached[100]?.count??0),0),clears:group.reduce((sum,row)=>sum+row.clears,0),masteryArtUses:group.reduce((sum,row)=>sum+row.masteryArtUses,0)}];
   })),
   potionFlow:cohorts.reduce((totals,row)=>{
    for(const [key,count] of Object.entries(row.potionFlow))totals[key]=(totals[key]??0)+count;
    return totals;
   },{}),
   supplyFlow:cohorts.reduce((totals,row)=>{
    for(const id of SUPPLY_IDS)for(const [key,count] of Object.entries(row.supplyFlow[id]))totals[id][key]+=count;
    return totals;
   },supplyMetrics()),
   causes:cohorts.reduce((totals,row)=>{
    for(const [reason,count] of Object.entries(row.deaths))totals[reason]=(totals[reason]??0)+count;
    return totals;
   },{}),
   outOfPotions:cohorts.reduce((sum,row)=>sum+row.deathsWithoutPotion,0)};
 });
 console.log(JSON.stringify(process.argv.includes("--summary")?{...report,cohorts:undefined,summaries}:{...report,summaries},null,2));
}
