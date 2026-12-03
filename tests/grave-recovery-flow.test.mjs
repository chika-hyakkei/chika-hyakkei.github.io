import assert from "node:assert/strict";
import test from "node:test";
import { createRun } from "../app/run-factory.ts";
import { defaultMeta, normalizeMeta, normalizeRun } from "../app/game-save.ts";
import { graveFromRun, prepareGraveRecovery } from "../app/progression.ts";
import { gear } from "../app/game-rules.ts";

test("one lost consumable is transferred and a second claim is impossible",()=>{
 const death={...createRun("warrior",10,1),potions:2,bombs:1,supplies:{c9:3}};
 const grave=graveFromRun(death);
 const meta=normalizeMeta({...defaultMeta,grave});
 const start={...createRun("warrior",10,2),phase:"recoveryChoice",recovery:[],potions:1};
 const result=prepareGraveRecovery(start,meta,{supplyId:"c9"});
 assert.equal(result.run.supplies.c9,1);
 assert.equal(result.meta.grave,null);
 assert.equal(prepareGraveRecovery(result.run,result.meta,{supplyId:"c9"}),null);
 assert.equal(normalizeRun(result.run).supplies.c9,1);
});
test("full capacity, absent items and wrong floor cannot erase the grave",()=>{
 const item={...gear[0],uid:4};
 const meta={...defaultMeta,grave:{floor:5,items:[item],supplies:[{id:"c1"}]}};
 const start={...createRun("warrior",5,2),phase:"recoveryChoice",recovery:[item],potions:3};
 assert.equal(prepareGraveRecovery(start,meta,{supplyId:"c1"}),null);
 assert.equal(prepareGraveRecovery({...start,floor:6},meta,{gearUid:4}),null);
 assert.equal(prepareGraveRecovery(start,meta,{gearUid:99}),null);
 const accepted=prepareGraveRecovery(start,meta,{gearUid:4});
 assert.equal(accepted.run.inventory.length,1);
 assert.equal(accepted.meta.grave,null);
 assert.equal(prepareGraveRecovery(start,meta,{abandon:true}).meta.grave,null);
});
