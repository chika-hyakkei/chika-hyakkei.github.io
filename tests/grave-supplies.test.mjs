import assert from "node:assert/strict";
import test from "node:test";
import { lostSupplies, normalizeLostSupplies, recoverLostSupply } from "../app/grave-supplies.ts";
import { createRun } from "../app/run-factory.ts";

test("recovery candidates preserve a single copy of each actual consumable",()=>{
 const run={...createRun("warrior",1,1),potions:3,bombs:2,supplies:{c2:2,c9:1}};
 assert.deepEqual(lostSupplies(run),[{id:"c1"},{id:"c3"},{id:"c2"},{id:"c9"}]);
 assert.deepEqual(normalizeLostSupplies([{id:"c9"},{id:"c1"},{id:"c1"},{id:"bad"},null]),[{id:"c1"},{id:"c9"}]);
 assert.deepEqual(normalizeLostSupplies(undefined),[]);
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
