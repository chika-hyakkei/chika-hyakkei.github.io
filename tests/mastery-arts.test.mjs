import assert from "node:assert/strict";
import test from "node:test";
import { JOB_IDS } from "../shared/jobs.ts";
import { battlePresentation } from "../app/battle-presentation.ts";
import { mageSpellHint, resolveBattleAction, resolveEnemyTurn } from "../app/battle-engine.ts";
import { enemyFor, stats } from "../app/game-rules.ts";
import { defaultMeta, normalizeRun } from "../app/game-save.ts";
import { englishGameNotice } from "../app/game-feedback.ts";
import { MONSTER_CATALOG, encodedMonsterKind } from "../app/monsters.ts";
import { recordBestiary, updateMetaAfterRun } from "../app/progression.ts";
import { createRun, withMasteryArt } from "../app/run-factory.ts";
import { ART_MASTERY, MASTERY_ARTS, masteryArtFor, skillCost, skillName } from "../app/skills.ts";
import { runCampaignAudit } from "../scripts/campaign-audit.mjs";

const command=slot=>slot===0?"skill1":"skill2";
const foe=(trait,run,intent)=>{
 const index=MONSTER_CATALOG.findIndex(item=>item.trait===trait);
 assert.ok(index>=0,trait);
 return {...enemyFor({x:1,y:1,kind:encodedMonsterKind(index),id:1,boss:false},run.floor),hp:900,maxHp:900,intent};
};
function setup(job,intent,trait="coil"){
 const base=createRun(job,1,456),art=MASTERY_ARTS[job];
 const run={...base,floor:41,level:25,phase:"battle",hp:50,mp:50,enemies:[]};
 const battle=foe(trait,run,intent);
 return {art,standard:{...run,battle},alternate:{...run,battle,masteryArt:withMasteryArt(base,art.id,ART_MASTERY).masteryArt}};
}

test("each mastery option replaces one slot at the threshold without increasing stats",()=>{
 const ids=new Set();
 for(const job of JOB_IDS){
  const base=createRun(job,1,17),art=MASTERY_ARTS[job];
  const selected=withMasteryArt(base,art.id,ART_MASTERY);
  const wrong=MASTERY_ARTS[job==="mage"?"thief":"mage"].id;
  assert.equal(withMasteryArt(base,art.id,ART_MASTERY-1),base);
  assert.equal(withMasteryArt(base,wrong,ART_MASTERY),base);
  assert.equal(withMasteryArt(base,undefined,ART_MASTERY),base);
  assert.equal(withMasteryArt({...base,route:"descent"},art.id,ART_MASTERY).masteryArt,undefined);
  assert.equal(withMasteryArt({...base,intro:true},art.id,ART_MASTERY).masteryArt,undefined);
  assert.equal(withMasteryArt({...base,testMode:true,floor:50},art.id,0).masteryArt,art.id);
  assert.equal(selected.masteryArt,art.id);
  assert.deepEqual(stats(selected),stats(base));
  assert.equal(skillCost(selected,art.slot),art.cost);
  assert.equal(skillName("ja",selected,art.slot),art.ja);
  assert.equal(skillName("en",selected,art.slot),art.en);
  assert.notEqual(skillName("en",base,art.slot),art.en);
  assert.equal(masteryArtFor(selected,1-art.slot),undefined);
  ids.add(art.id);
 }
 assert.equal(ids.size,JOB_IDS.length);
});

test("every alternate spends its stated MP, consumes a turn, and has a coherent pose and log",()=>{
 for(const job of JOB_IDS){
  const {alternate,art}=setup(job,"heavy");
  const act=resolveBattleAction(alternate,command(art.slot)).run;
  assert.equal(act.mp,alternate.mp-art.cost,job);
  assert.notEqual(act.seed,alternate.seed,job);
  assert.ok(act.pendingEnemyTurn,job);
  assert.ok(act.message.includes(art.ja),job);
  assert.ok(englishGameNotice(act)?.startsWith(art.en),job);
  assert.deepEqual(battlePresentation(command(art.slot),job,art),{pose:art.pose,fx:art.fx});
  const tired={...alternate,mp:art.cost-1};
  const refused=resolveBattleAction(tired,command(art.slot)).run;
  assert.equal(refused.mp,tired.mp,job);
  assert.equal(refused.pendingEnemyTurn,null,job);
 }
});

test("Flank Cut does less damage in the open but wins against hard guards",()=>{
 for(const intent of ["attack","guard"]){
  const {standard,alternate}=setup("warrior",intent,intent==="guard"?"shell":"coil");
  const ordinary=resolveBattleAction(standard,"skill1").run.battle.hp;
  const special=resolveBattleAction(alternate,"skill1").run.battle.hp;
  assert.equal(special<ordinary,intent==="guard");
 }
});

test("interrupts are tied to the predicted enemy move and must land",()=>{
 for(const [job,target,bad,slot] of [["thief","attack","heavy",1],["sage","status","heavy",1],["alchemist","attack","heavy",0]]){
  for(const intent of [target,bad]){
   const {alternate}=setup(job,intent);
   const act=resolveBattleAction(alternate,command(slot)).run;
   assert.equal(act.pendingEnemyTurn.skip,intent===target);
   const blind={...alternate,seed:0,statuses:[{kind:"blind",turns:3}]};
   const missed=resolveBattleAction(blind,command(slot)).run;
   assert.equal(missed.notice.impact,"missed");
   assert.equal(missed.pendingEnemyTurn.skip,false);
  }
 }
});

test("Stone Shot is weaker against an open foe and bypasses elemental reflection",()=>{
 const free=setup("mage","attack");
 assert.ok(resolveBattleAction(free.alternate,"skill1").run.battle.hp>resolveBattleAction(free.standard,"skill1").run.battle.hp);
 const {standard,alternate}=setup("mage","charge","magicMirror");
 assert.equal(mageSpellHint(standard,0),"reflect");
 assert.equal(mageSpellHint(alternate,0),null);
 assert.equal(mageSpellHint(alternate,1),"reflect");
 const stone=resolveBattleAction(alternate,"skill1").run;
 assert.ok(stone.battle.hp<alternate.battle.hp);
 assert.equal(stone.hp,alternate.hp);
 assert.ok(resolveBattleAction(standard,"skill1").run.hp<standard.hp);
});

test("Cleanse trades healing for a poison and bleeding cure, not universal immunity",()=>{
 const {standard,alternate}=setup("priest","attack"),statuses=[{kind:"poison",turns:3},{kind:"bleed",turns:2},{kind:"curse",turns:3}];
 const custom=resolveBattleAction({...alternate,statuses},"skill2").run;
 const regular=resolveBattleAction({...standard,statuses},"skill1").run;
 assert.ok(custom.hp>alternate.hp);
 assert.ok(custom.hp<regular.hp);
 assert.deepEqual(custom.statuses,[statuses[2]]);
 assert.equal(custom.guard,0);
 assert.deepEqual(regular.statuses,statuses);
 assert.deepEqual(resolveBattleAction({...alternate,statuses},"skill1").run.statuses,statuses);
 const safe=resolveBattleAction(alternate,"skill2").run;
 assert.equal(safe.hp,alternate.hp);
 assert.ok(safe.guard>resolveBattleAction(standard,"skill2").run.guard&&safe.guard<.4);
});

test("shield and parry options trade immediate damage or protection for a different outcome",()=>{
 let {standard,alternate}=setup("knight","heavy");
 const shield=resolveBattleAction(alternate,"skill2").run,wall=resolveBattleAction(standard,"skill2").run;
 assert.ok(shield.battle.hp<wall.battle.hp);
 assert.ok(shield.guard>wall.guard);
 ({standard,alternate}=setup("samurai","heavy"));
 const parry=resolveBattleAction(alternate,"skill1").run,draw=resolveBattleAction(standard,"skill1").run;
 assert.ok(parry.battle.hp>draw.battle.hp);
 const follow=act=>resolveEnemyTurn({...act,pendingEnemyTurn:null},act.battle,act.message).run;
 assert.ok(follow(parry).hp>=follow(draw).hp);
});

test("save round trips retain an alternate and already promised enemy action, unknown IDs fall back",()=>{
 const {art,alternate}=setup("thief","attack"),act=resolveBattleAction(alternate,"skill2").run;
 const recovered=normalizeRun(JSON.parse(JSON.stringify(act)));
 assert.equal(recovered.masteryArt,art.id);
 assert.ok(recovered.pendingEnemyTurn.skip);
 for(const masteryArt of [undefined,"foreign-id",MASTERY_ARTS.priest.id]){
  const fallback=normalizeRun({...act,masteryArt});
  assert.equal(fallback.masteryArt,undefined);
  assert.equal(fallback.mp,act.mp);
  assert.equal(fallback.pendingEnemyTurn.skip,true);
 }
});

test("the Knight requires a real Floor 10 boss kill and does not revoke older unlocks",()=>{
 const run=createRun("warrior",10,7),boss={...enemyFor(run.enemies.find(e=>e.boss),10),hp:1};
 const fought={...run,battle:boss,phase:"battle"};
 const seen=recordBestiary(defaultMeta,fought,boss);
 assert.equal(updateMetaAfterRun(seen,fought,"dead",0).unlocked.includes("knight"),false);
 const won=resolveBattleAction(fought,"attack");
 assert.equal(won.victory.boss,true);
 const recorded=recordBestiary(seen,won.run,won.victory,true);
 assert.ok(updateMetaAfterRun(recorded,won.run,"return",0).unlocked.includes("knight"));
 assert.ok(updateMetaAfterRun(defaultMeta,won.run,"return",0).unlocked.includes("knight"));
 assert.equal(updateMetaAfterRun(defaultMeta,{...won.run,testMode:true},"return",0).unlocked.includes("knight"),false);
 assert.ok(updateMetaAfterRun({...defaultMeta,unlocked:[...defaultMeta.unlocked,"knight"]},run,"dead",0).unlocked.includes("knight"));
});

test("campaign audit runs the chosen preset against the real engine",()=>{
 const report=runCampaignAudit(1,{art:"mastery",jobs:["mage","warrior"],builds:["attack"],tactics:[true]});
 assert.equal(report.art,"mastery");
 assert.equal(report.trials,2);
 assert.ok(report.cohorts.every(row=>row.masteryArtUses>0));
 assert.throws(()=>runCampaignAudit(1,{art:"mastery",intro:true}),/disabled during --intro/);
});
