import assert from "node:assert/strict";
import test from "node:test";
import { encounter } from "../app/exploration.ts";
import { createRun } from "../app/run-factory.ts";
import { replayFinale, runFinaleAudit } from "../scripts/finale-audit.mjs";
import { simulateCampaign } from "../scripts/campaign-audit.mjs";

const bossTurn=()=>{
 const run=createRun("warrior",100,41);
 return encounter({...run,level:90,hp:24,mp:15,potions:0},run.enemies.find(enemy=>enemy.boss));
};

test("finale replays share engine rules, isolate supply changes and never mutate the arrival",()=>{
 const battle=bossTurn(),before=structuredClone(battle);
 const original=replayFinale(battle,true);
 assert.equal(original.won,false);
 assert.equal(original.turns,1);
 assert.equal(original.intent,"attack");
 assert.equal(original.terminal.hadPotion,false);
 assert.deepEqual(replayFinale(battle,true),original);
 assert.ok(replayFinale(battle,true,"fullHp").turns>original.turns);
 assert.equal(replayFinale(battle,true,"fullMp").turns,original.turns);
 assert.deepEqual(battle,before);
 assert.throws(()=>replayFinale({...battle,floor:99},true),/final-boss/);
 assert.throws(()=>replayFinale(battle,true,"not-a-scenario"),/Unknown/);
});

test("the campaign hooks collect the same timing, survive save values, and do not change procured outcomes",()=>{
 const arrivals=[],entries=[];
 const seed=Math.imul(3,0x9e3779b1)>>>0,base=simulateCampaign(seed,"priest","sustain",true);
 const measured=simulateCampaign(seed,"priest","sustain",true,{
  onFinalFloor:(run,context)=>arrivals.push({run,context}),onFinalEntry:(run,context)=>entries.push({run,context}),
 });
 assert.deepEqual(base,measured);
 assert.equal(arrivals.length,Number(Boolean(base.reached[100])));
 assert.equal(entries.length,Number(base.finalFight));
 if(arrivals.length)assert.equal(arrivals[0].run.phase,"explore");
 if(entries.length)assert.equal(replayFinale(entries[0].run,true).won,base.cleared);
 const sample=runFinaleAudit(8,{jobs:["priest"],builds:["sustain"],tactics:[true]});
 assert.ok(sample.cohorts[1].entered>0);
 assert.ok(sample.cohorts[1].reached>=sample.cohorts[1].entered);
 assert.equal(sample.cohorts[1].scenarios.current.wins+Object.values(sample.cohorts[1].scenarios.current.deadBy).reduce((a,b)=>a+b,0),sample.cohorts[1].entered);
});
