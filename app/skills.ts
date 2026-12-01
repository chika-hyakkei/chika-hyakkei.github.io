import { translate, type Locale } from "./i18n.ts";
import type { BattlePose, BattlePresentationFx } from "./battle-presentation.ts";
import type { JobKey, Run } from "./game-types.ts";

export const SKILL_COSTS:Record<JobKey,readonly [number,number]>={warrior:[3,2],thief:[3,3],priest:[4,3],mage:[4,5],knight:[3,3],sage:[5,6],samurai:[4,3],alchemist:[5,6]};
export const ART_MASTERY=12;
type ArtSpec={id:string;slot:0|1;cost:number;ja:string;en:string;detail:readonly [string,string];pose:BattlePose;fx:BattlePresentationFx};
export const MASTERY_ARTS={
  warrior:{id:"flank-cut",slot:0,cost:3,ja:"側面打ち",en:"Flank Cut",detail:["通常は強打より弱いが、敵の防御を崩す","Less raw damage; cuts through guard"],pose:"attack",fx:"slash"},
  thief:{id:"trip-strike",slot:1,cost:4,ja:"足払い",en:"Trip Strike",detail:["小さな武器攻撃。命中で通常攻撃を止める","Light weapon damage; interrupts normal hits"],pose:"attack",fx:"slash"},
  priest:{id:"cleanse",slot:1,cost:3,ja:"浄め",en:"Cleanse",detail:["毒・出血を解除して小回復。なければ軽く防御","Cure poison or bleeding and heal, otherwise guard lightly"],pose:"guard",fx:""},
  mage:{id:"stone-shot",slot:0,cost:4,ja:"石弾",en:"Stone Shot",detail:["火球より弱い打撃。魔法反射を受けない","Weaker than Fireball; avoids magic reflection"],pose:"magic",fx:"magic"},
  knight:{id:"shield-cut",slot:1,cost:4,ja:"盾構え斬り",en:"Shield Cut",detail:["小さな武器攻撃。鉄壁より軽減が弱い","Light weapon damage; less protection than Bulwark"],pose:"guard",fx:""},
  sage:{id:"seal-light",slot:1,cost:6,ja:"封じの光",en:"Sealing Light",detail:["雷撃より弱い聖攻撃。命中で状態異常技を止める","Weaker holy hit; interrupts ailment moves"],pose:"magic",fx:"magic"},
  samurai:{id:"draw-parry",slot:0,cost:3,ja:"受け太刀",en:"Draw Parry",detail:["居合より弱い武器攻撃。強攻撃の被害を減らす","Weaker weapon hit; softens heavy attacks"],pose:"attack",fx:"slash"},
  alchemist:{id:"frost-draught",slot:0,cost:6,ja:"霜薬調合",en:"Frost Mixture",detail:["爆薬より弱い氷攻撃。命中で通常攻撃を止める","Weaker ice hit; interrupts normal attacks"],pose:"bomb",fx:"blast"},
} as const satisfies Record<JobKey,ArtSpec>;

export type MasteryArt=(typeof MASTERY_ARTS)[JobKey];
export type MasteryArtId=MasteryArt["id"];
type SkillRun=Pick<Run,"job"|"masteryArt">;

export function normalizeMasteryArt(value:unknown,job:JobKey){
  return value===MASTERY_ARTS[job].id?MASTERY_ARTS[job].id:undefined;
}

export function masteryArtFor(run:SkillRun,slot:0|1):MasteryArt|undefined{
  const art=MASTERY_ARTS[run.job];
  return art.slot===slot&&art.id===run.masteryArt?art:undefined;
}

export const skillCost=(run:SkillRun,slot:0|1)=>masteryArtFor(run,slot)?.cost??SKILL_COSTS[run.job][slot];
export const standardSkillName=(locale:Locale,job:JobKey,slot:0|1)=>translate(locale,`job.${job}.${slot===0?"skill1":"skill2"}`);
export const skillName=(locale:Locale,run:SkillRun,slot:0|1)=>{
  const art=masteryArtFor(run,slot);
  return art?art[locale]:standardSkillName(locale,run.job,slot);
};
