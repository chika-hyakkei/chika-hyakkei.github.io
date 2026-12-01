import assert from "node:assert/strict";
import test from "node:test";
import { createRun } from "../app/run-factory.ts";
import { generateFloor, W, H } from "../app/game-rules.ts";
import { normalizeRun } from "../app/game-save.ts";
import { REGIONAL_LAYOUTS, carveRegionalLandmark, regionalLayoutForFloor } from "../app/regional-layout.ts";

const around=[[1,0],[-1,0],[0,1],[0,-1]];
function reach(map,player){
 const key=({x,y})=>y*map[0].length+x;
 const todo=[player],found=new Set([key(player)]);
 for(const {x,y} of todo)for(const [dx,dy] of around){
  const p={x:x+dx,y:y+dy},tile=map[p.y]?.[p.x];
  if(tile===undefined||tile==="#"||found.has(key(p)))continue;
  todo.push(p);found.add(key(p));
 }
 return todo;
}
test("each regional room is a distinct connected walkable form",()=>{
 assert.equal(new Set(REGIONAL_LAYOUTS.map(region=>region.mask.join("/"))).size,10);
 for(const [band,profile] of REGIONAL_LAYOUTS.entries()){
  assert.equal(regionalLayoutForFloor((band+1)*10),profile);
  const map=profile.mask.map(row=>[...row]);
  const y=profile.mask.findIndex(row=>row.includes("@")),x=map[y].indexOf("@");
  assert.equal(reach(map,{x,y}).length,map.flat().filter(tile=>tile!=="#").length);
 }
});
test("landmarks do not replace map contents, disconnect routes, or alter old saves",()=>{
 for(let floor=1;floor<=100;floor++)for(let seed=0;seed<12;seed++){
  const made=generateFloor(floor,Math.imul(seed+1,2654435761));
  assert.ok(made.landmark);
  const {x,y}=made.landmark;
  assert.equal(made.map[y][x],".");
  assert.ok(made.map[0].every(tile=>tile==="#")&&made.map[H-1].every(tile=>tile==="#"));
  assert.ok(made.map.every(row=>row[0]==="#"&&row[W-1]==="#"));
  const reachable=reach(made.map,made.player);
  assert.equal(reachable.length,made.map.flat().filter(tile=>tile!=="#").length);
  assert.equal(made.map.flat().filter(tile=>tile===">").length,1);
  assert.equal(made.map.flat().filter(tile=>tile==="S").length,Number(floor%3===0));
  assert.equal(made.enemies.filter(e=>e.boss).length,Number(floor%10===0));
 }
 const run=createRun("warrior",53,81),legacy={...run,landmark:undefined};
 assert.deepEqual(normalizeRun(JSON.parse(JSON.stringify(run))).landmark,run.landmark);
 assert.equal(normalizeRun(legacy).landmark,undefined);
 assert.equal(normalizeRun({...legacy,landmark:{x:0,y:0}}).landmark,undefined);
 assert.equal(generateFloor(1,81,true).landmark,undefined);
});
test("the new room opens walls without moving service tiles or consuming a random roll",()=>{
 const map=Array.from({length:11},(_,y)=>Array.from({length:13},(_,x)=>y===5&&x>0&&x<12?".":"#"));
 map[5][5]="S";map[5][6]="$";map[5][7]=">";
 const replay=map.map(row=>row.slice());
 assert.deepEqual(carveRegionalLandmark(map,2,778,[]),carveRegionalLandmark(replay,2,778,[]));
 assert.deepEqual(map,replay);
 assert.deepEqual(map[5].slice(5,8),["S","$",">"]);
 assert.ok(map.flat().filter(tile=>tile===".").length>8);
});
