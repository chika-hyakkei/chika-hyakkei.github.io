import assert from "node:assert/strict";
import test from "node:test";
import { commitGravePair, resumeGravePair } from "../app/grave-transaction.ts";
import { loadRecoverable } from "../app/storage.ts";

class Store {
 values=new Map(); calls=0; failAt=Infinity;
 getItem(k){return this.values.get(k)??null;}
 setItem(k,v){if(++this.calls===this.failAt)throw Error("storage failure");this.values.set(k,v);}
 removeItem(k){if(++this.calls===this.failAt)throw Error("storage failure");this.values.delete(k);}
}
const valid=v=>v&&typeof v==="object"&&v.valid===true;
test("every interrupted write either retains old state or replays the exact pair",()=>{
 for(let fail=1;fail<=6;fail++){
  const storage=new Store();
  storage.values.set("run",JSON.stringify({valid:true,old:true}));
  storage.values.set("meta",JSON.stringify({valid:true,old:true}));
  storage.failAt=fail;
  assert.equal(commitGravePair(storage,"journal","run","meta","runBackup","metaBackup",'{"valid":true,"new":1}','{"valid":true,"new":2}'),false);
  storage.failAt=Infinity;
  const resumed=resumeGravePair(storage,"journal","run","meta","runBackup","metaBackup",valid,valid);
  if(fail===1){
   assert.equal(resumed,"none");
   assert.equal(JSON.parse(storage.getItem("run")).old,true);
   assert.equal(JSON.parse(storage.getItem("meta")).old,true);
  }else{
   assert.equal(resumed,"replayed");
   assert.equal(JSON.parse(storage.getItem("run")).new,1);
   assert.equal(JSON.parse(storage.getItem("meta")).new,2);
   assert.equal(JSON.parse(storage.getItem("runBackup")).new,1);
   assert.equal(JSON.parse(storage.getItem("metaBackup")).new,2);
   assert.equal(resumeGravePair(storage,"journal","run","meta","runBackup","metaBackup",valid,valid),"none");
  }
 }
});
test("invalid or mismatched journal is retained without changing either save",()=>{
 const storage=new Store();
 storage.values.set("journal",JSON.stringify({runKey:"elsewhere",metaKey:"meta",run:'{"valid":true}',meta:'{"valid":true}'}));
 assert.equal(resumeGravePair(storage,"journal","run","meta","runBackup","metaBackup",valid,valid),"invalid");
 assert.ok(storage.getItem("journal"));
 assert.equal(storage.getItem("run"),null);
 assert.equal(storage.getItem("meta"),null);
});
test("a journal from the previous version replays and refreshes both backups",()=>{
 const storage=new Store();
 storage.values.set("journal",JSON.stringify({runKey:"run",metaKey:"meta",run:'{"valid":true,"new":1}',meta:'{"valid":true,"new":2}'}));
 storage.values.set("runBackup",'{"valid":true,"old":true}');
 storage.values.set("metaBackup",'{"valid":true,"old":true}');
 assert.equal(resumeGravePair(storage,"journal","run","meta","runBackup","metaBackup",valid,valid),"replayed");
 assert.equal(JSON.parse(storage.getItem("runBackup")).new,1);
 assert.equal(JSON.parse(storage.getItem("metaBackup")).new,2);
});
test("a corrupt current save falls back to the post-recovery pair, not a claimable grave",()=>{
 const storage=new Store();
 storage.values.set("runBackup",'{"valid":true,"phase":"recoveryChoice"}');
 storage.values.set("metaBackup",'{"valid":true,"grave":true}');
 assert.equal(commitGravePair(storage,"journal","run","meta","runBackup","metaBackup",'{"valid":true,"phase":"explore"}','{"valid":true,"grave":false}'),true);
 storage.values.set("run","broken");storage.values.set("meta","broken");
 assert.equal(loadRecoverable(storage,"run","runBackup","badRun",v=>valid(v)?v:null).value.phase,"explore");
 assert.equal(loadRecoverable(storage,"meta","metaBackup","badMeta",v=>valid(v)?v:null).value.grave,false);
});
