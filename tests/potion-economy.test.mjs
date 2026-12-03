import assert from "node:assert/strict";
import test from "node:test";
import {JOB_IDS} from "../shared/jobs.ts";
import {createRun} from "../app/run-factory.ts";
import {enemyFor,generateFloor,stats} from "../app/game-rules.ts";
import {buyFromMerchant,potionCost} from "../app/shop-rules.ts";
import {resolveBattleAction,resolveEnemyTurn} from "../app/battle-engine.ts";
import {descendTo} from "../app/exploration.ts";

test("every floor has the expected shop schedule and one potion at its bounded price",()=>{
 for(let floor=1;floor<=100;floor++){
  for(const seed of [0,42,0xffffffff]){
   const count=generateFloor(floor,seed).map.flat().filter(tile=>tile==="S").length;
   assert.equal(count,floor%3===0?1:0,`floor ${floor}, seed ${seed}`);
  }
  const price=potionCost(floor);assert.ok(price>=12&&price<=48);
  if(floor%3!==0)continue;
  const run={...createRun("warrior",floor,42),phase:"shop",gold:100,potions:2};
  const first=buyFromMerchant(run,"potion");assert.equal(first.bought,true);assert.equal(first.run.potions,3);assert.equal(first.run.gold,100-price);
  assert.equal(buyFromMerchant({...first.run,potions:0},"potion").bought,false);
  assert.equal(buyFromMerchant({...run,potions:3},"potion").bought,false);
 }
});

test("floor transitions preserve the specified healing and existing relic bonuses",()=>{
 for(const job of JOB_IDS)for(let floor=1;floor<100;floor++)for(const bonus of [false,true]){
  const run={...createRun(job,floor,42),level:20,hp:1,mp:0,potions:2,relics:bonus?["r3","r8"]:[]};
  const {maxHp,maxMp}=stats(run),next=descendTo(run,floor+1);
  assert.equal(next.hp,Math.min(maxHp,1+Math.ceil(maxHp*(bonus?.26:.18))),`${job} floor ${floor}`);
  assert.equal(next.mp,Math.min(maxMp,bonus?5:3));assert.equal(next.potions,2);
 }
});

test("all jobs start with one potion and use the same heal, cure, and enemy turn",()=>{
 for(const job of JOB_IDS)for(const level of [1,5,20,50]){
  const base=createRun(job,1,42);assert.equal(base.potions,1);
  const enemy={...enemyFor({id:1,x:1,y:1,kind:0,boss:false},1),intent:"attack",atk:1};
  const run={...base,level,hp:1,phase:"battle",battle:enemy,statuses:["poison","bleed","curse","blind","paralysis"].map(kind=>({kind,turns:2}))};
  const maxHp=stats(run).maxHp,expected=Math.min(maxHp-1,Math.max(18,Math.ceil(maxHp*.45)));
  const action=resolveBattleAction(run,"potion").run;
  assert.equal(action.hp,1+expected,`${job} level ${level}`);assert.equal(action.potions,0);assert.deepEqual(action.statuses,[]);
  assert.ok(action.pendingEnemyTurn,`${job} level ${level}`);
  const pending=action.pendingEnemyTurn,after=resolveEnemyTurn({...action,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip).run;
  assert.ok(after.hp<action.hp,`${job} level ${level} must face the announced attack`);
 }
});
