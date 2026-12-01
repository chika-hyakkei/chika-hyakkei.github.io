import assert from "node:assert/strict";
import test from "node:test";
import { defaultSound, normalizeSound, soundtrackFor, startGameTheme, startOpeningTheme } from "../app/music.ts";

test("untouched or malformed settings are silent and valid channels are independent",()=>{
 assert.deepEqual(normalizeSound(null),defaultSound);
 assert.deepEqual(normalizeSound({music:.75,effects:0}),{music:.75,effects:0});
 assert.deepEqual(normalizeSound({music:4,effects:-10}),{music:1,effects:0});
 assert.deepEqual(normalizeSound({music:"1",effects:Infinity}),defaultSound);
});

test("every game scene selects a soundtrack without replaying the finale at the result screen",()=>{
 const theme=overrides=>soundtrackFor({paused:false,descending:false,...overrides});
 assert.equal(theme({}),null);
 assert.equal(theme({phase:"explore",paused:true}),null);
 assert.equal(theme({phase:"explore"}),"dungeon");
 assert.equal(theme({phase:"relicChoice"}),"dungeon");
 assert.equal(theme({phase:"battle"}),"battle");
 assert.equal(theme({phase:"battle",boss:true}),"boss");
 assert.equal(theme({phase:"shop"}),"shop");
 assert.equal(theme({descending:true,result:"dead"}),"descent");
 assert.equal(theme({result:"dead"}),"death");
 assert.equal(theme({phase:"ending"}),theme({result:"clear"}));
 assert.equal(theme({result:"clear"}),"victory");
});

function audioClock(t){
 const tasks=new Map(), notes=[], nodes=[];
 let seq=0, wall=0;
 const context={currentTime:0,state:"running",destination:{}};
 const timer={
  setTimeout(fn,delay){const id=++seq;tasks.set(id,{time:wall+delay,fn});return id;},
  clearTimeout(id){tasks.delete(id);},
 };
 const original=Object.getOwnPropertyDescriptor(globalThis,"window");
 Object.defineProperty(globalThis,"window",{value:timer,configurable:true});
 t.after(()=>{if(original)Object.defineProperty(globalThis,"window",original);else delete globalThis.window;});
 const param=()=>({value:0,points:[],setValueAtTime(value){this.value=value;},cancelScheduledValues(){},linearRampToValueAtTime(value){this.points.push(value);},exponentialRampToValueAtTime(){}});
 const node=()=>{const out={disconnected:false,connect(){},disconnect(){this.disconnected=true;}};nodes.push(out);return out;};
 context.createGain=()=>Object.assign(node(),{gain:param()});
 context.createDynamicsCompressor=()=>Object.assign(node(),{threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()});
 context.createDelay=()=>Object.assign(node(),{delayTime:param()});
 context.createOscillator=()=>Object.assign(node(),{frequency:param(),detune:param(),start(when){notes.push({when,frequency:this.frequency.value,type:this.type});},stop(){}});
 function advance(ms,late=false){
  const end=wall+ms;
  for(;;){
   const next=[...tasks.entries()].sort((a,b)=>a[1].time-b[1].time)[0];
   if(!next||next[1].time>end)break;
   const [id,{fn,time}]=next;
   wall=late?end:time;context.currentTime=wall/1000;tasks.delete(id);fn();
  }
  wall=end;context.currentTime=wall/1000;
 }
 return {context,notes,nodes,tasks,advance};
}

test("tracks and regions actually differ when scheduled, and muting allocates no audio",t=>{
 const clock=audioClock(t);
 startOpeningTheme(clock.context,0);
 startGameTheme(clock.context,"battle",1,0);
 assert.equal(clock.nodes.length,0);
 const signature=(theme,band)=>{
  const start=clock.notes.length, stop=theme?startGameTheme(clock.context,theme,band):startOpeningTheme(clock.context);
  clock.advance(1000);
  stop();
  clock.advance(200);
  return clock.notes.slice(start).map(note=>[note.frequency,note.type]);
 };
 const scenes=[[null,1],["dungeon",1],["dungeon",2],["battle",1],["boss",1],["boss",5],["boss",10],["shop",1],["descent",1],["victory",10],["death",1]];
 const signatures=scenes.map(([scene,band])=>signature(scene,band));
 assert.ok(signatures.every(notes=>notes.length>5));
 assert.equal(new Set(signatures.map(value=>JSON.stringify(value))).size,scenes.length);
 assert.equal(clock.tasks.size,0);
});

test("the scheduler does not dump missed notes and stopping frees the track",t=>{
 const clock=audioClock(t),cursor={step:0};
 const stop=startGameTheme(clock.context,"dungeon",1,.5,cursor);
 assert.ok(clock.notes.every(note=>note.when>=.03));
 assert.equal(clock.nodes[0].gain.points[0],.075);
 clock.advance(250);
 const count=clock.notes.length;
 clock.advance(10_000,true);
 const late=clock.notes.slice(count);
 assert.ok(late.length>0&&late.length<10);
 assert.ok(late.every(note=>note.when>10));
 const held=cursor.step;
 stop();stop();
 clock.advance(500);
 assert.equal(clock.tasks.size,0);
 assert.equal(cursor.step,held);
 assert.ok(clock.nodes.slice(0,5).every(node=>node.disconnected));
 const resumed=startGameTheme(clock.context,"dungeon",1,.5,cursor);
 assert.equal(cursor.step,held+1);
 resumed();
 clock.advance(200);
 assert.equal(clock.tasks.size,0);
});

test("death and victory end once and do not resume after their last note",t=>{
 const clock=audioClock(t);
 for(const theme of ["death","victory"]){
  const cursor={step:0};
  startGameTheme(clock.context,theme,10,1,cursor);
  clock.advance(12000);
  assert.ok(cursor.step>0);
  assert.equal(clock.tasks.size,0);
  const count=clock.notes.length;
  startGameTheme(clock.context,theme,10,1,cursor);
  clock.advance(12000);
  assert.equal(clock.notes.length,count);
 }
});
