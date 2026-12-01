import assert from "node:assert/strict";
import test from "node:test";
import { createRun } from "../app/run-factory.ts";
import { descendTo, planTapStep, stepDungeon } from "../app/exploration.ts";
import { buyFromMerchant, equipFromBag, merchantOffers, potionCost, sellToMerchant } from "../app/shop-rules.ts";
import { runCampaignAudit, simulateCampaign, survivesPotionTurn } from "../scripts/campaign-audit.mjs";

const approachStarterBattle=(first)=>{
 const enemy=first.enemies[0];
 let run=first;
 for(let i=0;i<20;i++){
  const route=planTapStep(run,enemy);
  if("stop" in route)return stepDungeon(run,enemy.x-run.player.x,enemy.y-run.player.y);
  run=stepDungeon(run,route.step.x-run.player.x,route.step.y-run.player.y);
 }
 throw new Error("Starter battle couldn't be reached");
};

test("the campaign traverses real maps, buys supplies, and reproduces each seed",()=>{
 const first=simulateCampaign(2654435761,"warrior","sustain",true,{intro:true});
 const second=simulateCampaign(2654435761,"warrior","sustain",true,{intro:true});
 assert.deepEqual(first,second);
 assert.ok(first.steps>10&&first.turns>0&&first.opened>0&&first.shopVisits>0);
 assert.ok(first.reached[4]);
 assert.equal(first.potions,1+first.potionFlow.fromChests+first.potionFlow.fromShops-first.potionFlow.used);
 const report=runCampaignAudit(1,{jobs:["warrior"],builds:["attack","guard"]});
 assert.equal(report.trials,4);
 assert.equal(report.cohorts.length,4);
});

test("a potion diagnostic replays only the terminal turn and leaves the source untouched",()=>{
 const run=approachStarterBattle(createRun("warrior",1,0,"AUDIT","potion",true));
 const recoverable={...run,hp:2,potions:0};
 assert.equal(survivesPotionTurn(recoverable),true);
 assert.equal(recoverable.potions,0);
 assert.equal(recoverable.hp,2);
 assert.equal(survivesPotionTurn({...recoverable,battle:{...run.battle,atk:100}}),false);
});

test("walking uses the same encounter and floor-recovery rules as the interface",()=>{
 const first=createRun("warrior",1,0,"AUDIT","first",true);
 const approaching=approachStarterBattle(first);
 assert.equal(approaching.phase,"battle");
 assert.equal(approaching.battle.intent,"heavy");
 assert.equal(first.phase,"explore");
 assert.equal(stepDungeon(first,1,1),first);
 const hurt={...first,hp:10,mp:0,statuses:[{kind:"poison",turns:1},{kind:"curse",turns:3}],shopPotionAvailable:false};
 const next=descendTo(hurt,2);
 assert.equal(next.hp,16);
 assert.equal(next.mp,3);
 assert.deepEqual(next.statuses,[{kind:"curse",turns:2}]);
 assert.equal(next.shopPotionAvailable,true);
 assert.equal(descendTo(next,101),next);
});

test("the alternative first descent path is simulated with no forced fights or detours",()=>{
 const result=simulateCampaign(2654435761,"warrior","sustain",true,{intro:true,introRoute:"stairs"});
 assert.equal(result.introRoute,"stairs");
 assert.deepEqual(result.reached[4],{level:1,hp:30,potions:1});
 assert.throws(()=>runCampaignAudit(1,{introRoute:"stairs"}),/only with --intro/);
});

test("merchant inventory, potion stock, and equipment swaps stay consistent",()=>{
 const initial={...createRun("warrior",3,1),phase:"shop",gold:500,potions:2};
 const paid=buyFromMerchant(initial,"potion");
 assert.equal(paid.bought,true);
 assert.equal(paid.run.gold,500-potionCost(3));
 assert.equal(paid.run.potions,3);
 assert.equal(paid.run.shopPotionAvailable,false);
 assert.equal(buyFromMerchant({...paid.run,potions:0},"potion").bought,false);
 assert.equal(buyFromMerchant({...initial,potions:3},"potion").bought,false);
 const first=merchantOffers(3)[0],second=merchantOffers(27)[0];
 const geared=buyFromMerchant(buyFromMerchant(initial,first).run,second).run;
 assert.equal(geared.equipment.weapon.id,second.id);
 assert.equal(geared.inventory[0].id,first.id);
 const swapped=equipFromBag(geared,geared.inventory[0].uid);
 assert.equal(swapped.equipment.weapon.id,first.id);
 const sold=sellToMerchant(swapped,swapped.inventory[0].uid);
 assert.equal(sold.inventory.length,0);
 assert.equal(sold.gold,swapped.gold+Math.floor(second.price/2));
 const full={...geared,inventory:Array.from({length:8},(_,i)=>({...first,uid:9+i}))};
 assert.equal(buyFromMerchant(full,first).bought,false);
});
