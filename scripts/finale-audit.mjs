import { pathToFileURL } from "node:url";
import { stats, supplyUnavailableReason, SUPPLY_IDS } from "../app/game-rules.ts";
import { forecastEnemyTurn, resolveBattleAction, resolveEnemyTurn, resolveSupply } from "../app/battle-engine.ts";
import { skillCost } from "../app/skills.ts";
import { actionFor, runCampaignAudit } from "./campaign-audit.mjs";

// These scenarios are diagnostic only. They do not write saves or add supplies to the game.
const variants={
  current:run=>run,
  fullHp:run=>({...run,hp:stats(run).maxHp}),
  fullMp:run=>({...run,mp:stats(run).maxMp}),
  atLeastOnePotion:run=>({...run,potions:Math.max(1,run.potions)}),
  attack96:run=>({...run,battle:{...run.battle,atk:Math.floor(run.battle.atk*.96)}}),
  attack92:run=>({...run,battle:{...run.battle,atk:Math.floor(run.battle.atk*.92)}}),
  attack88:run=>({...run,battle:{...run.battle,atk:Math.floor(run.battle.atk*.88)}}),
};

function resolveTurn(run,command){
  const action=command.startsWith("c")?resolveSupply(run,command):resolveBattleAction(run,command);
  const pending=action.run.pendingEnemyTurn;
  if(action.victory||action.death||!pending)return action;
  return resolveEnemyTurn({...action.run,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip);
}

export function replayFinale(input,readWarnings,variant="current"){
  if(input.floor!==100||input.phase!=="battle"||!input.battle?.boss||input.pendingEnemyTurn)throw new RangeError("Expected the start of a final-boss player turn.");
  if(!Object.hasOwn(variants,variant))throw new RangeError("Unknown final-boss scenario.");
  let run=variants[variant](input),last=null,phaseTwo=false,focusGuards=0,focusMp=0;
  for(let turns=1;turns<=100;turns++){
    const before=run;
    phaseTwo ||= run.battle.hp*2<=run.battle.maxHp;
    last=actionFor(run,readWarnings,last);
    const outcome=resolveTurn(run,last);
    run=outcome.run;
    if(last==="guard"&&run.mp>before.mp&&forecastEnemyTurn(before).finalFocusWindow){focusGuards++;focusMp+=run.mp-before.mp;}
    if(outcome.victory)return {won:true,phaseTwo,turns,hp:run.hp,potions:run.potions,focusGuards,focusMp};
    if(outcome.death){
      const choices=["attack","guard",...SUPPLY_IDS.filter(id=>!supplyUnavailableReason(before,id))];
      if(before.mp>=skillCost(before,0))choices.push("skill1");
      if(before.mp>=skillCost(before,1))choices.push("skill2");
      if(before.potions&&(before.hp<stats(before).maxHp||before.statuses.length))choices.push("potion");
      if(before.bombs)choices.push("bomb");
      // The actual random roll is only replayed for diagnostics, never for the bot's choice.
      const alternatives=choices.filter(choice=>choice!==last).filter(choice=>{
        const alt=resolveTurn(before,choice);
        return alt.run!==before&&!alt.death&&alt.run.hp>0&&(alt.run.phase==="ending"||alt.run.battle?.turn>before.battle.turn);
      });
      return {won:false,phaseTwo,turns,hp:run.hp,potions:run.potions,focusGuards,focusMp,cause:outcome.death.cause,
        intent:outcome.death.intent,terminal:{hadPotion:before.potions>0,couldSurvive:alternatives.length>0,guardCouldSurvive:alternatives.includes("guard")}};
    }
  }
  return {won:false,phaseTwo,turns:100,hp:run.hp,potions:run.potions,focusGuards,focusMp,cause:"stalemate"};
}

export function runFinaleAudit(seeds,options={}){
  const arrivals=[],samples=[];
  const campaign=runCampaignAudit(seeds,{...options,onFinalFloor:(run,context)=>arrivals.push({run,...context}),onFinalEntry:(run,context)=>samples.push({run,...context})});
  const resources=rows=>{
    const total={noPotion:0,hpBelowHalf:0,hpAtMost35:0,mpBelowQuarter:0,ailments:0};
    for(const {run} of rows){
      const st=stats(run);
      total.noPotion+=Number(!run.potions);
      total.hpBelowHalf+=Number(run.hp*2<st.maxHp);
      total.hpAtMost35+=Number(run.hp/st.maxHp<=.35);
      total.mpBelowQuarter+=Number(run.mp*4<st.maxMp);
      total.ailments+=Number(run.statuses.length>0);
    }
    return total;
  };
  const cohorts=[false,true].map(readWarnings=>{
    const rooms=samples.filter(s=>s.readWarnings===readWarnings);
    const basedOn=campaign.cohorts.filter(row=>row.readWarnings===readWarnings);
    const reached=basedOn.reduce((sum,row)=>sum+(row.reached[100]?.count??0),0);
    const scenarios=Object.fromEntries(Object.keys(variants).map(id=>[id,{wins:0,phaseTwo:0,deadBy:{},terminalNoPotion:0,otherMoveCouldSurvive:0,guardCouldSurvive:0,focusGuards:0,focusMp:0}]));
    for(const {run} of rooms){
      for(const id of Object.keys(variants)){
        const outcome=replayFinale(run,readWarnings,id),group=scenarios[id];
        group.wins+=Number(outcome.won);
        group.phaseTwo+=Number(outcome.phaseTwo);
        group.focusGuards+=outcome.focusGuards;
        group.focusMp+=outcome.focusMp;
        if(outcome.cause){
          const key=(outcome.phaseTwo?"P2 ":"P1 ")+outcome.cause;
          group.deadBy[key]=(group.deadBy[key]??0)+1;
        }
        if(outcome.terminal){
          group.terminalNoPotion+=Number(!outcome.terminal.hadPotion);
          group.otherMoveCouldSurvive+=Number(outcome.terminal.couldSurvive);
          group.guardCouldSurvive+=Number(outcome.terminal.guardCouldSurvive);
        }
      }
    }
    const logged=basedOn.reduce((sum,row)=>sum+row.clears,0);
    const landed=arrivals.filter(s=>s.readWarnings===readWarnings);
    if(scenarios.current.wins!==logged||landed.length!==reached)throw new Error("Replay no longer agrees with the real campaign.");
    return {readWarnings,reached,entered:rooms.length,statsAtArrival:resources(landed),statsAtEntry:resources(rooms),scenarios};
  });
  return {kind:"final-boss-paired-audit",seeds,seedOffset:campaign.seedOffset,art:campaign.art,trials:campaign.trials,cohorts};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const option=name=>process.argv.find(arg=>arg.startsWith(`--${name}=`))?.split("=")[1];
  const report=runFinaleAudit(Number(option("seeds")??160),{seedOffset:Number(option("seed-offset")??0),art:option("art"),jobs:option("job")?[option("job")]:undefined});
  console.log(JSON.stringify(report,null,2));
}
