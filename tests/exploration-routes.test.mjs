import assert from "node:assert/strict";
import test from "node:test";
import { mapFrame, planTapStep, stepDungeon, visibleBattleRisk } from "../app/exploration.ts";
import { atIntroExit, H, W } from "../app/game-rules.ts";
import { createRun } from "../app/run-factory.ts";
import { normalizeRun } from "../app/game-save.ts";
import { resolveBattleAction } from "../app/battle-engine.ts";

const tileAt=(run,tile)=>{
 const y=run.map.findIndex(row=>row.includes(tile));
 return {x:run.map[y].indexOf(tile),y};
};
const into=(run,to)=>stepDungeon(run,to.x-run.player.x,to.y-run.player.y);
function walkSafe(run,goal){
 const floor=run.floor;
 for(let i=0;i<30;i++){
  const route=planTapStep(run,goal);
  if("stop" in route)return {run,stop:route.stop};
  run=into(run,route.step);
  if(run.floor!==floor||run.phase!=="explore")return {run,stop:"interaction"};
 }
 throw new Error("Auto movement did not stop within the starter room");
}

test("1F–3F each offer a route to the stairs without a fight, and 3F shop is optional",()=>{
 for(const seed of [0,65536])for(const floor of [1,2,3]){
  const initial=createRun("warrior",floor,seed,"AUDIT","intro",true);
  const safe=walkSafe(initial,tileAt(initial,">")).run;
  assert.equal(safe.kills,0);
  assert.equal(safe.chestsOpened,0);
  assert.equal(safe.floor,Math.min(floor+1,3));
  if(floor!==3)continue;
  assert.ok(atIntroExit(safe));
  const shopped=walkSafe(initial,tileAt(initial,"S")).run;
  assert.equal(shopped.phase,"shop");
  assert.equal(shopped.kills,0);
  assert.ok(atIntroExit(walkSafe({...shopped,phase:"explore"},tileAt(initial,">")).run));
 }
});

test("a chest detour stops before its visible guard until a deliberate step attacks it",()=>{
 for(const seed of [0,65536])for(const floor of [1,2,3]){
  const initial=createRun("warrior",floor,seed,"AUDIT","intro",true);
  const chest=tileAt(initial,"$"),guard=initial.enemies[0];
  const cautious=walkSafe(initial,chest);
  assert.equal(cautious.stop,"unsafe");
  assert.deepEqual(cautious.run.enemies[0],guard);
  assert.equal(cautious.run.chestsOpened,0);
  assert.equal(cautious.run.phase,"explore");
  assert.equal(visibleBattleRisk(cautious.run,guard),true);
  const battle=into(cautious.run,guard);
  assert.equal(battle.phase,"battle");
  if(floor===1)assert.equal(battle.battle.intent,"heavy");
  const won=resolveBattleAction({...battle,battle:{...battle.battle,hp:1}},"attack").run;
  const opened=walkSafe(won,chest).run;
  assert.equal(opened.chestsOpened,1);
  assert.ok(opened.opened.includes(chest.y*W+chest.x));
 }
});

test("tap routing reassesses a moving enemy, stops before contact and does not leak hidden enemies",()=>{
 const map=Array.from({length:H},(_,y)=>Array.from({length:W},(_,x)=>y===5&&x>=1&&x<=10?".":"#"));
 const seen=map.map(row=>row.map(tile=>tile==="."));
 const initial={...createRun("warrior",6,123),map,seen,player:{x:1,y:5},enemies:[{id:1,x:7,y:5,kind:0,boss:false}]};
 const {run,stop}=walkSafe(initial,{x:9,y:5});
 assert.equal(stop,"unsafe");
 assert.equal(run.phase,"explore");
 assert.deepEqual(run.player,{x:3,y:5});
 assert.equal(visibleBattleRisk(run,{x:4,y:5}),true);
 assert.equal(into(run,{x:4,y:5}).phase,"battle");
 const fog=run.seen.map(row=>row.slice());
 fog[5][5]=false;
 assert.equal(visibleBattleRisk({...run,seen:fog},{x:4,y:5}),false);
});

test("an unrelated chest, shop or stairs are never used as a pass-through tile",()=>{
 const map=Array.from({length:H},(_,y)=>Array.from({length:W},(_,x)=>(y===5||y===6)&&x>=1&&x<=5?".":"#"));
 const seen=map.map(row=>row.map(tile=>tile!== "#"));
 const initial={...createRun("warrior",6,123),map,seen,player:{x:1,y:5},enemies:[]};
 for(const tile of ["$","S",">"]){
  map[5][2]=tile;
  assert.deepEqual(planTapStep(initial,{x:5,y:5}),{step:{x:1,y:6}});
  assert.deepEqual(planTapStep(initial,{x:2,y:5}),{step:{x:2,y:5}});
 }
});

test("cropping a saved starter room keeps the same coordinates and navigation",()=>{
 const initial=createRun("warrior",1,65536,"AUDIT","intro",true),frame=mapFrame(initial);
 assert.ok(frame.width<W&&frame.height<H);
 for(const point of [initial.player,initial.enemies[0],tileAt(initial,"$"),tileAt(initial,">")]){
  assert.ok(point.x>=frame.left&&point.x<frame.left+frame.width);
  assert.ok(point.y>=frame.top&&point.y<frame.top+frame.height);
 }
 assert.deepEqual(mapFrame(normalizeRun(JSON.parse(JSON.stringify(initial)))),frame);
 assert.deepEqual(mapFrame({...initial,intro:false}),{left:0,top:0,width:W,height:H});
});
