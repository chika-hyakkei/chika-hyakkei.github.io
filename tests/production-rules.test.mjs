import assert from "node:assert/strict";
import test from "node:test";
import { createRun } from "../app/run-factory.ts";
import { atIntroExit, firstDescentRewards, generateFloor, gear, openChest, questProgressFor, relicOffers, enemyFor, stats } from "../app/game-rules.ts";
import { defaultMeta, normalizeMeta, normalizeRun } from "../app/game-save.ts";
import { saveRecoverable, loadRecoverable } from "../app/storage.ts";
import { updateMetaAfterRun, recoverGraveItem, questMasteryBonus } from "../app/progression.ts";
import { FINAL_TITLE, heroColorFor } from "../app/wardrobe.ts";
import { forecastEnemyTurn, resolveBattleAction, resolveEnemyTurn, victoryRun } from "../app/battle-engine.ts";
import { MONSTER_CATALOG, encodedMonsterKind } from "../app/monsters.ts";
import { recordRunStart, recordFloor, recordRunEnd, emptyTelemetry, normalizeTelemetry } from "../app/telemetry.ts";
import { englishGameNotice } from "../app/game-feedback.ts";
class MemoryStorage { values=new Map();getItem(k){return this.values.get(k)??null;}setItem(k,v){this.values.set(k,String(v));}removeItem(k){this.values.delete(k);} }
const combat=(trait="none",job="warrior",floor=41)=>{
 const run=createRun(job,floor,7919),index=Math.max(0,MONSTER_CATALOG.findIndex(m=>m.trait===trait));
 const b=enemyFor({id:1,x:1,y:1,kind:encodedMonsterKind(index),boss:false},floor);
 return {...run,level:50,hp:1000,mp:100,battle:b,phase:"battle"};
};
test("first descent maps connect the entry, treasure, stairs, and third-floor shop",()=>{
 for(const seed of [0,65536])for(const floor of [1,2,3]){
  const d=generateFloor(floor,seed,true),queue=[d.player],visited=new Set([d.player.y*13+d.player.x]);
  for(const {x,y} of queue){
   for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0]]){
    const next={x:x+dx,y:y+dy},i=next.y*13+next.x,tile=d.map[next.y]?.[next.x];
    if(!tile||tile==="#"||visited.has(i))continue;
    visited.add(i);
    queue.push(next);
   }
  }
  for(const tile of floor===3?["$",">","S"]:["$",">"]){
   assert.ok(queue.some(({x,y})=>d.map[y][x]===tile),tile);
  }
  assert.equal(d.enemies.length,1);
  const stairs=queue.find(({x,y})=>d.map[y][x]===">");
  const next=normalizeRun({...createRun("warrior",floor,seed),...d,intro:true,player:stairs});
  assert.ok(next?.intro);
  assert.equal(atIntroExit(next),floor===3);
 }
 assert.deepEqual(generateFloor(4,7,true),generateFloor(4,7));
 assert.deepEqual(firstDescentRewards().map(item=>item.passive),["vampire","guardCounter","mpFlow"]);
});
test("foreshadows the normal enemy's own ailment on a boss floor",()=>{
 const run=combat("venomWeb","warrior",30);
 run.battle.intent="status";
 assert.equal(forecastEnemyTurn(run).ailment,"poison");
 assert.deepEqual(resolveEnemyTurn(run,run.battle,"").run.statuses,[{kind:"poison",turns:3}]);
 assert.deepEqual(resolveEnemyTurn({...run,guard:.4},run.battle,"").run.statuses,[{kind:"poison",turns:1}]);
});
test("an ailment ticks even when the enemy charges, guards, or is frozen",()=>{
 const run={...combat("coil"),statuses:[{kind:"poison",turns:1}]};
 for(const [intent,skip] of [["charge",false],["guard",false],["attack",true]]){
  const next=resolveEnemyTurn(run,{...run.battle,intent},"",skip);
  assert.equal(next.run.hp,run.hp-3);
  assert.deepEqual(next.run.statuses,[]);
 }
 const death=resolveEnemyTurn({...run,hp:3},{...run.battle,intent:"charge"},"");
 assert.equal(death.death.cause,"status");
 const heavy=resolveEnemyTurn({...run,hp:1},{...run.battle,intent:"heavy"},"");
 assert.equal(heavy.death.cause,"heavy");
});
test("forecast includes actual attack variance before and after Guard",()=>{
 const run=combat("armorPierce","warrior",61);
 run.battle.intent="heavy";
 const forecast=forecastEnemyTurn(run);
 for(const [guard,range] of [[0,forecast.hit],[.4,forecast.guarded]]){
  for(let seed=0;seed<3;seed++){
   const actual=resolveEnemyTurn({...run,seed,guard},run.battle,"").run;
   assert.ok(run.hp-actual.hp>=range[0]&&run.hp-actual.hp<=range[1]);
  }
 }
});
test("a successful guard against a heavy hit deals the forecast counter without equipment",()=>{
 const run=combat("coil");
 run.battle.intent="heavy";
 const forecast=forecastEnemyTurn(run),action=resolveBattleAction(run,"guard");
 const {battle,message}=action.run.pendingEnemyTurn;
 const defended=resolveEnemyTurn({...action.run,pendingEnemyTurn:null},battle,message).run;
 assert.ok(forecast.guardCounter>0);
 assert.equal(defended.battle.hp,battle.hp-forecast.guardCounter);
 assert.equal(defended.guard,0);
 assert.equal(resolveEnemyTurn(run,run.battle,"").run.battle.hp,run.battle.hp);
 assert.equal(forecastEnemyTurn({...run,battle:{...run.battle,intent:"charge"}}).guardCounter,0);
 assert.equal(forecastEnemyTurn({...run,battle:{...run.battle,intent:"attack"}}).guardCounter,0);
});
test("a potion is not spent at full health unless there is an ailment to cure",()=>{
 const run=combat(),full={...run,hp:stats(run).maxHp};
 const unchanged=resolveBattleAction(full,"potion").run;
 assert.equal(unchanged.potions,full.potions);
 assert.equal(unchanged.pendingEnemyTurn,null);
 assert.match(englishGameNotice(unchanged),/HP is full/);
 const poison={...full,statuses:[{kind:"poison",turns:1}]};
 const cured=resolveBattleAction(poison,"potion").run;
 assert.equal(cured.potions,full.potions-1);
 assert.deepEqual(cured.statuses,[]);
 assert.ok(cured.pendingEnemyTurn);
});
test("the thief's Flurry exploits defensive foes and softens normal but not heavy attacks",()=>{
 const run=combat("shell","thief",21);
 const foe={...run.battle,intent:"guard",hp:400,maxHp:400,atk:180,def:0};
 const guarded={...run,battle:foe};
 const ordinary=resolveBattleAction(guarded,"attack").run,flurry=resolveBattleAction(guarded,"skill1").run;
 assert.ok(400-flurry.battle.hp>3*(400-ordinary.battle.hp));
 assert.equal(flurry.mp,run.mp-3);
 const normal=resolveBattleAction({...run,battle:{...foe,intent:"attack"}},"skill1").run;
 assert.equal(normal.guard,.65);
 const pending=normal.pendingEnemyTurn;
 assert.ok(resolveEnemyTurn({...normal,pendingEnemyTurn:null},pending.battle,pending.message).run.hp>resolveEnemyTurn({...normal,guard:0},pending.battle,pending.message).run.hp);
 const heavy=resolveBattleAction({...run,battle:{...foe,intent:"heavy"}},"skill1").run;
 assert.equal(heavy.guard,0);
});
test("the final boss opens its second phase with a recovery window and resumes mid-phase safely",()=>{
 const run=createRun("warrior",100,7919);
 const boss={...enemyFor({id:99,x:1,y:1,kind:9,boss:true},100),hp:500,maxHp:1000,atk:10,def:0,intent:"heavy",turn:12};
 const battle={...run,level:100,hp:450,battle:boss,phase:"battle"};
 const reply=resolveEnemyTurn(battle,boss,"").run;
 assert.equal(reply.battle.intent,"charge");
 assert.equal(reply.battle.phaseStartTurn,13);
 assert.equal(forecastEnemyTurn(reply).hit[1],0);
 const saved=normalizeRun(JSON.parse(JSON.stringify(reply)));
 assert.equal(saved.battle.phaseStartTurn,13);
 const attack=resolveBattleAction(saved,"attack").run;
 const pending=attack.pendingEnemyTurn;
 const second=resolveEnemyTurn({...attack,pendingEnemyTurn:null},pending.battle,pending.message).run;
 assert.equal(second.battle.intent,"status");
 assert.equal(second.battle.phaseStartTurn,13);
 const crossed={...boss,hp:510};
 const counter=resolveEnemyTurn({...battle,battle:crossed,guard:.4},crossed,"").run;
 assert.ok(counter.battle.hp<500);
 assert.equal(counter.battle.intent,"charge");
 assert.equal(normalizeRun({...reply,battle:{...reply.battle,phaseStartTurn:99}}),null);
});
test("only the first charge in each final form offers a forecasted MP recovery for basic Guard",()=>{
 const entry=createRun("warrior",100,3919);
 const boss=enemyFor(entry.enemies.find(enemy=>enemy.boss),100);
 const base={...entry,level:100,hp:250,mp:0,phase:"battle"};
 const first={...base,battle:{...boss,intent:"charge",turn:3}};
 const second={...base,battle:{...boss,hp:1000,intent:"charge",turn:18,phaseStartTurn:18}};
 for(const g of [first,second]){
  const plan=forecastEnemyTurn(g);
  assert.equal(plan.hit[1],0);
  assert.equal(plan.finalFocusWindow,true);
  assert.equal(plan.guardFocus,18);
  const action=resolveBattleAction(g,"guard").run;
  assert.equal(action.mp,18);
  assert.equal(action.potions,g.potions);
  const saved=normalizeRun(JSON.parse(JSON.stringify(action)));
  const pending=saved.pendingEnemyTurn;
  const continued=resolveEnemyTurn({...saved,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip).run;
  assert.equal(continued.mp,18);
  assert.equal(forecastEnemyTurn(continued).guardFocus,0);
  const full={...g,mp:stats(g).maxMp-2};
  assert.equal(resolveBattleAction(full,"guard").run.mp,stats(g).maxMp);
  assert.equal(resolveBattleAction(g,"potion").run.mp,0);
  assert.equal(resolveBattleAction({...g,seed:0,statuses:[{kind:"paralysis",turns:1}]},"guard").run.mp,0);
 }
 for(const g of [{...first,floor:90},{...first,battle:{...first.battle,boss:false}},
  {...first,battle:{...first.battle,turn:8}},{...second,battle:{...second.battle,turn:24}}]){
  assert.equal(forecastEnemyTurn(g).guardFocus,0);
  assert.equal(resolveBattleAction(g,"guard").run.mp,0);
 }
});
test("chests use independent rolls and make all 80 equipment IDs obtainable",()=>{
 const found=new Set();
 for(const floor of [1,21,41,61,81]){
  const base=createRun("warrior",floor,1),kinds=new Set();
  let potionDrops=0;
  for(let seed=1;seed<=10000;seed++){
   const next=openChest({...base,seed:seed*7919},1,1);
   if(next.inventory[0]){found.add(next.inventory[0].id);kinds.add(next.inventory[0].kind);}
   if(next.potions>base.potions)potionDrops++;
   assert.equal(next.chestsOpened,1);
   assert.equal(openChest(next,1,1),next);
  }
  assert.deepEqual([...kinds].sort(),["accessory","armor","weapon"]);
  assert.ok(potionDrops>1800&&potionDrops<2700);
 }
 assert.equal(found.size,80);
});
test("a treasure chest allocates exactly 24 percentage points to potions at the specified boundaries",()=>{
 const run=createRun("warrior",12,1);
 for(const [draw,potion] of [[.2599,false],[.26,true],[.4999,true],[.5,false]]){
  const seed=Math.imul(Math.ceil(draw*2**32)-1013904223,4276115653)>>>0;
  const picked=openChest({...run,seed},1,1);
  assert.equal(picked.potions,run.potions+Number(potion),String(draw));
  if(potion)assert.equal(openChest({...run,seed,potions:3},1,1).potions,3);
 }
});
test("chest quest progress survives a floor boundary and migrates conservatively",()=>{
 const run={...createRun("warrior",3,12),quest:"chests",opened:[1,2,3]};
 const legacy=normalizeRun(run);assert.equal(legacy.chestsOpened,3);
 assert.equal(questProgressFor({...legacy,floor:4,opened:[]}).complete,true);
});
test("real save validators reject malformed fields and retain legacy items",()=>{
 const run=createRun("mage",21,10);assert.ok(normalizeRun(run));
 for(const broken of [{...run,seen:undefined},{...run,hp:null},{...run,level:NaN},{...run,phase:"battle",battle:null},{...run,enemies:[{}]},{...run,statuses:[{kind:"bad",turns:3}]}])assert.equal(normalizeRun(broken),null);
 assert.equal(normalizeMeta({...defaultMeta,bestScore:null}),null);
 const legacy={...run,runId:undefined,chestsOpened:undefined,inventory:[{id:"legacy-sword",uid:1,name:"昔の剣",tier:1,price:3,kind:"weapon",atk:1}]};
 assert.equal(normalizeRun(legacy).inventory[0].id,"legacy-sword");
 assert.ok(normalizeRun(legacy).runId.startsWith("legacy-"));
});
test("bad current state falls back to the real validated backup; bad writes never replace it",()=>{
 const storage=new MemoryStorage(),run=createRun("warrior",11,9);
 storage.setItem("current",JSON.stringify({...run,seen:null}));storage.setItem("backup",JSON.stringify(run));
 assert.equal(loadRecoverable(storage,"current","backup","bad",normalizeRun).source,"backup");
 assert.ok(storage.getItem("bad"));
 storage.setItem("current",JSON.stringify(run));
 const before=storage.getItem("current");
 assert.match(saveRecoverable(storage,"current","backup",{...run,hp:null},normalizeRun),/検査/);
 assert.equal(storage.getItem("current"),before);
 storage.setItem=()=>{throw new Error("QuotaExceeded");};
 assert.match(saveRecoverable(storage,"current","backup",{...run,hp:1},normalizeRun),/保存できません/);
 assert.equal(storage.getItem("current"),before);
});
test("relic choices never repeat and the hundredth key is an ending reward",()=>{
 const run=createRun("warrior",40,4),owned=["r1","r2","r3"];
 const choices=relicOffers({...run,relics:owned});
 assert.equal(choices.length,3);assert.equal(new Set(choices.map(x=>x.id)).size,3);assert.ok(!choices.some(x=>x.id==="r10"));
 assert.equal(relicOffers({...run,relics:Array.from({length:9},(_,i)=>"r"+(i+1))}).length,0);
 const boss=enemyFor({id:99,x:1,y:1,kind:9,boss:true},100);
 const finished=victoryRun({...run,floor:100},boss);
 assert.ok(finished.relics.includes("r10"));assert.equal(finished.phase,"ending");
 const meta=updateMetaAfterRun(defaultMeta,finished,"clear",0);
 assert.equal(meta.itemDiscovery.r10,1);assert.ok(meta.titles.includes(FINAL_TITLE.ja));assert.equal(meta.cleared,true);
 const testMeta=updateMetaAfterRun(defaultMeta,{...finished,testMode:true},"clear",0);
 assert.equal(testMeta.itemDiscovery.r10,undefined);assert.equal(testMeta.cleared,false);assert.ok(!testMeta.titles.includes(FINAL_TITLE.ja));
});
test("test mode only changes permitted job unlocks, not normal records or mastery",()=>{
 const meta={...defaultMeta,bestFloor:4,bestScore:200,mastery:{warrior:2}},run={...createRun("warrior",100,9),testMode:true,kills:99};
 const next=updateMetaAfterRun(meta,run,"clear",999999);
 assert.equal(next.bestFloor,4);assert.equal(next.bestScore,200);assert.equal(next.cleared,false);assert.equal(next.totalKills,0);assert.equal(next.mastery.warrior,2);
 assert.ok(next.unlocked.includes("alchemist"));
});
test("empty new deaths replace old graves; recovery respects eight slots",()=>{
 const item={...gear[0],uid:1},meta={...defaultMeta,grave:{floor:40,items:[item]}};
 assert.equal(updateMetaAfterRun(meta,{...createRun("warrior",1,1),potions:0},"dead",1).grave,null);
 const full={...createRun("warrior",40,1),phase:"recoveryChoice",recovery:[item],inventory:Array.from({length:8},(_,i)=>({...item,uid:i+10}))};
 assert.equal(recoverGraveItem(full,1),full);
 const recovered=recoverGraveItem({...full,inventory:full.inventory.slice(1)},1);
 assert.equal(recovered.inventory.length,8);assert.equal(recovered.phase,"explore");
});
test("finishing an eligible request grants a cosmetic progression point without touching run stats",()=>{
 const run={...createRun("thief",5,9),kills:8,quest:"slay"};
 assert.equal(questMasteryBonus(run,"dead"),1);
 assert.equal(questMasteryBonus({...run,kills:7},"dead"),0);
 assert.equal(questMasteryBonus(run,"abandon"),0);
 assert.equal(questMasteryBonus({...run,testMode:true},"dead"),0);
 assert.equal(questMasteryBonus({...run,route:"descent"},"return"),0);
 const before={...defaultMeta,mastery:{thief:3}};
 assert.equal(updateMetaAfterRun(before,run,"dead",0).mastery.thief,5);
 assert.deepEqual(stats(createRun("thief",5,9)),stats(run));
});
test("wardrobe selections use the selected job's mastery and require a real clear for gold",()=>{
 const before=normalizeMeta({...defaultMeta,mastery:{thief:5,warrior:15},heroColors:{thief:"moss",warrior:"amethyst",mage:"crown",unknown:"moss"}});
 assert.deepEqual(before.heroColors,{warrior:"amethyst",thief:"moss"});
 assert.equal(heroColorFor("amethyst",5,false).id,"classic");
 const run=createRun("thief",100,3);
 const notClear=updateMetaAfterRun(before,run,"dead",0);
 assert.equal(heroColorFor("crown",notClear.mastery.thief,notClear.cleared).id,"classic");
 const cleared=updateMetaAfterRun(before,run,"clear",0);
 assert.equal(heroColorFor("crown",0,cleared.cleared).id,"crown");
 assert.ok(cleared.titles.includes(FINAL_TITLE.ja));
 const stored=normalizeMeta({...cleared,heroColors:{...cleared.heroColors,mage:"crown"}});
 assert.equal(stored.heroColors.mage,"crown");
 assert.ok(normalizeMeta({...defaultMeta,cleared:true}).titles.includes(FINAL_TITLE.ja));
});
test("floor counts are unique per run and split standard/descent routes",()=>{
 let value=recordRunStart(emptyTelemetry(),"warrior",{runId:"one",route:"normal",startFloor:1});
 value=recordFloor(value,"warrior",10,"one");value=recordFloor(value,"warrior",10,"one");
 value=recordRunEnd(value,{runId:"one",job:"warrior",floor:10,result:"dead",kills:2,bosses:0});
 assert.equal(value.floorReached[10],1);assert.equal(value.floorReached[1],1);
 const duplicate=recordRunEnd(value,{runId:"one",job:"warrior",floor:10,result:"dead",kills:2,bosses:0});
 assert.equal(duplicate.outcomes.dead,1);
 value=recordRunStart(value,"sage",{runId:"two",route:"descent",startFloor:91});
 assert.equal(value.floorReached[1],1);assert.equal(value.routeFloorReached.descent[91],1);
 const old=normalizeTelemetry({version:1,floorReached:{"1":2}});
 assert.equal(old.legacyFloorEvents[1],2);assert.deepEqual(old.floorReached,{});
});
test("two-phase engine damages enemy first and player only on the enemy phase",()=>{
 const run=combat("multiHit"),oldHp=run.hp,oldEnemy=run.battle.hp;
 const action=resolveBattleAction(run,"attack");
 assert.equal(action.run.hp,oldHp);assert.ok(action.run.battle.hp<oldEnemy);assert.ok(action.run.pendingEnemyTurn);
 const pending=action.run.pendingEnemyTurn,reply=resolveEnemyTurn({...action.run,pendingEnemyTurn:null},pending.battle,pending.message);
 assert.ok(reply.run.hp<oldHp);assert.equal(run.battle.hp,oldEnemy);
 assert.match(englishGameNotice(reply.run),/Dealt .*Took/);
});
test("reflection, mana drain, regeneration and potion cures use actual combat state",()=>{
 const mirror=combat("magicMirror","mage"),reflected=resolveBattleAction(mirror,"skill1");
 assert.ok(reflected.run.hp<mirror.hp);assert.equal(reflected.run.battle.hp,mirror.battle.hp);
 const drain=combat("manaDrain");drain.battle.intent="attack";
 const after=resolveEnemyTurn(drain,drain.battle,"").run;assert.ok(after.mp<drain.mp);
 const regen=combat("regenerate");regen.battle={...regen.battle,intent:"guard",hp:10};
 assert.ok(resolveEnemyTurn(regen,regen.battle,"").run.battle.hp>10);
 const poisoned={...combat("multiHit"),hp:20,statuses:[{kind:"poison",turns:3}],potions:1};
 const healed=resolveBattleAction(poisoned,"potion").run;assert.deepEqual(healed.statuses,[]);assert.ok(healed.hp>20);
});
test("a change in actual attack or enemy power changes simulated damage",()=>{
 const run=combat("multiHit");
 const weak=resolveBattleAction(run,"attack").run,boosted=resolveBattleAction({...run,equipment:{...run.equipment,weapon:{...gear[0],uid:1,atk:100}}},"attack").run;
 assert.ok((boosted.battle?.hp??0)<weak.battle.hp);
 const strongEnemy={...run.battle,atk:run.battle.atk*3,intent:"attack"};
 assert.ok(resolveEnemyTurn(run,strongEnemy,"").run.hp<resolveEnemyTurn(run,{...run.battle,intent:"attack"},"").run.hp);
});
