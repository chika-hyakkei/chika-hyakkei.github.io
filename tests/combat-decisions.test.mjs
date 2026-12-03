import assert from "node:assert/strict";
import test from "node:test";
import { createRun, STARTING_KIT_MASTERY, withStartingKit } from "../app/run-factory.ts";
import { enemyFor, stats } from "../app/game-rules.ts";
import { forecastEnemyTurn, forecastPotionUse, mageSpellHint, resolveBattleAction, resolveEnemyTurn } from "../app/battle-engine.ts";
import { englishGameNotice } from "../app/game-feedback.ts";
import { defaultMeta, normalizeRun } from "../app/game-save.ts";
import { updateMetaAfterRun } from "../app/progression.ts";
import { buyFromMerchant, equipFromBag, merchantOffers } from "../app/shop-rules.ts";

function encounter(job="warrior",floor=1,intent="attack",match={}){
 const boss=floor%10===0;
 const base=createRun(job,floor,7411);
 const enemy=enemyFor({id:boss?99:1,x:1,y:1,kind:boss?floor/10-1:0,boss},floor);
 return {...base,phase:"battle",battle:{...enemy,intent,hp:600,maxHp:800,...match}};
}
function reply(run,command){
 const action=resolveBattleAction(run,command).run;
 const pending=action.pendingEnemyTurn;
 assert.ok(pending);
 return resolveEnemyTurn({...action,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip);
}

test("potion preview predicts danger with the same healing and retaliation as combat",()=>{
 const run={...encounter("warrior",1,"attack",{atk:31}),hp:10,potions:1};
 const preview=forecastPotionUse(run);
 assert.deepEqual(preview.after,[0,1]);
 assert.equal(preview.danger,"risky");
 const fatal=forecastPotionUse({...run,battle:{...run.battle,atk:32}});
 assert.equal(fatal.danger,"fatal");
 assert.deepEqual(fatal.after,[0,0]);
 for(let seed=0;seed<12;seed++){
  const answer=reply({...run,seed},"potion");
  assert.ok(answer.run.hp>=preview.after[0]&&answer.run.hp<=preview.after[1]);
  assert.equal(answer.run.potions,0);
 }
 assert.equal(run.hp,10);
 assert.equal(run.potions,1);
});

test("potion forecast removes existing curses and poison before the blow, without using randomness",()=>{
 const run={...encounter("warrior",100,"heavy",{atk:36}),level:10,hp:20,statuses:[{kind:"curse",turns:3},{kind:"poison",turns:2}]};
 const without=forecastEnemyTurn(run),preview=forecastPotionUse(run);
 assert.equal(preview.cures,2);
 assert.ok(preview.heal>=18&&preview.after[0]>0);
 assert.ok(preview.after[0]>Math.max(0,run.hp+preview.heal-without.hit[1]-without.ongoing));
 for(let seed=0;seed<12;seed++){
  const probe={...run,seed};
  assert.deepEqual(forecastPotionUse(probe),preview);
  const answered=reply(probe,"potion").run;
  assert.ok(answered.hp>=preview.after[0]&&answered.hp<=preview.after[1]);
  assert.deepEqual(answered.statuses,[]);
 }
 assert.equal(forecastPotionUse({...run,potions:0}).kind,"empty");
 assert.equal(forecastPotionUse({...run,statuses:[],hp:stats(run).maxHp}).kind,"full");
 assert.equal(forecastPotionUse({...run,battle:{...run.battle,intent:"charge"}}).openWindow,true);
});

test("Icebind stops a normal hit on impact, not a heavy attack or a reflection",()=>{
 const run={...encounter("mage",1,"attack"),mp:10};
 assert.equal(mageSpellHint(run,1),"interrupt");
 for(const seed of [0,911,10248]){
  const frozen=reply({...run,seed},"skill2").run;
  assert.equal(frozen.hp,run.hp);
  assert.equal(frozen.mp,run.mp-5);
  assert.equal(frozen.notice.interrupted,true);
  assert.match(englishGameNotice(frozen),/\(stopped\)/);
 }
 assert.equal(resolveBattleAction({...run,battle:{...run.battle,intent:"heavy"}},"skill2").run.pendingEnemyTurn.skip,false);
 const blind=resolveBattleAction({...run,seed:0,statuses:[{kind:"blind",turns:1}]},"skill2").run;
 assert.equal(blind.notice.impact,"missed");
 assert.equal(blind.pendingEnemyTurn.skip,false);
 const mirror={...encounter("mage",40,"attack"),hp:80};
 assert.equal(mageSpellHint(mirror,1),"reflect");
 assert.equal(resolveBattleAction(mirror,"skill2").run.pendingEnemyTurn.skip,false);
});

test("Fireball interrupts regenerating foes while ordinary attacks allow healing",()=>{
 const run={...encounter("mage",60,"charge"),level:35,mp:40};
 assert.equal(mageSpellHint(run,0),"interrupt");
 const cast=resolveBattleAction(run,"skill1").run;
 assert.equal(cast.pendingEnemyTurn.skip,true);
 assert.equal(reply(run,"skill1").run.battle.hp,cast.battle.hp);
 const attack=resolveBattleAction(run,"attack").run;
 assert.ok(reply(run,"attack").run.battle.hp>attack.battle.hp);
});

test("a surviving mage earns one MP for guarding a heavy hit, up to their maximum",()=>{
 const run={...encounter("mage",1,"heavy",{atk:13}),hp:19,mp:5};
 assert.equal(forecastEnemyTurn(run).guardFocus,1);
 assert.equal(reply(run,"guard").run.mp,6);
 assert.equal(reply({...run,battle:{...run.battle,intent:"attack"}},"guard").run.mp,5);
 assert.equal(reply({...run,mp:stats(run).maxMp},"guard").run.mp,stats(run).maxMp);
 assert.equal(reply({...run,battle:{...run.battle,atk:150}},"guard").run.mp,5);
});

test("mastery loans are optional, one item only, and excluded from progress and recovery",()=>{
 const run=createRun("mage",1,1);
 const unlocked=withStartingKit(run,"coat",STARTING_KIT_MASTERY);
 assert.equal(withStartingKit(run,"coat",STARTING_KIT_MASTERY-1),run);
 assert.equal(withStartingKit(run,"classic",STARTING_KIT_MASTERY),run);
 assert.equal(withStartingKit({...run,intro:true},"coat",STARTING_KIT_MASTERY).equipment.armor,null);
 assert.equal(withStartingKit(unlocked,"blade",STARTING_KIT_MASTERY),unlocked);
 assert.equal(unlocked.potions,1);
 assert.equal(unlocked.equipment.armor.loaned,true);
 assert.deepEqual(normalizeRun(JSON.parse(JSON.stringify(unlocked))).equipment.armor,unlocked.equipment.armor);
 assert.deepEqual(updateMetaAfterRun(defaultMeta,unlocked,"dead",0).grave.items,[]);
 const armor=merchantOffers(3).find(item=>item.kind==="armor");
 assert.equal(buyFromMerchant({...unlocked,gold:999,phase:"shop"},armor).run.inventory.length,0);
 const replaced=equipFromBag({...unlocked,inventory:[{...armor,uid:8}]},8);
 assert.equal(replaced.equipment.armor.uid,8);
 assert.equal(replaced.inventory.length,0);
});
