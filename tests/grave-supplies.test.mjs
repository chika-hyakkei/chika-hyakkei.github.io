import assert from "node:assert/strict";
import test from "node:test";
import { lostSupplies, normalizeLostSupplies, recoverLostSupply } from "../app/grave-supplies.ts";
import { createRun } from "../app/run-factory.ts";
import { defaultMeta, normalizeMeta } from "../app/game-save.ts";
import { gear } from "../app/game-rules.ts";

test("recovery candidates preserve a single copy of each actual consumable",()=>{
 const run={...createRun("warrior",1,1),potions:3,bombs:2,supplies:{c2:2,c9:1}};
 assert.deepEqual(lostSupplies(run),[{id:"c1"},{id:"c3"},{id:"c2"},{id:"c9"}]);
 assert.deepEqual(normalizeLostSupplies([{id:"c9"},{id:"c1"},{id:"c1"},{id:"bad"},null]),[{id:"c1"},{id:"c9"}]);
 assert.deepEqual(normalizeLostSupplies(undefined),[]);
});
test("legacy gear graves and supply-only graves round trip without losing either kind",()=>{
 const item={...gear[0],uid:1};
 const legacy=normalizeMeta({...defaultMeta,grave:{floor:10,items:[item]}});
 assert.equal(legacy.grave.items[0].id,item.id);
 assert.deepEqual(legacy.grave.supplies,[]);
 const newer=normalizeMeta({...defaultMeta,grave:{floor:20,items:[],supplies:[{id:"c1"},{id:"c9"}]}});
 assert.deepEqual(newer.grave.supplies,[{id:"c1"},{id:"c9"}]);
 assert.deepEqual(normalizeMeta(JSON.parse(JSON.stringify(newer))).grave,newer.grave);
});
test("recovery respects each capacity and never changes the input",()=>{
 const base={...createRun("warrior",1,1),phase:"recoveryChoice",potions:0,bombs:0,supplies:{}};
 assert.equal(recoverLostSupply(base,"c1").potions,1);
 assert.equal(recoverLostSupply(base,"c3").bombs,1);
 assert.equal(recoverLostSupply(base,"c9").supplies.c9,1);
 assert.equal(base.potions,0);
 for(const [id,run] of [["c1",{...base,potions:3}],["c3",{...base,bombs:2}],["c9",{...base,supplies:{c2:5}}]])
  assert.equal(recoverLostSupply(run,id),run);
 assert.equal(recoverLostSupply({...base,phase:"explore"},"c1").potions,0);
});
