import assert from "node:assert/strict";
import test from "node:test";
import { forecastSupplyUse, resolveEnemyTurn, resolveSupply } from "../app/battle-engine.ts";
import { descentCheckpointOptions, descentLandingFloor } from "../app/descent.ts";
import { supplyUnavailableReason, enemyFor, stats } from "../app/game-rules.ts";
import { MONSTER_CATALOG, encodedMonsterKind } from "../app/monsters.ts";
import { createRun } from "../app/run-factory.ts";
import { survivesSupplyTurn } from "../scripts/campaign-audit.mjs";

function battleAt(floor=3,trait="coil",intent="charge"){
 const run=createRun("warrior",floor,7919);
 const record=MONSTER_CATALOG.findIndex(monster=>monster.trait===trait);
 const boss=floor%10===0;
 const foe={...enemyFor({id:boss?99:1,x:1,y:1,kind:boss?floor/10-1:encodedMonsterKind(record),boss},floor),intent};
 return {...run,phase:"battle",battle:foe,potions:0,supplies:{c2:1,c4:1,c7:1,c8:1,c9:1,c10:1}};
}
function finishSupplyTurn(run,id){
 const before=resolveSupply(run,id);
 const pending=before.run.pendingEnemyTurn;
 return pending?resolveEnemyTurn({...before.run,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip):before;
}

test("bandage is a small heal without bleeding and does not gain free turns",()=>{
 const run={...battleAt(),hp:9};
 const preview=forecastSupplyUse(run,"c9");
 assert.equal(preview.kind,"support");
 assert.equal(preview.heal,12);
 assert.deepEqual(preview.removed,[]);
 const step=resolveSupply(run,"c9").run;
 assert.ok(step.pendingEnemyTurn);
 assert.equal(step.hp,21);
 assert.equal(step.potions,0);
 assert.equal(step.supplies.c9,0);
 assert.equal(run.supplies.c9,1);
 const late={...run,level:70};
 assert.equal(forecastSupplyUse(late,"c9").heal,24);
 assert.equal(forecastSupplyUse({...run,hp:stats(run).maxHp},"c9"),null);
 const fullBleed={...run,hp:stats(run).maxHp,statuses:[{kind:"bleed",turns:3}]};
 assert.deepEqual(forecastSupplyUse(fullBleed,"c9").removed,["bleed"]);
 assert.deepEqual(resolveSupply(fullBleed,"c9").run.statuses,[]);
});

test("support forecasts match the next hit, including remaining poison and curse removal",()=>{
 const base=battleAt(3,"coil","attack");
 const run={...base,hp:15,statuses:[{kind:"curse",turns:3},{kind:"poison",turns:3}],battle:{...base.battle,atk:14}};
 const prediction=forecastSupplyUse(run,"c8");
 assert.deepEqual(prediction.removed,["curse"]);
 assert.equal(prediction.heal,12);
 assert.equal(prediction.danger,"safe");
 for(let seed=0;seed<12;seed++){
  const outcome=finishSupplyTurn({...run,seed},"c8").run;
  assert.ok(outcome.hp>=prediction.after[0]&&outcome.hp<=prediction.after[1]);
  assert.deepEqual(outcome.statuses,[{kind:"poison",turns:2}]);
 }
 assert.equal(survivesSupplyTurn(run,"c8"),true);
 assert.equal(survivesSupplyTurn({...run,supplies:{}}, "c8"),false);
 assert.equal(supplyUnavailableReason({...run,statuses:[]},"c8"),"呪われていない");
});

test("offensive items predict defeat, absorption or reflection instead of promising damage",()=>{
 const run=battleAt();
 const low={...run,battle:{...run.battle,hp:1}};
 assert.equal(forecastSupplyUse(low,"c4").defeats,true);
 assert.ok(resolveSupply(low,"c4").victory);
 const fireEater=battleAt(3,"fireAbsorb");
 const absorbed=forecastSupplyUse(fireEater,"c4");
 assert.equal(absorbed.kind,"absorb");
 assert.equal(resolveSupply(fireEater,"c4").run.battle.hp-fireEater.battle.hp,absorbed.value);
 const mirror={...battleAt(40),hp:1};
 assert.equal(forecastSupplyUse(mirror,"c4").kind,"reflect");
 assert.equal(forecastSupplyUse(mirror,"c4").danger,"fatal");
 assert.equal(resolveSupply(mirror,"c4").death.cause,"reflect");
});

test("smoke is a no-retaliation exit only for normal encounters",()=>{
 const run=battleAt();
 assert.equal(forecastSupplyUse(run,"c7").kind,"escape");
 const escaped=resolveSupply(run,"c7").run;
 assert.equal(escaped.phase,"explore");
 assert.equal(escaped.pendingEnemyTurn,null);
 assert.equal(escaped.supplies.c7,0);
 const boss=battleAt(10);
 assert.equal(forecastSupplyUse(boss,"c7"),null);
 assert.equal(resolveSupply(boss,"c7").run.supplies.c7,1);
});

test("descent choices contain only checkpoints already unlocked",()=>{
 assert.deepEqual(descentCheckpointOptions(1),[]);
 assert.deepEqual(descentCheckpointOptions(39),[11,21,31]);
 assert.equal(descentLandingFloor(31,11),11);
 assert.equal(descentLandingFloor(31,32),31);
 assert.equal(descentLandingFloor(31,91),31);
 assert.equal(descentLandingFloor(1,11),1);
 assert.equal(descentCheckpointOptions(100).at(-1),91);
});
