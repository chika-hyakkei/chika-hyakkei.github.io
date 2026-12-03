"use client";

import { Component, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { MONSTER_SPRITES, portraitIndex } from "./monster-sprites";
import { BOSS_MONSTERS, BOSS_TACTICS, MONSTER_CATALOG, baseIndexForKind, damageMultiplierFor, encodedMonsterKind, monsterForBattle, monsterRecordFor, type DamageKind } from "./monsters";
import { ITEM_CATALOG, PASSIVE_LABELS, equipmentItems, WEAPON_STYLE_LABELS, weaponStyleFor, itemById, type PassiveKey } from "./items";
import { soundtrackFor, startGameTheme, startOpeningTheme, defaultSound, normalizeSound, SOUND_KEY, type SoundSettings, type GameTheme } from "./music";
import { TELEMETRY_KEY, emptyTelemetry, normalizeTelemetry, recordFloor, recordRunEnd, recordRunStart, telemetryExport, touchTelemetry, type TestTelemetry } from "./telemetry";
import { RankingError, flushPendingRankings, loadRanking, rankingAvailable, rankingPlayerId, submitRankingReliably, type RankingEntry } from "./ranking";
import { finalizeRunViewState } from "./run-end";
import { UPDATE_NOTES } from "./updates";
import { clearRecoverable, loadRecoverable, saveRecoverable } from "./storage";
import { ONBOARDING_KEY, emptyGuideProgress, nextGuideStep, normalizeGuideProgress, type GuideProgress } from "./onboarding";
import { LOCALE_STORAGE_KEY, QUEST_KEYS, detectLocale, normalizeQuestKey, translate, type Locale, type QuestKey, type TranslationKey } from "./i18n";
import { retreatEnemyAfterEscape } from "./escape";
import { ENEMY_IMPACT_DELAY_MS, PLAYER_IMPACT_DELAY_MS, battlePresentation, canIssueBattleCommand, type BattleCommand } from "./battle-presentation";
import { depthThemeForFloor } from "./depth-themes";
import { regionalLayoutForFloor } from "./regional-layout";
import { localizedBattleName, localizedBossTactic, localizedDepth, localizedItem, localizedMonster, passiveLabel, pick, statusAccessibleLabel } from "./content-localization";
import { createDescent, descentLoanTier, descentStartingLevel, descentSupplyAward, descentTargetFloor, descentCheckpointOptions, descentLandingFloor, type DescentState } from "./descent";
import { englishGameNotice } from "./game-feedback";
import { createCheckpointRun, createRun, STARTING_KITS, STARTING_KIT_MASTERY, withMasteryArt, withStartingKit, type StartingKit } from "./run-factory";
import { ART_MASTERY, MASTERY_ARTS, masteryArtFor, skillCost, skillName, standardSkillName, type MasteryArtId } from "./skills";
import { descendTo, mapFrame, planTapStep, stepDungeon, stepsApart, visibleBattleRisk } from "./exploration";
import { buyFromMerchant, equipFromBag, inventoryBlocksGear, merchantOffers, potionCost, sellToMerchant } from "./shop-rules";
import { bossArchiveKey, lostGear, recordBestiary, questMasteryBonus, titleFor, updateMetaAfterRun, prepareGraveRecovery } from "./progression";
import { commitGravePair as writeGravePair, resumeGravePair as replayGravePair } from "./grave-transaction";
import { containDialogFocus } from "./dialog-focus";
import type { LostSupplyId } from "./grave-supplies";
import { FINAL_TITLE, HERO_COLORS, heroColorFor, unlockedHeroColor } from "./wardrobe";
import { forecastEnemyTurn, forecastPotionUse, forecastSupplyUse, mageSpellHint, resolveBattleAction, resolveEnemyTurn, resolveSupply, type BattleResolution } from "./battle-engine";
import { DescentGame } from "./descent-game";
import "./descent.css";
import { defaultMeta, normalizeMeta, normalizeRun } from "./game-save";

import type { JobKey, Phase, Point, GearKind, EnemyIntent, StatusKind, Status, SupplyId, BattleFx, Gear, OwnedGear, DungeonEnemy, BattleEnemy, RunRoute, Run, Meta, DeathCause, DeathDetail, FinishDetail, QuestProgress, Result } from "./game-types";
import { JOBS, gear, INTENTS, statusName, statusFor, statusDamage, statusText, supplyCount, supplyName, supplyUnavailableReason, passivePower, questTarget, stats, enemyFor, nextIntentFor, intentFor, generateFloor, reveal, openChest, questProgressFor, relicOffers, descentLoanedEquipment, atIntroExit, firstDescentRewards } from "./game-rules";

const RUN_KEY = "chika-hyakkei-run-v3";
const GRAVE_JOURNAL_KEY = "chika-hyakkei-grave-journal-v1";
const RUN_BACKUP_KEY = "chika-hyakkei-run-backup-v1";
const RUN_QUARANTINE_KEY = "chika-hyakkei-run-quarantine-v1";
const META_KEY = "chika-hyakkei-meta-v2";
const LEGACY_META_KEY = "chika-hyakkei-meta-v1";
const META_BACKUP_KEY = "chika-hyakkei-meta-backup-v1";
const META_QUARANTINE_KEY = "chika-hyakkei-meta-quarantine-v1";
const commitGravePair=(storage:Storage,journal:string,runKey:string,metaKey:string,run:string|null,meta:string)=>writeGravePair(storage,journal,runKey,metaKey,RUN_BACKUP_KEY,META_BACKUP_KEY,run,meta);
const resumeGravePair=(storage:Storage,journal:string,runKey:string,metaKey:string,validRun:typeof normalizeRun,validMeta:typeof normalizeMeta)=>replayGravePair(storage,journal,runKey,metaKey,RUN_BACKUP_KEY,META_BACKUP_KEY,validRun,validMeta);
const W = 13, H = 11;
const SFX_MAX_GAIN = .04;
const SUPPLY_IDS: SupplyId[] = ["c2","c4","c5","c6","c7","c8","c9","c10"];
const SUPPLY_LIMIT = 5;

const jobText=(locale:Locale,job:JobKey,field:"name"|"desc"|"skill1"|"skill2")=>translate(locale,`job.${job}.${field}` as TranslationKey);
const SKILL_EFFECTS:Record<JobKey,readonly [readonly [string,string],readonly [string,string]]>={
  warrior:[["武器で大ダメージ","Heavy weapon damage"],["被害を大きく減らす","Reduce incoming damage"]],
  thief:[["防御を崩し、通常攻撃を軽減","Pierce guards; reduce normal hits"],["金貨を盗む","Steal gold"]],
  priest:[["HPを回復","Restore HP"],["被害を大きく減らす","Reduce incoming damage"]],
  mage:[["炎で攻撃","Fire damage"],["氷で攻撃","Ice damage"]],
  knight:[["打撃。敵をひるませることがある","Strike; may interrupt"],["被害を大きく減らす","Reduce incoming damage"]],
  sage:[["HPを大きく回復","Restore more HP"],["雷で攻撃","Lightning damage"]],
  samurai:[["武器で大ダメージ","Heavy weapon damage"],["被害を大きく減らす","Reduce incoming damage"]],
  alchemist:[["爆発で大ダメージ","Heavy blast damage"],["HP・MP回復、状態異常を解除","Restore HP and MP; cure ailments"]],
};
function skillReadout(locale:Locale,run:Run,which:0|1,mirror:boolean){
  const art=masteryArtFor(run,which);
  if(art){
    if(mirror&&(art.id==="frost-draught"||art.id==="seal-light"))return {text:pick(locale,"反射される","Reflected"),warn:true};
    return {text:art.detail[locale==="ja"?0:1],warn:false};
  }
  const hint=run.job==="mage"?mageSpellHint(run,which):run.job==="sage"&&which===1&&mirror?"reflect":null;
  if(hint==="reflect")return {text:pick(locale,"反射される","Reflected"),warn:true};
  if(hint==="absorb")return {text:pick(locale,"敵を回復させる","Heals enemy"),warn:true};
  if(hint==="interrupt")return {text:which===0?pick(locale,"命中で再生を止める","Stops healing on hit"):pick(locale,"命中で通常攻撃を止める","Stops normal hits"),warn:false};
  return {text:pick(locale,...SKILL_EFFECTS[run.job][which]),warn:false};
}
const jobUnlockText=(locale:Locale,job:JobKey)=>job==="knight"?pick(locale,"10階ボスで解放","Unlock by defeating the Floor 10 boss"):job==="sage"?pick(locale,"20階到達で解放","Unlock by reaching Floor 20"):job==="samurai"?pick(locale,"50階到達で解放","Unlock by reaching Floor 50"):job==="alchemist"?pick(locale,"80階到達で解放","Unlock by reaching Floor 80"):pick(locale,"解放済み","Unlocked");
const questText=(locale:Locale,quest:QuestKey)=>translate(locale,`quest.${quest}` as TranslationKey);
const rangeText=([min,max]:readonly [number,number])=>min===max?String(min):`${min}–${max}`;

const WEAPONS = ["錆びた短剣","銅の剣","樫の杖","鉄の斧","銀の細剣","戦槌","火紋の杖","黒鋼の剣","月影の刃","竜骨の斧","星喰いの杖","奈落の大剣"];
const ARMORS = ["旅布の服","革の鎧","鎖かたびら","鉄の胸当て","銀糸の衣","石守の鎧","火鼠の外套","黒鋼の鎧","月白の法衣","竜鱗の鎧","星守の衣","奈落の鎧"];
const ACCESSORIES = ["木彫りの環","力の指輪","守り石","命の首飾り","魔力の輪","疾風の鈴","王家の印","深淵の瞳"];

const nextRandom = (seed: number) => { const n = (seed * 1664525 + 1013904223) >>> 0; return [n / 4294967296, n] as const; };
const STATUS_INFO: Record<StatusKind,{effect:string;cure:string}>={
  poison:{effect:"敵の手番ごとに3ダメージ",cure:"回復薬で解除"},
  bleed:{effect:"敵の手番ごとに4ダメージ",cure:"回復薬で解除"},
  curse:{effect:"受けるダメージが25%増加",cure:"回復薬で解除"},
  blind:{effect:"攻撃が外れることがある",cure:"回復薬で解除"},
  paralysis:{effect:"行動できないことがある",cure:"回復薬で解除"},
};

const passiveEffect=(item:Gear)=>{if(!item.passive)return"";const value=item.passiveValue??0;return{vampire:`吸血：与えた傷の${value}%を回復`,critical:`会心率 +${value}%`,guardCounter:`防御反撃：攻撃力${value}%`,mpFlow:`攻撃命中時 MP${value}回復`,statusResist:`状態耐性 ${value}%`,lastStand:`瀕死時の傷 +${value}%`}[item.passive];};
const weaponLabel=(locale:Locale,item:Gear|null|undefined)=>WEAPON_STYLE_LABELS[weaponStyleFor(item)][locale];
const gearEffect=(item:Gear)=>[item.kind==="weapon"?weaponLabel("ja",item):"",item.atk?`攻撃 +${item.atk}`:"",item.def?`守備 +${item.def}`:"",item.hp?`最大HP +${item.hp}`:"",item.mp?`最大MP +${item.mp}`:"",passiveEffect(item)].filter(Boolean).join("・");
const gearDelta=(item:Gear,current:OwnedGear|null|undefined)=>{const parts=([["atk","攻"],["def","守"],["hp","HP"],["mp","MP"]] as const).flatMap(([key,label])=>{const delta=(item[key]??0)-(current?.[key]??0);return delta?[`${label}${delta>0?"+":""}${delta}`]:[];});if(item.passive!==current?.passive)parts.push(item.passive?`${PASSIVE_LABELS[item.passive]}へ変更`:"特殊効果なし");if(item.kind==="weapon"&&weaponStyleFor(item)!==weaponStyleFor(current))parts.push(`${weaponLabel("ja",item)}に変更`);return parts.join(" / ")||"能力は同等";};
const displayItem=(locale:Locale,item:Gear)=>{const master=itemById(item.id.split("-f")[0]);return master?localizedItem(locale,master):{name:item.name,effect:gearEffect(item)};};
const displayGearName=(locale:Locale,item:Gear)=>{if(locale==="ja")return item.name;const mark=item.kind==="weapon"?"⚔":item.kind==="armor"?"▣":"◉";return`${mark} ${displayItem(locale,item).name}`;};
const displayGearEffect=(locale:Locale,item:Gear)=>locale==="ja"?gearEffect(item):[item.kind==="weapon"?weaponLabel(locale,item):"",item.atk?`ATK +${item.atk}`:"",item.def?`DEF +${item.def}`:"",item.hp?`Max HP +${item.hp}`:"",item.mp?`Max MP +${item.mp}`:"",item.passive?`${passiveLabel(locale,item.passive)} ${item.passiveValue??0}${item.passive==="mpFlow"?" MP":"%"}`:""].filter(Boolean).join(" · ");
const displayGearDelta=(locale:Locale,item:Gear,current:OwnedGear|null|undefined)=>{if(locale==="ja")return gearDelta(item,current);const parts=([["atk","ATK"],["def","DEF"],["hp","HP"],["mp","MP"]] as const).flatMap(([key,label])=>{const delta=(item[key]??0)-(current?.[key]??0);return delta?[`${label} ${delta>0?"+":""}${delta}`]:[];});if(item.passive!==current?.passive)parts.push(item.passive?`Switch to ${passiveLabel(locale,item.passive)}`:"No passive");if(item.kind==="weapon"&&weaponStyleFor(item)!==weaponStyleFor(current))parts.push(`Switch to ${weaponLabel(locale,item)}`);return parts.join(" / ")||"Same stats";};
const displaySupplyName=(locale:Locale,id:SupplyId)=>{const item=itemById(id);return item?localizedItem(locale,item).name:id;};
const displaySupplyReason=(locale:Locale,run:Run,id:SupplyId)=>{const reason=supplyUnavailableReason(run,id);if(locale==="ja"||!reason)return reason;return({"持っていない":"None left","状態異常ではない":"No ailment to cure","階層主には効かない":"Cannot escape a boss","呪われていない":"Not cursed","HPは満タンで、出血もない":"Full HP and no bleeding","MPは満タン":"MP is full"} as Record<string,string>)[reason]??reason;};
const statusCopy=(locale:Locale,kind:StatusKind)=>locale==="ja"?{name:statusName[kind],...STATUS_INFO[kind]}:{
  poison:{name:"Poison",effect:"Take 3 extra damage on enemy turns",cure:"Cure with a Potion"},
  bleed:{name:"Bleeding",effect:"Take 4 extra damage on enemy turns",cure:"Cure with a Potion"},
  curse:{name:"Curse",effect:"Damage taken +25%",cure:"Cure with a Potion"},
  blind:{name:"Blind",effect:"Attacks may miss",cure:"Cure with a Potion"},
  paralysis:{name:"Paralysis",effect:"Actions may fail",cure:"Cure with a Potion"},
}[kind];
const intentCopy=(locale:Locale,intent:EnemyIntent)=>locale==="ja"?INTENTS[intent]:{
  attack:{...INTENTS.attack,label:"Attack",detail:"A normal attack. Guard to reduce damage."},
  heavy:{...INTENTS.heavy,label:"Heavy Attack",detail:"High damage. Guard recommended."},
  guard:{...INTENTS.guard,label:"Guard",detail:"The enemy will not attack and takes less damage."},
  charge:{...INTENTS.charge,label:"Charge",detail:"No attack this turn. Prepare for what follows."},
  status:{...INTENTS.status,label:"Ailment",detail:"Attempts an ailment. Guard to shorten it."},
}[intent];

function score(run:Run){return run.floor*1000+run.kills*100+run.totalGold*2+run.bosses*2500;}
const relicCatalog=ITEM_CATALOG.filter(item=>item.category==="relic");
const titleText=(locale:Locale,mastery:number)=>locale==="ja"?titleFor(mastery):mastery>=30?"Beyond the Vistas":mastery>=15?"Depth Regular":mastery>=5?"Mine Adept":"Rookie Explorer";
const nextMasteryTarget=(mastery:number)=>[5,15,30].find(target=>mastery<target)??null;
const nextMasteryTitle=(locale:Locale,target:number|null)=>target===5?pick(locale,"坑道の熟練者","Mine Adept"):target===15?pick(locale,"深層の常連","Depth Regular"):target===30?pick(locale,"百景を越えた者","Beyond the Vistas"):pick(locale,"全称号を解放済み","All titles unlocked");

const questGoal=(locale:Locale,quest:QuestKey)=>quest==="slay"?pick(locale,"8体討伐","Defeat 8 monsters"):quest==="descend"?pick(locale,"地下10階へ到達","Reach Floor 10"):quest==="chests"?pick(locale,"宝箱を3個開ける","Open 3 chests"):pick(locale,"開発用依頼","Developer request");
const relicDescription:Record<string,string>=Object.fromEntries(ITEM_CATALOG.filter(item=>item.category==="relic").map(item=>[item.id,item.effect]));

function ArchivePortrait({seen,body,variant,bossFloor=0}:{seen:boolean;body:number;variant:number;bossFloor?:number}) {
  return <span className={`archive-monster ${seen?"portrait-found":"portrait-unknown"} variant-${variant}`} aria-hidden="true">{seen?<MonsterSprite body={body} floor={bossFloor} boss={bossFloor>0}/>:<><i/><i/><i/></>}</span>;
}
function Bestiary({ meta, locale, onClose }: { meta: Meta; locale: Locale; onClose: () => void }) {
  const [view,setView]=useState<"monsters"|"bosses">("monsters");
  const discovered = MONSTER_CATALOG.filter(monster=>Object.prototype.hasOwnProperty.call(meta.bestiary,monster.id)).length;
  const bossFloors=Object.keys(BOSS_TACTICS).map(Number);
  const bossesSeen=bossFloors.filter(floor=>meta.bestiary[bossArchiveKey(floor)]!==undefined).length;
  return <div className="overlay bestiary-overlay"><section className="modal bestiary" role="dialog" aria-modal="true" aria-labelledby="bestiary-title" onKeyDown={event=>{if(event.key==="Escape")onClose();}}>
    <button className="bestiary-close" onClick={onClose}>{translate(locale,"common.close")}</button><span className="modal-kicker">MONSTER ARCHIVE</span><h2 id="bestiary-title">{translate(locale,"archive.monsters")}</h2>
    <div className="archive-switch"><button aria-pressed={view==="monsters"} onClick={()=>setView("monsters")}>{pick(locale,"魔物","Monsters")} {discovered}/100</button><button aria-pressed={view==="bosses"} onClick={()=>setView("bosses")}>{pick(locale,"階層主","Bosses")} {bossesSeen}/10</button></div>
    {view==="monsters"?<div className="bestiary-grid">{MONSTER_CATALOG.map((source,index)=>{const monster=localizedMonster(locale,source),seen=Object.prototype.hasOwnProperty.call(meta.bestiary,source.id),kills=meta.bestiary[source.id]??0;return <article key={source.id} className={seen?"found":"unknown"}><ArchivePortrait seen={seen} body={Math.floor(index/4)} variant={index%4}/>{seen?<><b>{monster.name}</b><small>{monster.floor}{kills>=1?pick(locale,`・弱点：${monster.weakness}／耐性：${monster.resistance}`,` · Weak: ${monster.weakness} / Resists: ${monster.resistance}`):pick(locale,"・未撃破"," · Not defeated")}</small><em>{kills>=3?`${monster.action}: ${monster.telegraph}`:kills>=1?pick(locale,`討伐 ${kills}／あと${3-kills}体で固有行動を記録`,`Kills ${kills} / ${3-kills} more to reveal its tactic`):pick(locale,"倒すと弱点が判明","Defeat it to reveal affinities")}</em>{kills>=5&&<small className="archive-hint">{pick(locale,"攻略：","Tactic: ")}{monster.hint}</small>}</>:<><b>?????</b><small>{pick(locale,"未遭遇","Not encountered")}</small></>}</article>})}</div>:<div className="bestiary-grid">{bossFloors.map(floor=>{
      const kills=meta.bestiary[bossArchiveKey(floor)],seen=kills!==undefined,tactic=localizedBossTactic(locale,floor,BOSS_TACTICS[floor]);
      return <article key={floor} className={seen?"found":"unknown"}><ArchivePortrait seen={seen} body={0} variant={3} bossFloor={floor}/>
        <b>{seen?localizedBattleName(locale,MONSTER_CATALOG[0],floor,true):"?????"}</b>
        <small>{pick(locale,`地下${floor}階`,`Floor ${floor}`)} · {seen?pick(locale,`撃破 ${kills}回`,`Defeated ${kills} time(s)`):pick(locale,"未遭遇","Not encountered")}</small>
        {seen&&<em>{tactic.telegraph}</em>}{kills>0&&<small className="archive-hint">{tactic.hint}</small>}
      </article>;
    })}</div>}
  </section></div>;
}

function ItemList({ meta, locale, onClose }: { meta: Meta; locale: Locale; onClose: () => void }) {
  const found=ITEM_CATALOG.filter(item=>meta.itemDiscovery[item.id]).length;
  const categoryNames={weapon:pick(locale,"武器","Weapons"),armor:pick(locale,"防具","Armor"),accessory:pick(locale,"装飾品","Accessories"),consumable:pick(locale,"消耗品","Consumables"),relic:pick(locale,"遺物","Relics")};
  return <div className="overlay"><section className="modal item-list"><button className="bestiary-close" onClick={onClose}>{translate(locale,"common.close")}</button><span className="modal-kicker">ITEM ARCHIVE</span><h2>{translate(locale,"archive.items")} <small>{found}/100 {pick(locale,"入手","found")}</small></h2><p className="archive-rule">{pick(locale,"存在と分類は最初から確認できます。効果は一度入手すると記録されます。","All items and categories are visible. Effects are recorded after you find an item once.")}</p>{(["weapon","armor","accessory","consumable","relic"] as const).map(category=><section key={category}><h3>{categoryNames[category]}</h3><div className="item-list-grid">{ITEM_CATALOG.filter(item=>item.category===category).map(item=>{const discovered=Boolean(meta.itemDiscovery[item.id]),copy=localizedItem(locale,item);return <article className={discovered?"found":"unknown"} key={item.id}><b>{copy.name}</b><small>{discovered?<>{item.tier>1?`${pick(locale,"段階","Tier")} ${item.tier} / `:""}{copy.effect}</>:pick(locale,"未入手・効果は未記録","Not found · Effect unknown")}</small>{discovered&&<em>{pick(locale,"効果を記録済み","Effect recorded")}</em>}</article>})}</div></section>)}</section></div>;
}

function MonsterSprite({ body, floor, boss }: { body: number; floor: number; boss: boolean }) {
  const sprite=MONSTER_SPRITES[portraitIndex(body,floor,boss)]??MONSTER_SPRITES[0];
  return <span className="monster-pixel" style={{boxShadow:sprite.pixels,"--pixel-2":sprite.color} as CSSProperties}/>;
}

function PotionReadout({preview,locale}:{preview:ReturnType<typeof forecastPotionUse>;locale:Locale}) {
  if(!preview||preview.kind!=="use")return null;
  const danger=preview.danger==="fatal"
    ?pick(locale,"予告の攻撃を受けると回復しても倒れる","The warned hit can defeat you even after healing")
    :preview.danger==="risky"?pick(locale,"回復しても倒れるおそれ","You may still fall after healing"):null;
  return <p id="battle-potion-forecast" className={`potion-advice potion-${preview.danger}`}>
    <span>{pick(locale,"使うと","Potion")} <b>HP +{preview.heal}</b>{preview.cures?pick(locale,"・状態解除"," · cures ailments"):""}</span>
    <span>{preview.enemyCanStrike?pick(locale,"被弾後","HP after hit"):preview.openWindow?pick(locale,"敵は攻撃しない","Enemy won't attack"):pick(locale,"手番後","HP after turn")}{!preview.openWindow&&<> <b>{rangeText(preview.after)}</b>{locale==="ja"?" HP":""}</>}</span>
    {danger&&<strong>{danger}</strong>}
  </p>;
}

function SupplyReadout({preview,locale}:{preview:ReturnType<typeof forecastSupplyUse>;locale:Locale}) {
  if(!preview)return null;
  if(preview.kind==="escape")return <small>{pick(locale,"反撃を受けずに逃走","Escape without a reply")}</small>;
  const condition=preview.kind==="support"&&preview.removed.length
    ?pick(locale,`${preview.removed.map(kind=>statusName[kind]).join("・")}を解除`,`Cures ${preview.removed.map(kind=>statusCopy("en",kind).name).join(", ")}`)
    :null;
  const detail=preview.kind==="support"?[
    preview.heal?`HP +${preview.heal}`:"",
    preview.mpGain?`MP +${preview.mpGain}`:"",
    condition,
  ].filter(Boolean).join(" · "):preview.kind==="absorb"?pick(locale,`敵を ${preview.value} HP 回復`,`Heals enemy ${preview.value} HP`)
    :preview.kind==="reflect"?pick(locale,`反射で自分に ${preview.value} ダメージ`,`Reflects ${preview.value} damage to you`)
    :pick(locale,`敵に ${preview.value} ダメージ`,`Deals ${preview.value} damage`);
  const defeats=preview.kind==="hit"&&preview.defeats;
  const danger=preview.danger!=="safe"&&!defeats;
  return <><small className={danger?"supply-danger":undefined}>{detail}</small>
    <small className={danger?"supply-danger":undefined}>{defeats?pick(locale,"この一手で倒せる","Defeats this enemy")
      :`${pick(locale,"敵の手番後","HP if enemy acts")}: ${rangeText(preview.after)}`}
      {danger&&` · ${pick(locale,"倒れるおそれ","Lethal risk")}`}
      {preview.kind==="hit"&&preview.stopChance>0&&!defeats&&` · ${pick(locale,"行動を止めることもある","May stop its action")}`}
    </small></>;
}

function BattlePouch({run,locale,open,onToggle,onUse}:{run:Run;locale:Locale;open:boolean;onToggle:()=>void;onUse:(id:SupplyId)=>void}) {
  const carried=SUPPLY_IDS.filter(id=>(run.supplies[id]??0)>0);
  const usable=carried.filter(id=>!supplyUnavailableReason(run,id)).length;
  return <div className="battle-pouch">
    <button type="button" className={`supply-action ${!run.potions&&usable?"supply-ready":""}`} aria-expanded={open} aria-controls="battle-pouch-items" onClick={onToggle}>
      <span>{pick(locale,"道具袋","Item pouch")} {supplyCount(run.supplies)}{run.testMode?" (TEST)":`/${SUPPLY_LIMIT}`}</span>
      <small>{pick(locale,`使える種類 ${usable}`,`${usable} usable`)}</small>
    </button>
    {open&&<section id="battle-pouch-items" className="battle-item-menu" aria-label={pick(locale,"持っている道具","Carried items")}>
      {!carried.length&&<p>{pick(locale,"道具袋は空です。道具は宝箱で見つかります。","The pouch is empty. Find items in treasure chests.")}</p>}
      {carried.map(id=>{
        const reason=displaySupplyReason(locale,run,id),preview=forecastSupplyUse(run,id);
        return <button key={id} className={reason?"unavailable":""} disabled={Boolean(reason)} onClick={()=>onUse(id)}>
          <b>{displaySupplyName(locale,id)} ×{run.supplies[id]??0}</b>
          {reason?<small>{reason}</small>:<SupplyReadout preview={preview} locale={locale}/>}
        </button>;
      })}
    </section>}
  </div>;
}

function GemGauge({ kind, value, max }: { kind: "hp" | "mp"; value: number; max: number }) {
  const ratio=Math.max(0,Math.min(1,value/Math.max(1,max)));
  return <div className={`gem-gauge gem-${kind}`} role="meter" aria-label={`${kind.toUpperCase()} ${value}/${max}`} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}><span className="gem-caption"><i aria-hidden="true"/><b>{kind.toUpperCase()}</b><em>{value}/{max}</em></span><span className="gem-track" aria-hidden="true">{Array.from({length:10},(_,index)=>{const fill=Math.max(0,Math.min(1,ratio*10-index));return <i className={fill>0?"lit":""} key={index}><em style={{width:`${fill*100}%`}}/></i>;})}</span></div>;
}

function StatusBadges({ statuses, locale }: { statuses: Status[]; locale: Locale }) {
  if(!statuses.length)return null;
  return <div className="status-badges" aria-label={pick(locale,"状態異常","Status ailments")}>{statuses.map(status=>{const info=statusCopy(locale,status.kind);return <span role="group" className={`status-badge status-${status.kind}`} key={status.kind} aria-label={statusAccessibleLabel(locale,info.name,status.turns,info.effect,info.cure)}><b>{info.name}</b><em>{status.turns}T</em><small>{info.effect} · {info.cure}</small></span>;})}</div>;
}

const resultLabel=(locale:Locale,reason:Result["reason"])=>reason==="dead"?pick(locale,"YOU DIED","YOU DIED"):reason==="clear"?pick(locale,"DUNGEON CONQUERED","DUNGEON CONQUERED"):reason==="return"?pick(locale,"RETURNED","RETURNED"):pick(locale,"ABANDONED","ABANDONED");
const deathCauseLabel=(locale:Locale,cause:DeathCause)=>cause==="heavy"?pick(locale,"強攻撃を受けた","Heavy attack"):cause==="status"?pick(locale,"状態異常・継続ダメージ","Ailment / damage over time"):cause==="reflect"?pick(locale,"魔法反射","Magic reflection"):pick(locale,"敵の攻撃","Enemy attack");
const deathAdvice=(locale:Locale,cause:DeathCause)=>cause==="heavy"?pick(locale,"赤い強攻撃の予告が出たら、防御で大きく軽減できます。","Guard when the red Heavy Attack warning appears to greatly reduce the damage."):cause==="status"?pick(locale,"状態異常の予告は防御で持続を短くし、回復薬・道具で早めに解除できます。","Guard ailment warnings to shorten them, then cure them early with a Potion or item."):cause==="reflect"?pick(locale,"鏡面の敵には物理攻撃か爆裂石を使い、属性魔法を重ねないようにします。","Use physical attacks or a Blast Stone against mirrored enemies; avoid repeated elemental magic."):pick(locale,"敵の次行動を一手先に確認し、HPが危険になる前に防御か回復を選びます。","Read the enemy's next action first, then guard or heal before your HP becomes critical.");

function RunResultCard({ result, meta, locale, onRetry, onOpenRanking, onConfigure, descent, compact = false }: { result: Result; meta: Meta; locale: Locale; onRetry: () => void; onOpenRanking?: () => void; onConfigure?:()=>void; descent?:{floor:number;start:()=>void}; compact?: boolean }) {
  const death=result.death;
  const enemy=death?localizedBattleName(locale,monsterRecordFor(death.enemyCatalogId),death.enemyFloor,death.boss,death.graveEater):"";
  const grave=meta.grave;
  return <section className={`run-result ${result.reason} ${compact?"compact":""}`} aria-live="polite">
    <span>{resultLabel(locale,result.reason)}</span>
    <h2>{pick(locale,"地下","Floor")} {result.floor}</h2>
    <p>{pick(locale,`得点 ${result.score.toLocaleString()} ／ 討伐 ${result.kills} ／ 階層主 ${result.bosses}`,`Score ${result.score.toLocaleString()} / Kills ${result.kills} / Bosses ${result.bosses}`)}</p>
    {result.route==="descent"&&<small className="ranking-note">{pick(locale,"奈落降下ルートの記録は総合ランキングに登録されません。","Abyss Descent route runs are excluded from the global ranking.")}</small>}
    {death&&<div className="death-review"><b>{pick(locale,"死因","Cause")}: {deathCauseLabel(locale,death.cause)}</b><small>{enemy} · {intentCopy(locale,death.intent).label}</small><p>{deathAdvice(locale,death.cause)}</p></div>}
    <div className={`result-quest ${result.questComplete?"complete":""}`}><b>{pick(locale,"地下依頼","Request")}</b><span>{questText(locale,result.quest)} · {result.questProgress}/{result.questTarget}{result.questComplete?pick(locale,"　達成","  Complete"):""}{result.questBonus?pick(locale,"・熟練度 +1"," · +1 mastery"):""}</span></div>
    {result.reason==="clear"&&<p className="clear-wardrobe">{result.testMode?pick(locale,"テストのため、称号・色・踏破記録は保存されません。","Test run: the title, color, and clear record are not saved."):pick(locale,`称号「${FINAL_TITLE.ja}」と色「奈落王の金」を獲得。`,`Unlocked: ${FINAL_TITLE.en} title and Abyss Gold color.`)}</p>}
    <div className="result-meta"><span>{pick(locale,"熟練度","Mastery")} {result.mastery}（+{result.masteryGain}）</span><span>{result.nextMastery?`${pick(locale,"次の称号","Next title")}: ${nextMasteryTitle(locale,result.nextMastery)} / ${result.nextMastery-result.mastery}`:nextMasteryTitle(locale,null)}</span></div>
    {result.unlocked.length>0&&<p className="unlocked-note">{pick(locale,"職業を解放：","Class unlocked: ")}{result.unlocked.map(job=>jobText(locale,job,"name")).join(" / ")}</p>}
    {result.mastery<ART_MASTERY
      ?<small>{pick(locale,`熟練技まであと${ART_MASTERY-result.mastery}`,`${ART_MASTERY-result.mastery} mastery to unlock a technique`)}</small>
      :result.mastery-result.masteryGain<ART_MASTERY&&<p className="unlocked-note">{pick(locale,`熟練技「${MASTERY_ARTS[result.job].ja}」を解放。次の出発前に選べます。`,`Unlocked ${MASTERY_ARTS[result.job].en}. Equip it before your next run.`)}</p>}
    {result.reason==="dead"&&result.graveItems>0&&grave&&<div className="result-grave"><b>{pick(locale,`墓：地下${grave.floor}階・${result.graveItems}件`,`Grave: Floor ${grave.floor} · ${result.graveItems} items`)}</b><small>{pick(locale,"回収候補：","Recovery candidates: ")}{[...grave.items.map(item=>displayGearName(locale,item)),...(grave.supplies??[]).map(item=>item.id==="c1"?pick(locale,"回復薬","Potion"):item.id==="c3"?pick(locale,"爆裂石","Blast Stone"):displaySupplyName(locale,item.id))].slice(0,3).join(" / ")}{result.graveItems>3?` +${result.graveItems-3}`:""}</small></div>}
    {!compact&&<div className="run-result-actions">
      <button className="primary" onClick={onRetry}>{pick(locale,"地下1階から再挑戦","Retry from Floor 1")}</button>
      {descent&&<button className="retry-descent" onClick={descent.start}>{pick(locale,`奈落降下で地下${descent.floor}階へ`,`Abyss Descent to Floor ${descent.floor}`)}</button>}
      {onConfigure&&<button onClick={onConfigure}>{pick(locale,"職業・依頼を選び直す","Change class or request")}</button>}
      {onOpenRanking&&<button onClick={onOpenRanking}>{pick(locale,"ランキングを見る","View Ranking")}</button>}
      {descent&&<small>{pick(locale,"奈落降下は別ルートです。前の冒険を再開するものではありません。","Abyss Descent is a separate run, not a resume.")}</small>}
    </div>}
    {compact&&<button className="primary" onClick={onRetry}>{pick(locale,"もう一度潜る","Descend Again")}</button>}
  </section>;
}

class GameErrorBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return{failed:true};}
  componentDidCatch(error:unknown){try{sessionStorage.setItem("chika-hyakkei-last-render-error",error instanceof Error?error.message:String(error));}catch{}}
  restoreBackup=()=>{const backup=localStorage.getItem(RUN_BACKUP_KEY);if(backup)localStorage.setItem(RUN_KEY,backup);window.location.reload();};
  restoreMeta=()=>{const backup=localStorage.getItem(META_BACKUP_KEY);if(!backup)return;try{if(!normalizeMeta(JSON.parse(backup)))return;const current=localStorage.getItem(META_KEY);if(current)localStorage.setItem(META_QUARANTINE_KEY,current);localStorage.setItem(META_KEY,backup);window.location.reload();}catch{window.alert("記録を復元できませんでした。保存領域を確認してください。");}};
  returnToTitle=()=>{const current=localStorage.getItem(RUN_KEY);if(current)localStorage.setItem(RUN_QUARANTINE_KEY,current);localStorage.removeItem(RUN_KEY);window.location.reload();};
  render(){if(!this.state.failed)return this.props.children;const hasBackup=typeof window!=="undefined"&&Boolean(localStorage.getItem(RUN_BACKUP_KEY));return <main className="recovery-screen"><section><span>RECOVERY MODE</span><h1>表示を復旧できます</h1><p>画面の処理中にエラーが起きました。冒険データは消去せず、復旧用に残しています。</p>{hasBackup&&<button className="primary" onClick={this.restoreBackup}>ひとつ前のセーブで再開</button>}<button onClick={this.restoreMeta}>図鑑・最高記録をバックアップから復元</button><button onClick={()=>window.location.reload()}>そのまま再読み込み</button><button onClick={this.returnToTitle}>現在の冒険を退避してタイトルへ</button><small>退避したデータは自動削除しません。</small></section></main>;}
}

function Game(){
  const [meta,setMeta]=useState<Meta>(defaultMeta); const [run,setRun]=useState<Run|null>(null); const [result,setResult]=useState<Result|null>(null); const [telemetry,setTelemetry]=useState<TestTelemetry>(emptyTelemetry); const [showTestRecord,setShowTestRecord]=useState(false); const [copiedTestRecord,setCopiedTestRecord]=useState(false); const [showRanking,setShowRanking]=useState(false); const [showUpdateHistory,setShowUpdateHistory]=useState(false); const [rankingEntries,setRankingEntries]=useState<RankingEntry[]>([]); const [totalLeaders,setTotalLeaders]=useState<RankingEntry[]>([]); const [rankingStatus,setRankingStatus]=useState(""); const [rankingHighlightId,setRankingHighlightId]=useState<string|null>(null);
  const [paused,setPaused]=useState(false);
  const [publicSite,setPublicSite]=useState<boolean|null>(null);
  const [confirmAbandon,setConfirmAbandon]=useState(false);
  const rankingConsent=useRef(false);
  const [sound,setSound]=useState(defaultSound);
  const [showAudio,setShowAudio]=useState(false);
  const [audioUnlocked,setAudioUnlocked]=useState(false);
  const [audioVisible,setAudioVisible]=useState(true);
  const audioWasRunning=useRef(false);
  const effectBus=useRef<GainNode|null>(null);
  const dungeonCursor=useRef({step:0});
  const sceneCursor=useRef<{theme:GameTheme|null;band:number;step:number}>({theme:null,band:1,step:0});
  const [rankingSubmitted,setRankingSubmitted]=useState(false);
  const [recoveryNotice,setRecoveryNotice]=useState("");
  const [graveSaveBlocked,setGraveSaveBlocked]=useState(false);
  const [name,setName]=useState(""); const [job,setJob]=useState<JobKey>("warrior"); const [quest,setQuest]=useState<QuestKey>(QUEST_KEYS[0]); const [locale,setLocale]=useState<Locale>("ja"); const [ready,setReady]=useState(false); const [pendingPurchase,setPendingPurchase]=useState<Gear|"potion"|null>(null); const [battleFx,setBattleFx]=useState<BattleFx>(""); const [enemySlash,setEnemySlash]=useState(false); const [turnStep,setTurnStep]=useState<"idle"|"player"|"enemy">("idle"); const [shownPlayerHp,setShownPlayerHp]=useState<number|null>(null); const [shownEnemyHp,setShownEnemyHp]=useState<number|null>(null); const [showBestiary,setShowBestiary]=useState(false); const [showItemList,setShowItemList]=useState(false); const [showBattleItems,setShowBattleItems]=useState(false); const [confirmReturn,setConfirmReturn]=useState(false); const [testGate,setTestGate]=useState(false); const [testPassword,setTestPassword]=useState(""); const [testFloor,setTestFloor]=useState(1); const [descent,setDescent]=useState<DescentState|null>(null); const audio=useRef<AudioContext|null>(null); const tapMoveId=useRef(0);
  const [startingKit,setStartingKit]=useState<StartingKit>("classic");
  const [chosenArts,setChosenArts]=useState<Partial<Record<JobKey,MasteryArtId>>>({});
  const [testArt,setTestArt]=useState(false);
  const [tapDestination,setTapDestination]=useState<(Point&{id:number;runId:string;floor:number})|null>(null);
  const [descentChoice,setDescentChoice]=useState(0);
  const settingsRef=useRef<HTMLDetailsElement>(null);
  const [heroFacing,setHeroFacing]=useState<"front"|"back"|"left"|"right">("front"); const [heroStride,setHeroStride]=useState(false);
  const [guideProgress,setGuideProgress]=useState<GuideProgress>(emptyGuideProgress); const [coarsePointer,setCoarsePointer]=useState(false);
  useEffect(()=>{if(!("serviceWorker" in navigator))return;void navigator.serviceWorker.register("/sw.js",{scope:"/"}).catch(()=>{});},[]);
  useEffect(()=>setPublicSite(window.__CHIKA_PUBLIC_SITE__??null),[]);
  useEffect(()=>{const direction=(value:string)=>({ArrowUp:"back",w:"back",ArrowDown:"front",s:"front",ArrowLeft:"left",a:"left",ArrowRight:"right",d:"right",上へ:"back",下へ:"front",左へ:"left",右へ:"right",Up:"back",Down:"front",Left:"left",Right:"right"} as Record<string,"front"|"back"|"left"|"right">)[value];const step=(value:string)=>{const facing=direction(value);if(facing){setHeroFacing(facing);setHeroStride(current=>!current);}};const onKey=(event:KeyboardEvent)=>step(event.key);const onClick=(event:MouseEvent)=>{const label=(event.target as HTMLElement).closest("button")?.getAttribute("aria-label");if(label)step(label);};window.addEventListener("keydown",onKey);window.addEventListener("click",onClick,true);return()=>{window.removeEventListener("keydown",onKey);window.removeEventListener("click",onClick,true);};},[]);
useEffect(()=>{try{const notices:string[]=[];const resumed=resumeGravePair(localStorage,GRAVE_JOURNAL_KEY,RUN_KEY,META_KEY,normalizeRun,normalizeMeta);if(resumed==="invalid"||resumed==="failed"){setGraveSaveBlocked(true);setRecoveryNotice("遺品の保存を復旧できません。データを保持して停止しました。");return;}const englishPath=/\/en\/?$/.test(window.location.pathname);setLocale(englishPath?"en":detectLocale(localStorage.getItem(LOCALE_STORAGE_KEY),navigator.languages));const metaSource=localStorage.getItem(META_KEY)?META_KEY:LEGACY_META_KEY,recoveredMeta=loadRecoverable(localStorage,metaSource,META_BACKUP_KEY,META_QUARANTINE_KEY,normalizeMeta);if(recoveredMeta.value)setMeta(recoveredMeta.value);if(recoveredMeta.error)notices.push(`図鑑・最高記録：${recoveredMeta.error}`);const t=localStorage.getItem(TELEMETRY_KEY);if(t)try{setTelemetry(touchTelemetry(normalizeTelemetry(JSON.parse(t) as Partial<TestTelemetry>)));}catch{setTelemetry(touchTelemetry(emptyTelemetry()));notices.push("匿名テスト記録を読み込めなかったため、新しい記録を開始します。");}else setTelemetry(touchTelemetry(emptyTelemetry()));const guide=localStorage.getItem(ONBOARDING_KEY);if(guide)try{setGuideProgress(normalizeGuideProgress(JSON.parse(guide)));}catch{setGuideProgress(emptyGuideProgress());}setCoarsePointer(window.matchMedia("(pointer: coarse)").matches);const recovered=loadRecoverable(localStorage,RUN_KEY,RUN_BACKUP_KEY,RUN_QUARANTINE_KEY,normalizeRun);if(recovered.value){setRun(recovered.value);setPaused(true);}if(recovered.error)notices.push(recovered.error);setRecoveryNotice(notices.join(" "));setReady(true);}catch{setRecoveryNotice("端末の保存領域を利用できません。この状態では進行を保存できません。ブラウザの設定を確認してください。");setReady(true);}},[]);
  useEffect(()=>{if(!ready)return;try{localStorage.setItem(LOCALE_STORAGE_KEY,locale);}catch{setRecoveryNotice("言語設定を保存できません。");}document.documentElement.lang=locale;},[locale,ready]);
  useEffect(()=>{if(ready){const error=saveRecoverable(localStorage,META_KEY,META_BACKUP_KEY,meta,normalizeMeta);if(error)setRecoveryNotice(error);}},[meta,ready]); useEffect(()=>{if(ready)try{localStorage.setItem(TELEMETRY_KEY,JSON.stringify(telemetry));}catch{setRecoveryNotice("プレイ記録を保存できません。保存領域を確認してください。");}},[telemetry,ready]); useEffect(()=>{if(ready)try{localStorage.setItem(ONBOARDING_KEY,JSON.stringify(guideProgress));}catch{setRecoveryNotice("案内の進行を保存できません。保存領域を確認してください。");}},[guideProgress,ready]); useEffect(()=>{if(!ready)return;if(run){const error=saveRecoverable(localStorage,RUN_KEY,RUN_BACKUP_KEY,run,normalizeRun);if(error)setRecoveryNotice(error);}else clearRecoverable(localStorage,RUN_KEY,RUN_BACKUP_KEY);},[run,ready]);
  useEffect(()=>{if(!ready||!rankingAvailable())return;void flushPendingRankings().then(({sent,remaining,rejected})=>{if(rejected)setRankingStatus(pick(locale,`${rejected}件の形式不正記録を端末へ退避しました。他の記録は送信を継続しています。`,`${rejected} rejected record(s) were kept on this device. Other records can still be sent.`));else if(sent)setRankingStatus(`${sent}件の保留記録を送信しました。`);else if(remaining)setRankingStatus(`${remaining}件の記録を端末に保留しています。`);}).catch(()=>setRankingStatus("通信できないため、終了記録を端末に保留しています。"));},[ready]);
  useEffect(()=>{if(!showRanking)return;if(!rankingAvailable()){setRankingEntries([]);setRankingStatus("ランキングサーバーを準備中です。");return;}setRankingStatus(current=>current.includes("保存")||current.includes("点滅")?current:"読み込み中…");void loadRanking(rankingHighlightId).then(entries=>{setRankingEntries(entries);setRankingStatus(current=>current.includes("保存")||current.includes("点滅")?current:entries.length?"":"まだ記録がありません。最初の一人になろう。");}).catch(error=>setRankingStatus(error instanceof Error?error.message:"ランキングを読み込めませんでした。"));},[showRanking,rankingHighlightId]);
  useEffect(()=>{if(!rankingAvailable())return;let active=true;void loadRanking().then(entries=>{if(active)setTotalLeaders(entries.slice(0,3));}).catch(()=>{if(active)setTotalLeaders([]);});return()=>{active=false;};},[]);
  const ensureAudio=useCallback(()=>{
    try {
      const Context=window.AudioContext||(window as typeof window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
      if(!Context)return null;
      if(audio.current&&audio.current.state!=="closed")return audio.current;
      const context=new Context();
      effectBus.current?.disconnect();
      effectBus.current=null;
      audio.current=context;
      context.onstatechange=()=>{
        if(audio.current!==context)return;
        if(context.state==="running")audioWasRunning.current=true;
        setAudioUnlocked(context.state==="running");
      };
      return context;
    } catch { return null; }
  },[]);
  const unlockAudio=useCallback(()=>{
    const context=ensureAudio();
    if(!context)return Promise.resolve(false);
    return context.resume().then(()=>{
      const running=audio.current===context&&context.state==="running";
      if(running)audioWasRunning.current=true;
      if(audio.current===context)setAudioUnlocked(running);
      return running;
    }).catch(()=>false);
  },[ensureAudio]);
  useEffect(()=>{
    try { setSound(normalizeSound(JSON.parse(localStorage.getItem(SOUND_KEY)??"null"))); } catch {}
    const hide=()=>{
      setAudioVisible(false);
      effectBus.current?.disconnect();
      effectBus.current=null;
    };
    const show=()=>{
      if(document.hidden)return;
      setAudioVisible(true);
      const context=audio.current;
      if(audioWasRunning.current&&context&&context.state!=="running"&&context.state!=="closed")void unlockAudio();
    };
    const visibility=()=>{if(document.hidden)hide();else show();};
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("pagehide",hide);
    window.addEventListener("pageshow",show);
    window.addEventListener("focus",show);
    visibility();
    return ()=>{
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("pagehide",hide);
      window.removeEventListener("pageshow",show);
      window.removeEventListener("focus",show);
      effectBus.current?.disconnect();
      effectBus.current=null;
      const context=audio.current;
      audio.current=null;
      audioWasRunning.current=false;
      if(context&&context.state!=="closed"){context.onstatechange=null;void context.close().catch(()=>{});}
    };
  },[unlockAudio]);
  const changeSound=(channel:keyof SoundSettings,value:number)=>{
    const next={...sound,[channel]:value};
    if(effectBus.current)effectBus.current.gain.value=next.effects;
    setSound(next);
    if(value>0)void unlockAudio();
    try { localStorage.setItem(SOUND_KEY,JSON.stringify(next)); } catch {}
  };
  const beep=useCallback((f=440,d=.06,volume=.02,type:OscillatorType="square",delay=0)=>{
    if(!sound.effects||!audioVisible||document.hidden)return;
    const context=audio.current;
    if(!context||context.state!=="running")return;
    try {
      if(!effectBus.current){
        effectBus.current=context.createGain();
        effectBus.current.connect(context.destination);
      }
      effectBus.current.gain.value=sound.effects;
      const t=context.currentTime+delay,osc=context.createOscillator(),gain=context.createGain();
      osc.type=type;
      osc.frequency.value=f;
      gain.gain.setValueAtTime(Math.min(volume,SFX_MAX_GAIN),t);
      gain.gain.exponentialRampToValueAtTime(.0001,t+d);
      osc.connect(gain);
      gain.connect(effectBus.current);
      osc.onended=()=>{osc.disconnect();gain.disconnect();};
      osc.start(t);
      osc.stop(t+d);
    } catch {}
  },[sound.effects,audioVisible]);
  const triggerFx=useCallback((fx:BattleFx)=>{setBattleFx(fx);window.setTimeout(()=>setBattleFx(""),fx==="vanish"?420:260);},[]);
  const [turnAction,setTurnAction]=useState("attack");
  const turnTimers=useRef<number[]>([]),battleInputLocked=useRef(false),endedRunIds=useRef(new Set<string>());
  const clearTurn=useCallback(()=>{turnTimers.current.forEach(window.clearTimeout);turnTimers.current=[];battleInputLocked.current=false;setTurnStep("idle");},[]);
  const showTurn=useCallback((action="attack",hasEnemyTurn=false)=>{
    turnTimers.current.forEach(window.clearTimeout);
    turnTimers.current=[];
    battleInputLocked.current=true;
    setTurnAction(action);
    setTurnStep("player");
    if(!hasEnemyTurn)turnTimers.current.push(window.setTimeout(()=>{
      setTurnStep("idle");
      battleInputLocked.current=false;
    },PLAYER_IMPACT_DELAY_MS+65));
  },[]);
  useEffect(()=>{if(run?.phase!=="battle")clearTurn();},[run?.phase,clearTurn]);
  useEffect(()=>()=>{turnTimers.current.forEach(window.clearTimeout);},[]);

  useEffect(()=>{if(!/の(?:攻撃|強攻撃)、/.test(run?.message??""))return;setEnemySlash(true);const timer=window.setTimeout(()=>setEnemySlash(false),300);return()=>window.clearTimeout(timer);},[run?.message]);
  const battleIdentity=run?.phase==="battle"&&run.battle?`${run.floor}:${run.battle.id}`:"";
  useEffect(()=>{if(!battleIdentity||!run?.battle){setShownPlayerHp(null);setShownEnemyHp(null);return;}setShownPlayerHp(run.hp);setShownEnemyHp(run.battle.hp);},[battleIdentity]);
  useEffect(()=>{if(!battleIdentity||run?.hp===undefined)return;const timer=window.setTimeout(()=>setShownPlayerHp(run.hp),ENEMY_IMPACT_DELAY_MS);return()=>window.clearTimeout(timer);},[battleIdentity,run?.hp]);
  useEffect(()=>{if(!battleIdentity||run?.battle?.hp===undefined)return;const timer=window.setTimeout(()=>setShownEnemyHp(run.battle!.hp),PLAYER_IMPACT_DELAY_MS);return()=>window.clearTimeout(timer);},[battleIdentity,run?.battle?.hp]);
  const chime=useCallback(()=>{
    beep(659,.08,.035);
    beep(880,.09,.03,"square",.08);
    beep(1175,.15,.025,"square",.16);
  },[beep]);
  const victorySfx=useCallback(()=>{
    beep(196,.11,.035,"triangle");
    beep(294,.12,.03,"square",.085);
    beep(392,.18,.022,"triangle",.175);
  },[beep]);
  const depthTheme=localizedDepth(locale,depthThemeForFloor(run?.floor??1));
  const gameTheme=soundtrackFor({phase:run?.phase,paused,boss:run?.battle?.boss,descending:Boolean(descent),result:result?.reason});
  const soundBand=gameTheme?depthThemeForFloor(run?.floor??descent?.targetFloor??result?.floor??1).band:1;
  useEffect(()=>{
    if(sceneCursor.current.theme!==gameTheme||sceneCursor.current.band!==soundBand)sceneCursor.current={theme:gameTheme,band:soundBand,step:0};
    if(!audioUnlocked||!audioVisible||!sound.music||!audio.current)return;
    const context=audio.current;
    return gameTheme?startGameTheme(context,gameTheme,soundBand,sound.music,gameTheme==="dungeon"?dungeonCursor.current:sceneCursor.current)
      :startOpeningTheme(context,sound.music);
  },[gameTheme,soundBand,audioUnlocked,audioVisible,sound.music]);
  const s=run?stats(run):null;
  const forecast=run?.phase==="battle"?forecastEnemyTurn(run):null;
  const potionPreview=run&&turnStep==="idle"?forecastPotionUse(run):null;
  const availableDescentFloor=descentTargetFloor(meta.deepestSafeFloor);
  const descentLanding=descentLandingFloor(availableDescentFloor,descentChoice);
  const canBeginDescent=availableDescentFloor>1&&meta.unlocked.includes(job);
  const runQuest=run?questProgressFor(run):null;
  const battleRecord=run?.battle?localizedMonster(locale,monsterRecordFor(run.battle.catalogId)):null,rawBattleBossTactic=run?.battle?.boss?BOSS_TACTICS[run.floor]:undefined,battleBossTactic=rawBattleBossTactic?localizedBossTactic(locale,run!.floor,rawBattleBossTactic):undefined,battleTelegraph=battleBossTactic?.telegraph??battleRecord?.telegraph,battleHint=battleBossTactic?.hint??battleRecord?.hint,battleKills=run?.battle&&!run.battle.boss?(meta.bestiary[run.battle.catalogId]??0):0;
  const runMessage=!run?"":locale==="ja"?run.message:englishGameNotice(run)??(run.phase==="battle"&&run.battle
    ?`${localizedBattleName(locale,monsterRecordFor(run.battle.catalogId),run.floor,run.battle.boss,run.battle.graveEater)} is watching your next move. Read the warning before you act.`
    :run.phase==="shop"?"The merchant raises a lantern and waits."
    :`Exploring Floor ${run.floor}, ${depthTheme.name}. Check the map and proceed carefully.`);
  useEffect(()=>{const battle=run?.battle;if(run?.phase==="battle"&&battle)setMeta(current=>recordBestiary(current,run,battle));},[run?.phase,run?.floor,run?.battle?.catalogId,run?.battle?.boss,run?.battle?.graveEater,run?.testMode]);
  useEffect(()=>{if(!run||run.testMode)return;const ids=[...(run.potions?["c1"]:[]),...(run.bombs?["c3"]:[]),...SUPPLY_IDS.filter(id=>(run.supplies[id]??0)>0),...run.relics,...run.inventory.filter(item=>!item.loaned).map(item=>item.id.split("-f")[0]),...(Object.values(run.equipment).filter(Boolean) as OwnedGear[]).filter(item=>!item.loaned).map(item=>item.id.split("-f")[0])];const missing=ids.filter(id=>itemById(id)&&!meta.itemDiscovery[id]);if(!missing.length)return;setMeta(current=>{const itemDiscovery={...current.itemDiscovery};for(const id of missing)itemDiscovery[id]=(itemDiscovery[id]??0)+1;return{...current,itemDiscovery};});},[run?.potions,run?.bombs,run?.supplies,run?.relics,run?.inventory,run?.equipment,meta.itemDiscovery]);
  const frontOverlay=paused||confirmAbandon||showBestiary||showItemList||showRanking||showTestRecord||showUpdateHistory||Boolean(pendingPurchase);
  useEffect(()=>{
    if(!run||frontOverlay||!(run.phase==="battle"||run.phase==="recoveryChoice"))return;
    const selector=run.phase==="battle"?".battle.modal":".relic-choice[role='dialog']";
    const dialog=document.querySelector<HTMLElement>(selector);
    if(dialog)return containDialogFocus(dialog);
  },[run?.phase,frontOverlay]);
  const guideStep=nextGuideStep(guideProgress,{active:Boolean(run&&!run.testMode&&!frontOverlay),phase:run?.phase,intent:run?.battle?.intent,hp:run?.hp,maxHp:s?.maxHp,potions:run?.potions,hasStatus:Boolean(run?.statuses.length)});
  const dismissGuide=()=>{if(!guideStep)return;setGuideProgress(current=>({...current,[guideStep]:true}));};
  const skipGuides=()=>{setGuideProgress({move:true,intent:true,guard:true,heal:true,status:true});};
  const resetGuides=()=>{setGuideProgress(emptyGuideProgress());};
  const activeStatus=run?.statuses[0], guideContent=guideStep?{
    move:{title:pick(locale,"まず一歩","Your First Step"),body:coarsePointer?pick(locale,"近くは十字キーで一歩。遠くの床はタップで歩き、敵の手前で止まります。","Use the pad for one step. Tap a distant tile to walk there, stopping before danger."):pick(locale,"十字キーか矢印キーで一歩。遠くの床はクリックで歩き、敵の手前で止まります。","Use the pad or arrow keys for one step. Click a distant tile to walk there, stopping before danger.")},
    intent:{title:pick(locale,"敵の予告を読む","Read the Warning"),body:pick(locale,"敵の次行動は攻撃前に表示されます。通常攻撃なら攻め、強攻撃なら防御するのが基本です。","The enemy reveals its next action. Attack into normal moves; guard against heavy attacks.")},
    guard:{title:pick(locale,"強攻撃には防御","Guard Heavy Attacks"),body:pick(locale,"赤い「強攻撃」の予告中です。防御すると受ける傷を減らしながら反撃できます。","A red Heavy Attack is coming. Guard to take less damage and counter.")},
    heal:{title:pick(locale,"回復にも1ターン","Healing Takes a Turn"),body:pick(locale,"回復薬はHPを45%（最低18）回復しますが、その後に敵が予告どおり行動します。危険になる一歩前に使いましょう。","A Potion restores 45% HP (at least 18), then the enemy performs its warned action. Heal before danger peaks.")},
    status:{title:pick(locale,"状態異常","Status Ailments"),body:activeStatus?locale==="ja"?`${statusName[activeStatus.kind]}・残り${activeStatus.turns}ターン：${STATUS_INFO[activeStatus.kind].effect}。${STATUS_INFO[activeStatus.kind].cure}できます。`:(()=>{const info=statusCopy(locale,activeStatus.kind);return`${info.name} · ${activeStatus.turns}T: ${info.effect}. ${info.cure}.`;})():pick(locale,"状態異常には残りターンと効果を表示します。回復薬で解除できます。","Ailments show their duration and effect. Potions can cure them.")},
  }[guideStep]:null;
  const guidePanel=guideContent&&<aside className={`guide-tip inline-guide guide-${guideStep}`} aria-label={guideContent.title}><span>FIRST DESCENT</span><h2>{guideContent.title}</h2><p>{guideContent.body}</p><div><button className="primary" onClick={dismissGuide}>{pick(locale,"わかった","Got it")}</button><button onClick={skipGuides}>{pick(locale,"案内を終了","End guide")}</button></div></aside>;
  const start=()=>{
    if(!meta.unlocked.includes(job)){setTestGate(true);return;}
    if(sound.music||sound.effects)void unlockAudio().then(running=>{if(running)beep(520,.15);});
    dungeonCursor.current.step=0;
    const runId=crypto.randomUUID(),intro=telemetry.runs===0&&meta.bestFloor===0;
    const seed=(Date.now()^Math.floor(Math.random()*999999))>>>0;
    const mastery=meta.mastery[job]??0,base=createRun(job,1,seed,name.trim().slice(0,8)||translate(locale,"start.anonymous"),runId,intro);
    const initial=withMasteryArt(withStartingKit(base,startingKit,mastery),chosenArts[job],mastery);
    const grave=meta.grave?.floor===1&&initial.enemies[0]?{...initial.enemies[0],id:777,graveEater:true}:null;
    setResult(null);
    setShowRanking(false);
    setTelemetry(current=>recordRunStart(current,job,{runId,route:"normal",startFloor:1}));
    const questLabel=questText(locale,quest);
    setRun({...initial,quest,enemies:grave?[grave,...initial.enemies.slice(1)]:initial.enemies,
      message:grave?`地下1階に遺品喰らいが現れた。 ${questLabel}を受注。`:`${questLabel}を受注した。`});
  };
  const beginDescent=(useFloor=descentLanding)=>{if(!meta.unlocked.includes(job)){setTestGate(true);return;}const target=descentLandingFloor(availableDescentFloor,useFloor);if(target===1)return;if(sound.music||sound.effects)void unlockAudio().then(running=>{if(running)beep(310,.12,.03,"triangle");});dungeonCursor.current.step=0;setDescent(createDescent(target,(Date.now()^Math.floor(Math.random()*999999))>>>0));};
  const beginDirect=()=>{
    if(!meta.unlocked.includes(job))return;
    const floor=descentLandingFloor(availableDescentFloor,descentLanding);
    if(floor===1)return;
    if(sound.music||sound.effects)void unlockAudio();
    const runId=crypto.randomUUID(),next=createCheckpointRun({job,floor,seed:(Date.now()^Math.floor(Math.random()*999999))>>>0,name:name.trim().slice(0,8)||translate(locale,"start.anonymous"),runId,quest,award:{potions:2,bombs:1,starHoney:1},grave:meta.grave});
    dungeonCursor.current.step=0;
    setTelemetry(current=>recordRunStart(current,job,{runId,route:"descent",startFloor:next.floor}));
    setResult(null);setRun({...next,message:`安全地点・地下${floor}階から別ルートを開始。貸与装備と補給を受け取った。`,notice:{type:"message",en:`Starting a separate route on Floor ${floor} with loaned gear and supplies.`}});
  };
  const landDescent=(descent:DescentState)=>{if(descent.status!=="landed"||!meta.unlocked.includes(job))return;const runId=crypto.randomUUID(),next=createCheckpointRun({job,floor:descent.targetFloor,seed:(Date.now()^Math.floor(Math.random()*999999))>>>0,name:name.trim().slice(0,8)||translate(locale,"start.anonymous"),runId,quest,award:descentSupplyAward(descent),grave:meta.grave});setTelemetry(current=>recordRunStart(current,job,{runId,route:"descent",startFloor:next.floor}));setDescent(null);setResult(null);setRun(next);beep(660,.16,.035,"triangle");};
  const configureRetry=()=>{const settings=settingsRef.current;if(!settings)return;settings.open=true;settings.querySelector("summary")?.focus({preventScroll:true});settings.scrollIntoView({block:"start"});};
  const startTest=()=>{if(testPassword!=="HYAKKEI100")return;const floor=Math.min(100,Math.max(1,Math.floor(testFloor)||1)),d=generateFloor(floor,(Date.now()^Math.floor(Math.random()*999999))>>>0),clean=name.trim().slice(0,8)||"TESTER",eq={weapon:{...gear.filter(i=>i.kind==="weapon"&&i.tier===5).at(-1)!,uid:1},armor:{...gear.filter(i=>i.kind==="armor"&&i.tier===5).at(-1)!,uid:2},accessory:{...gear.filter(i=>i.kind==="accessory"&&i.tier>=4).at(-1)!,uid:3}},base={runId:crypto.randomUUID(),chestsOpened:0,name:clean,job,phase:"explore" as Phase,floor,level:50,exp:0,hp:9999,mp:9999,gold:9999,totalGold:9999,kills:0,bosses:Math.floor((floor-1)/10),seed:d.seed,nextUid:4,map:d.map,seen:d.seen,player:d.player,enemies:d.enemies,opened:d.opened,inventory:[],equipment:eq,potions:3,bombs:2,supplies:Object.fromEntries(SUPPLY_IDS.map(id=>[id,2])) as Run["supplies"],combo:0,relics:["r1","r2","r3","r4","r5","r6","r7","r8","r9","r10"],testMode:true,testPower:true,route:"normal" as RunRoute,quest:"test" as QuestKey,recovery:[],shopPotionAvailable:true,battle:null,pendingEnemyTurn:null,guard:0,statuses:[],message:`TEST MODE：地下${floor}階へ。最強状態を適用。`};const st=stats(base);setResult(null);setRun(withMasteryArt({...base,hp:st.maxHp,mp:st.maxMp},testArt?MASTERY_ARTS[job].id:undefined,0));beep(880,.15);};
  const startTestNormal=()=>{if(testPassword!=="HYAKKEI100")return;const floor=Math.min(100,Math.max(1,Math.floor(testFloor)||1)),d=generateFloor(floor,(Date.now()^Math.floor(Math.random()*999999))>>>0),clean=name.trim().slice(0,8)||"TESTER",base=JOBS[job];setResult(null);setRun(withMasteryArt({runId:crypto.randomUUID(),chestsOpened:0,name:clean,job,phase:"explore" as Phase,floor,level:1,exp:0,hp:base.hp,mp:base.mp,gold:0,totalGold:0,kills:0,bosses:Math.floor((floor-1)/10),seed:d.seed,nextUid:1,map:d.map,seen:d.seen,player:d.player,enemies:d.enemies,opened:d.opened,inventory:[],equipment:{weapon:null,armor:null,accessory:null},potions:1,bombs:0,supplies:{},combo:0,relics:[],testMode:true,testPower:false,route:"normal",quest:"test" as QuestKey,recovery:[],shopPotionAvailable:true,battle:null,pendingEnemyTurn:null,guard:0,statuses:[],message:`TEST MODE：地下${floor}階へ。初期状態で開始。`},testArt?MASTERY_ARTS[job].id:undefined,0));beep(520,.15);};
  const jumpTestFloor=(value:number,forcePower=false)=>setRun(g=>{if(!g?.testMode)return g;const floor=Math.min(100,Math.max(1,Math.floor(value)||1)),powered=forcePower||g.testPower,armed={...g,testPower:powered,...powered?{level:50,hp:9999,mp:9999,potions:3,bombs:2,supplies:Object.fromEntries(SUPPLY_IDS.map(id=>[id,2])) as Run["supplies"],statuses:[]}:{}},next=enterFloor(armed,floor),st=stats(next);return{...next,hp:powered?st.maxHp:next.hp,mp:powered?st.maxMp:next.mp,message:powered?`TEST MODE：地下${floor}階へジャンプ。最強状態を再適用。`:`TEST MODE：地下${floor}階へジャンプ。初期状態を維持。`};});
  const enterFloor=(old:Run,floor:number)=>descendTo(old,floor,meta.grave);
  useEffect(()=>{
    if(!ready||!run||run.testMode)return;
    setTelemetry(current=>recordFloor(current,run.job,run.floor,run.runId));
  },[ready,run?.runId,run?.floor,run?.job,run?.testMode]);
  const chooseIntroReward=(item?:Gear)=>{
    if(!run||!atIntroExit(run))return;
    const previous=item?run.equipment[item.kind]:null;
    if(previous&&run.inventory.length>=8)return;
    const awarded:Run=item?{
      ...run,
      nextUid:run.nextUid+1,
      inventory:previous&&!previous.loaned?[...run.inventory,previous]:run.inventory,
      equipment:{...run.equipment,[item.kind]:{...item,uid:run.nextUid}},
    }:run;
    setRun(enterFloor(awarded,4));
    if(item)setMeta(current=>({...current,itemDiscovery:{...current.itemDiscovery,[item.id]:1}}));
  };
  const finish=(reason:Result["reason"],current=run,detail:FinishDetail={})=>{
    if(!current||endedRunIds.current.has(current.runId))return;
    clearTurn();
    const total=score(current),updated=updateMetaAfterRun(meta,current,reason,total),checkedMeta=normalizeMeta(updated);
    let saved=false;
    try{saved=Boolean(checkedMeta)&&commitGravePair(localStorage,GRAVE_JOURNAL_KEY,RUN_KEY,META_KEY,null,JSON.stringify(checkedMeta));}catch{/* Storage access can itself be denied. */}
    if(!checkedMeta||!saved){setGraveSaveBlocked(true);return;}
    endedRunIds.current.add(current.runId);
    const masteryValue=checkedMeta.mastery[current.job]??0,masteryGain=masteryValue-(meta.mastery[current.job]??0),questBonus=questMasteryBonus(current,reason),newly=checkedMeta.unlocked.filter(job=>!meta.unlocked.includes(job)),progress=questProgressFor(current),transition=finalizeRunViewState(reason,current,total,newly),death=reason==="dead"&&current.battle?{cause:detail.cause??(current.message.includes("反射")?"reflect":current.message.includes("強攻撃")?"heavy":current.message.includes("継続ダメージ")?"status":"enemy"),enemyCatalogId:current.battle.catalogId,enemyFloor:current.floor,boss:current.battle.boss,graveEater:current.battle.graveEater,intent:detail.intent??current.battle.intent}:undefined,finished={...transition.result,quest:current.quest,questProgress:progress.value,questTarget:progress.target,questComplete:progress.complete,mastery:masteryValue,masteryGain,questBonus,nextMastery:nextMasteryTarget(masteryValue),graveItems:reason==="dead"&&!current.testMode?(checkedMeta.grave?.items.length??0)+(checkedMeta.grave?.supplies?.length??0):0,death};
    if(!current.testMode)setTelemetry(value=>recordRunEnd(value,{runId:current.runId,route:current.route,job:current.job,floor:current.floor,result:reason,kills:current.kills,bosses:current.bosses,cause:reason==="dead"?(death?.cause==="status"?"status":"enemy"):undefined}));
    setMeta(checkedMeta);setJob(current.job);if(!current.testMode&&current.route==="normal")setChosenArts(previous=>({...previous,[current.job]:current.masteryArt}));setName(current.name);if(current.quest!=="test")setQuest(current.quest);rankingConsent.current=false;setRankingSubmitted(false);setResult(finished);setRun(transition.run);setRankingHighlightId(null);setRankingStatus("");setPaused(false);setConfirmAbandon(false);beep(reason==="dead"?90:780,.3);
  };
  const openRanking=()=>setShowRanking(true);
  const sendRanking=async(finished:Result|null=result)=>{if(!finished||finished.testMode||finished.route!=="normal"||!rankingAvailable()||rankingConsent.current)return;rankingConsent.current=true;setRankingSubmitted(true);setRankingStatus("今回の記録を保存中…");try{const recorded=await submitRankingReliably({submissionId:crypto.randomUUID(),playerId:rankingPlayerId(),name:finished.name,job:finished.job,floor:finished.floor,score:finished.score,kills:finished.kills,bosses:finished.bosses,result:finished.reason});setRankingSubmitted(true);setRankingHighlightId(recorded.entryId);setRankingStatus("今回の記録を点滅表示しています。");}catch(error){setRankingStatus(error instanceof RankingError&&error.permanent?pick(locale,"送信形式に問題があるため、この記録を端末へ退避しました。他の記録の送信は続けます。","This record was rejected and kept on this device. Other records can still be sent."):pick(locale,"通信できないため端末に保留しました。次回接続時に自動送信します。","Offline: your record is saved on this device and will retry when connected."));}};
  const copyTestRecord=async()=>{const text=telemetryExport(telemetry);try{await navigator.clipboard.writeText(text);setCopiedTestRecord(true);}catch{window.prompt("この記録をコピーして共有してください",text);}window.setTimeout(()=>setCopiedTestRecord(false),2200);};

  const move=(dx:number,dy:number)=>setRun(old=>old?stepDungeon(old,dx,dy,meta.grave):old);
  const settleGrave=(choice:{gearUid:number}|{supplyId:LostSupplyId}|{abandon:true})=>{
    if(!run||graveSaveBlocked)return;
    const pair=prepareGraveRecovery(run,meta,choice);
    if(!pair){setRecoveryNotice(pick(locale,"所持上限または回収候補を確認してください。","Check item capacity and recovery choices."));return;}
    const checkedRun=normalizeRun(pair.run),checkedMeta=normalizeMeta(pair.meta);
    if(!checkedRun||!checkedMeta){setRecoveryNotice("遺品の保存内容を検査できません。");return;}
    if(!commitGravePair(localStorage,GRAVE_JOURNAL_KEY,RUN_KEY,META_KEY,JSON.stringify(checkedRun),JSON.stringify(checkedMeta))){
      setGraveSaveBlocked(true);return;
    }
    setRun(checkedRun);setMeta(checkedMeta);
  };
  const cancelTapMove=()=>{tapMoveId.current+=1;setTapDestination(null);};
  const tapStep=(run:Run,to:Point)=>{
    const dx=to.x-run.player.x,dy=to.y-run.player.y;
    setHeroFacing(dx>0?"right":dx<0?"left":dy>0?"front":"back");
    setHeroStride(current=>!current);
    setRun(current=>current===run?stepDungeon(current,dx,dy,meta.grave):current);
  };
  const moveToTap=(x:number,y:number)=>{
    if(!run||frontOverlay||run.phase!=="explore"||atIntroExit(run)||!run.seen[y]?.[x]||run.map[y]?.[x]==="#")return;
    const goal={x,y},distance=stepsApart(run.player,goal),id=++tapMoveId.current;
    if(distance<=1){setTapDestination(null);if(distance===1)tapStep(run,goal);return;}
    setTapDestination({...goal,id,runId:run.runId,floor:run.floor});
  };
  useEffect(()=>{
    if(!tapDestination)return;
    if(!run||frontOverlay||run.phase!=="explore"||atIntroExit(run)||run.runId!==tapDestination.runId||run.floor!==tapDestination.floor){
      setTapDestination(null);return;
    }
    const route=planTapStep(run,tapDestination);
    if("stop" in route){
      setTapDestination(null);
      if(route.stop==="reached")return;
      const danger=route.stop==="unsafe";
      setRun(current=>current===run?{...current,
        message:danger?"魔物の手前で止まった。戦うなら一歩ずつ近づこう。":"そこまで自動では歩けない。十字キーで進もう。",
        notice:{type:"message",en:danger?"Stopped before danger. Take one step to fight, or try another path.":"No automatic path. Use the directional pad."}}:current);
      return;
    }
    const timer=window.setTimeout(()=>{if(tapMoveId.current===tapDestination.id)tapStep(run,route.step);},145);
    return()=>window.clearTimeout(timer);
  },[tapDestination,run,frontOverlay,meta.grave]);
  const applyBattleResolution=(resolution:BattleResolution)=>{
    const g=resolution.run,b=resolution.victory;
    if(b){triggerFx("vanish");victorySfx();setMeta(current=>recordBestiary(current,g,b,true));}
    if(resolution.death){finish("dead",g,resolution.death);return;}
    setRun(g);
  };
  useEffect(()=>{
    if(paused||!run?.pendingEnemyTurn)return;
    battleInputLocked.current=true;
    const current=run,pending=run.pendingEnemyTurn;
    const timer=window.setTimeout(()=>{
      setTurnStep("enemy");
      if(INTENTS[pending.battle.intent].multiplier>0&&!pending.skip){
        if(current.guard)beep(310,.10,.034,"triangle",ENEMY_IMPACT_DELAY_MS/1000);
        else beep(84,.12,.035,"sawtooth",ENEMY_IMPACT_DELAY_MS/1000);
        setEnemySlash(true);
      }
      const resolution=resolveEnemyTurn({...current,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip,meta.grave?.items??[],meta.grave?.supplies??[]);
      applyBattleResolution(resolution);
      if(resolution.death||resolution.run.phase!=="battle")return;
      turnTimers.current.push(window.setTimeout(()=>{setEnemySlash(false);setTurnStep("idle");battleInputLocked.current=false;},ENEMY_IMPACT_DELAY_MS+105));
    },PLAYER_IMPACT_DELAY_MS+105);
    return()=>window.clearTimeout(timer);
  },[run?.pendingEnemyTurn,paused]);
  const canBattleInput=()=>canIssueBattleCommand(run,turnStep,battleInputLocked.current,frontOverlay);
  const battleAction=(mode:BattleCommand)=>{
    if(!run||!canBattleInput())return;
    const skillIndex=mode==="skill1"?0:mode==="skill2"?1:null;
    const unavailable=skillIndex!==null&&run.mp<skillCost(run,skillIndex)||mode==="potion"&&!run.potions||mode==="bomb"&&!run.bombs||mode==="flee"&&Boolean(run.battle?.boss);
    if(unavailable){const message=mode==="potion"?"回復薬を持っていない。":mode==="bomb"?"爆裂石を持っていない。":mode==="flee"?"階層主からは逃げられない！":"MPが足りない。";const en=mode==="potion"?"You have no Potions.":mode==="bomb"?"You have no Blast Stones.":mode==="flee"?"You cannot flee a boss.":"Not enough MP.";setRun({...run,message,notice:{type:"message",en}});return;}
    const presentation=battlePresentation(mode,run.job,skillIndex===null?undefined:masteryArtFor(run,skillIndex));
    setShowBattleItems(false);
    const resolution=resolveBattleAction(run,mode,meta.grave?.items??[],meta.grave?.supplies??[]);
    showTurn(presentation.pose,Boolean(resolution.run.pendingEnemyTurn));if(presentation.fx)triggerFx(presentation.fx);
    if(presentation.pose==="potion"){
      beep(440,.09,.025,"triangle",.10);
      beep(660,.13,.026,"triangle",.20);
    }else if(presentation.pose==="magic")beep(392,.18,.025,"sine",.15);
    else if(presentation.pose==="bomb")beep(95,.2,.037,"sawtooth",.18);
    else if(presentation.pose==="flee")beep(270,.06,.02,"triangle");
    else if(presentation.pose==="attack")beep(180,.08,.029,"square",PLAYER_IMPACT_DELAY_MS/1000);
    applyBattleResolution(resolution);
  };
  const useSupply=(id:SupplyId)=>{
    if(!run||!canBattleInput())return;
    const unavailable=supplyUnavailableReason(run,id);
    if(unavailable){setRun({...run,message:supplyName(id)+"は使えない："+unavailable,notice:{type:"message",en:displaySupplyName("en",id)+": "+displaySupplyReason("en",run,id)}});return;}
    const resolution=resolveSupply(run,id,meta.grave?.items??[],meta.grave?.supplies??[]);
    setShowBattleItems(false);showTurn(["c4","c5","c6"].includes(id)?"magic":"potion",Boolean(resolution.run.pendingEnemyTurn));triggerFx(["c4","c5","c6"].includes(id)?"magic":"heal");
    applyBattleResolution(resolution);
  };
  useEffect(()=>{if(run?.phase!=="battle")setShowBattleItems(false);},[run?.phase]);
  useEffect(()=>{const h=(event:KeyboardEvent)=>{if(run?.phase!=="battle"||frontOverlay||battleInputLocked.current||turnStep!=="idle"||(event.target as HTMLElement)?.matches("input,textarea"))return;if(event.key==="5"||event.key.toLowerCase()==="i"){event.preventDefault();if(!run.pendingEnemyTurn)setShowBattleItems(current=>!current);}else if(event.key==="Escape")setShowBattleItems(false);};window.addEventListener("keydown",h,true);return()=>window.removeEventListener("keydown",h,true);},[run?.phase,run?.pendingEnemyTurn,frontOverlay,turnStep]);
  useEffect(()=>{const h=(event:KeyboardEvent)=>{if(!run||run.phase!=="battle")return;if((event.target as HTMLElement)?.matches("input,textarea"))return;const action:Partial<Record<string,BattleCommand>>={"1":"attack","2":"guard","3":"skill1","4":"skill2",Digit1:"attack",Digit2:"guard",Digit3:"skill1",Digit4:"skill2",q:"potion",e:"bomb",r:"flee",KeyQ:"potion",KeyE:"bomb",KeyR:"flee"};const selected=action[event.key.toLowerCase()]??action[event.code];if(selected){event.preventDefault();battleAction(selected);}};window.addEventListener("keydown",h,true);return()=>window.removeEventListener("keydown",h,true);},[run?.phase,run?.job,run?.mp,run?.potions,run?.bombs,run?.battle?.boss,battleAction]);
  const offers=useMemo(()=>run?merchantOffers(run.floor):[],[run?.floor]);
  const potionPrice=potionCost(run?.floor??1);
  const shopBlocked=(item:Gear)=>Boolean(run&&inventoryBlocksGear(run,item));
  const purchase=()=>{
    if(!run||!pendingPurchase)return;
    const result=buyFromMerchant(run,pendingPurchase);
    setRun(result.run);
    setPendingPurchase(null);
    if(result.bought)chime();else beep(85,.18,.035);
  };
  const equip=(uid:number)=>setRun(run=>run?equipFromBag(run,uid):run);
  const sell=(uid:number)=>setRun(run=>run?sellToMerchant(run,uid):run);
  const discard=(uid:number)=>setRun(g=>{if(!g)return g;const item=g.inventory.find(i=>i.uid===uid);if(!item)return g;beep(105,.12,.025);return{...g,inventory:g.inventory.filter(i=>i.uid!==uid),message:`${item.name}を捨てた。`};});
  const discardSupply=(id:SupplyId)=>setRun(g=>{if(!g||(g.supplies[id]??0)<=0)return g;const remaining=(g.supplies[id]??0)-1;beep(105,.12,.025);return{...g,supplies:{...g.supplies,[id]:remaining},message:`${supplyName(id)}を1個捨てた。`};});
  useEffect(()=>{const h=(e:KeyboardEvent)=>{if(!run||paused||confirmAbandon||frontOverlay||run.phase!=="explore")return;if((e.target as HTMLElement)?.matches("input,textarea"))return;const dirs:Record<string,[number,number]>={ArrowUp:[0,-1],w:[0,-1],ArrowDown:[0,1],s:[0,1],ArrowLeft:[-1,0],a:[-1,0],ArrowRight:[1,0],d:[1,0]};const d=dirs[e.key];if(d){e.preventDefault();cancelTapMove();move(...d);}};window.addEventListener("keydown",h,true);return()=>window.removeEventListener("keydown",h,true);});
  const colorJob=run?.job??job,explorerTone=heroColorFor(meta.heroColors?.[colorJob],meta.mastery[colorJob]??0,meta.cleared);
  const frame=run?mapFrame(run):null;
  const introMessage=!run?.intro||atIntroExit(run)?null:run.floor===3
    ?pick(locale,"商店で補給。階段の先では武器を1つ選べる。","Stock up at the shop. Choose a weapon at the stairs.")
    :run.opened.length?pick(locale,"階段を下りると、HPとMPが少し回復する。","Regain some HP and MP when you take the stairs.")
    :run.enemies.length?pick(locale,"宝箱には番人がいる。戦わず階段へも進める。","A monster guards the chest. You can take the stairs without fighting.")
    :pick(locale,"番人を倒した。宝箱を開けるか、階段へ進もう。","The guard is defeated. Open the chest or take the stairs.");
  if(graveSaveBlocked)return <main className="recovery-screen"><section><h1>{pick(locale,"遺品の保存を確認してください","Recovery save needs attention")}</h1><p>{pick(locale,"保存を完了できませんでした。データを保持して停止しています。空き容量を確認して再読み込みしてください。","Saving could not finish. Data was retained. Check storage space and reload.")}</p><button onClick={()=>window.location.reload()}>{pick(locale,"再読み込み","Reload")}</button></section></main>;
  return <main style={{"--hero-hue":`${explorerTone.hue}deg`} as CSSProperties} data-hero-color={explorerTone.id} className={`shell depth-${run?depthTheme.band:0} fx-${battleFx} turn-${turnStep} action-${turnAction} job-${run?.job??"none"} ${run&&s&&(shownPlayerHp??run.hp)/s.maxHp<=.5?"hp-critical":""} ${run?.phase==="explore"?"is-exploring":""} ${run&&!paused?"on-adventure":""} facing-${heroFacing} stride-${heroStride?"b":"a"}`}>
      <header><div className="site-logo"><span className="site-logo-title">地下百景</span><span className="site-logo-subtitle">{pick(locale,"地下100階を目指す探索RPG","A dungeon RPG to floor 100")}</span></div><div className="records"><span>{translate(locale,"header.bestFloor")} <b>{meta.bestFloor}F</b></span><span>{translate(locale,"header.bestScore")} <b>{meta.bestScore.toLocaleString()}</b></span>{publicSite&&<a className="webgame-vote" href="https://webgame.jp/games/3664" target="_blank" rel="noopener noreferrer" aria-label={pick(locale,"WebGameJpで地下百景に投票する（別タブで開く）","Vote for Chika Hyakkei on WebGameJp (opens a new tab)")}><img src="https://webgame.jp/in/3664?b=blue" alt={pick(locale,"地下百景に投票","Vote for Chika Hyakkei")}/></a>}<button aria-label={locale==="ja"?translate(locale,"language.switchToEnglish"):translate(locale,"language.switchToJapanese")} onClick={()=>setLocale(current=>current==="ja"?"en":"ja")}>{locale==="ja"?"EN":"日本語"}</button><button aria-expanded={showAudio} onClick={()=>setShowAudio(!showAudio)}>{pick(locale,"音設定","Sound")}</button></div></header>
    {showAudio&&<section className="sound-settings" aria-label={pick(locale,"音設定","Sound settings")}>
      <label>BGM <input type="range" min="0" max="100" value={Math.round(sound.music*100)} onChange={event=>changeSound("music",Number(event.target.value)/100)}/></label>
      <label>{pick(locale,"効果音","Effects")} <input type="range" min="0" max="100" value={Math.round(sound.effects*100)} onChange={event=>changeSound("effects",Number(event.target.value)/100)}/></label>
      {(sound.music>0||sound.effects>0)&&!audioUnlocked&&<button onClick={()=>void unlockAudio()}>{pick(locale,"音を再開","Resume audio")}</button>}
      {sound.effects>0&&<button onClick={()=>void unlockAudio().then(running=>{if(running)beep(660,.12,.025,"triangle");})}>{pick(locale,"効果音を試す","Test effects")}</button>}
      <button onClick={()=>setShowAudio(false)}>{translate(locale,"common.close")}</button>
    </section>}
    {publicSite===false&&!run&&<p className="preview-note">{pick(locale,"試遊版：ランキング・アクセス集計への送信なし","Playtest build: no ranking or web analytics")}</p>}
    {recoveryNotice&&<aside className="recovery-notice" role="status"><span>{pick(locale,"復旧のお知らせ","Recovery notice")}</span><p>{recoveryNotice}</p><button aria-label={pick(locale,"復旧のお知らせを閉じる","Close recovery notice")} onClick={()=>setRecoveryNotice("")}>{translate(locale,"common.close")}</button></aside>}
    {!run&&!result&&<aside className="start-progress" aria-label={pick(locale,"再挑戦の記録","Retry progress")}><span>{pick(locale,"今回の目標","Current goal")}</span><b>{questGoal(locale,quest)}</b><small>{pick(locale,`選択中：${questText(locale,quest)}`,`Selected: ${questText(locale,quest)}`)}　・　{pick(locale,`次の称号：${nextMasteryTitle(locale,nextMasteryTarget(meta.mastery[job]??0))}`,`Next title: ${nextMasteryTitle(locale,nextMasteryTarget(meta.mastery[job]??0))}`)}</small>{meta.grave&&<small className="start-grave">{pick(locale,`墓：地下${meta.grave.floor}階　回収候補 ${meta.grave.items.slice(0,2).map(item=>displayGearName(locale,item)).join(" / ")}`,`Grave: Floor ${meta.grave.floor} · ${meta.grave.items.slice(0,2).map(item=>displayGearName(locale,item)).join(" / ")}`)}</small>}{meta.cleared&&<small className="clear-wardrobe">{pick(locale,FINAL_TITLE.ja,FINAL_TITLE.en)}</small>}</aside>}
    {run&&!paused&&runQuest&&<aside className={`quest-ribbon ${runQuest.complete?"complete":""}`} aria-label={pick(locale,"地下依頼の進行","Dungeon request progress")}><b>{pick(locale,"地下依頼","Request")}</b><span>{questText(locale,run.quest)}</span><strong>{runQuest.value}/{runQuest.target}{runQuest.complete?pick(locale,"　達成","　Complete"):""}</strong></aside>}
    {!run&&result&&!result.testMode&&<RunResultCard result={result} meta={meta} locale={locale} onRetry={start} onOpenRanking={publicSite?openRanking:undefined} onConfigure={configureRetry} descent={canBeginDescent?{floor:availableDescentFloor,start:()=>beginDescent(availableDescentFloor)}:undefined}/>} {!run&&result?.testMode&&<div className={`result ${result.reason} title-result`}><span>{resultLabel(locale,result.reason)}</span><h2>{pick(locale,"地下","Floor")} {result.floor}</h2><p>{pick(locale,`得点 ${result.score.toLocaleString()} ／ 討伐 ${result.kills} ／ 階層主 ${result.bosses}`,`Score ${result.score.toLocaleString()} / Kills ${result.kills} / Bosses ${result.bosses}`)}</p><small className="ranking-note">{pick(locale,"テストモードの記録はランキング対象外です。","Test Mode runs are excluded from rankings.")}</small></div>}
    {!run&&!result&&<section className="quick-start">
      <p>{pick(locale,"宝箱を探し、敵の次の手を読んで、地下100階へ。","Find treasure, read your enemies, and descend to Floor 100.")}</p>
      <button className="primary" onClick={start}>{pick(locale,"すぐ遊ぶ","Play Now")}</button>
    </section>}
    {!run?<section className="start-panel">
      <div className="title-copy"><div className="title-shade"><p>{translate(locale,"start.tagline").split("\n").map((line,index)=><span key={line}>{line}{index===0&&<br/>}</span>)}</p></div><div className="title-ledger"><section className="title-update"><span>UPDATE {UPDATE_NOTES[0].date}</span><b>{pick(locale,UPDATE_NOTES[0].title,UPDATE_NOTES[0].en?.title??"Game updates")}</b><small>{pick(locale,UPDATE_NOTES[0].summary,UPDATE_NOTES[0].en?.summary??"Explore and fight your way to the hundredth floor.")}</small><button onClick={()=>setShowUpdateHistory(true)}>{pick(locale,"更新履歴","Update History")}</button></section>{publicSite&&<section className="weekly-podium total-podium"><span>ALL-TIME TOP 3</span>{totalLeaders.length?<ol>{totalLeaders.map(entry=><li key={`${entry.rank}-${entry.name}`}><b>{entry.rank}</b><strong>{entry.name}</strong><em>{entry.floor}F</em></li>)}</ol>:<small>{pick(locale,"総合記録はまだありません","No records yet")}</small>}<button onClick={openRanking}>{translate(locale,"start.ranking")}</button></section>}</div></div>
      {result?.testMode&&<div className={`result ${result.reason}`}><span>{result.reason==="dead"?"YOU DIED":result.reason==="clear"?"DUNGEON CONQUERED":result.reason==="return"?"RETURNED":"ABANDONED"}</span><h2>{pick(locale,"地下","Floor")} {result.floor}</h2><p>{pick(locale,`得点 ${result.score.toLocaleString()} ／ 討伐 ${result.kills} ／ 階層主 ${result.bosses}`,`Score ${result.score.toLocaleString()} / Kills ${result.kills} / Bosses ${result.bosses}`)}</p><small className="ranking-note">{pick(locale,"テストモードの記録はランキング対象外です。","Test Mode runs are excluded from rankings.")}</small></div>}
      <div className="setup"><details className="adventure-settings" ref={settingsRef}><summary>{pick(locale,"職業・依頼を変更","Class and Request")}</summary><label>{translate(locale,"start.name")}<input value={name} maxLength={8} placeholder={translate(locale,"start.anonymous")} onChange={e=>setName(e.target.value)}/></label><p className="choose-label">{translate(locale,"start.chooseJob")}</p><div className="jobs">{(Object.keys(JOBS) as JobKey[]).map(k=>{const open=meta.unlocked.includes(k)||(testGate&&testPassword==="HYAKKEI100");return<button key={k} disabled={!open} aria-pressed={job===k} className={job===k?"selected":""} onClick={()=>open&&setJob(k)}><b>{JOBS[k].mark}</b><span>{jobText(locale,k,"name")}</span><small>{open?jobText(locale,k,"desc"):jobUnlockText(locale,k)}</small></button>})}</div><p className="choose-label">{translate(locale,"start.chooseQuest")}</p><div className="quest-list">{QUEST_KEYS.map(q=><button key={q} aria-pressed={quest===q} className={quest===q?"selected":""} onClick={()=>setQuest(q)}>{questText(locale,q)}</button>)}</div><fieldset className="hero-wardrobe starting-kit"><legend>{pick(locale,"出発時の装備","Starting equipment")}</legend>{(meta.mastery[job]??0)<STARTING_KIT_MASTERY?<small>{pick(locale,`この職業の熟練度${STARTING_KIT_MASTERY}で貸し出し装備を解放`,`Unlock loaned gear at class mastery ${STARTING_KIT_MASTERY}`)}</small>:<div className="wardrobe-colors">{STARTING_KITS.map(option=>{const item=gear.find(g=>g.id===option.itemId);return <button key={option.id} type="button" aria-pressed={startingKit===option.id} onClick={()=>setStartingKit(option.id)}><span>{pick(locale,option.ja,option.en)}{item&&<small>{displayGearEffect(locale,item)}</small>}</span></button>;})}</div>}</fieldset>
        <fieldset className="hero-wardrobe starting-kit mastery-art"><legend>{pick(locale,"出発時の技","Starting technique")}</legend>
          {(meta.mastery[job]??0)<ART_MASTERY?<small>{pick(locale,`熟練度${ART_MASTERY}で「${MASTERY_ARTS[job].ja}」を解放`,`Mastery ${ART_MASTERY} unlocks ${MASTERY_ARTS[job].en}`)}</small>:<>
            <small>{pick(locale,"標準技と入れ替えます。技が3つになったり能力が上がったりすることはありません。","Replaces one standard skill. No extra skill slot or stat boost.")}</small>
            <div className="wardrobe-colors">
              <button type="button" aria-pressed={!chosenArts[job]} onClick={()=>setChosenArts(current=>({...current,[job]:undefined}))}><span>{standardSkillName(locale,job,MASTERY_ARTS[job].slot)} · MP {skillCost({job},MASTERY_ARTS[job].slot)}<small>{pick(locale,...SKILL_EFFECTS[job][MASTERY_ARTS[job].slot])}</small></span></button>
              <button type="button" aria-pressed={Boolean(chosenArts[job])} onClick={()=>setChosenArts(current=>({...current,[job]:MASTERY_ARTS[job].id}))}><span>{MASTERY_ARTS[job][locale]} · MP {MASTERY_ARTS[job].cost}<small>{MASTERY_ARTS[job].detail[locale==="ja"?0:1]}</small></span></button>
            </div>
          </>}
        </fieldset>
        <fieldset className="hero-wardrobe"><legend>{pick(locale,"探索者の色","Explorer colors")}</legend><div className="wardrobe-colors">{HERO_COLORS.map(tone=>{const available=unlockedHeroColor(tone,meta.mastery[job]??0,meta.cleared),hint=available?null:tone.requiresClear?pick(locale,"100階のボス撃破で解放","Defeat the Floor 100 boss"):pick(locale,`熟練度 ${tone.mastery} で解放`,`Requires mastery ${tone.mastery}`);return <button key={tone.id} type="button" aria-pressed={explorerTone.id===tone.id} disabled={!available} onClick={()=>setMeta(current=>({...current,heroColors:{...current.heroColors,[job]:tone.id}}))}><i style={{background:tone.swatch}} aria-hidden="true"/><span>{pick(locale,tone.ja,tone.en)}{hint&&<small>{hint}</small>}</span></button>;})}</div></fieldset><small className="meta-note">{pick(locale,`称号：${titleFor(meta.mastery[job]??0)} ／ 熟練度 ${meta.mastery[job]??0}`,`Title: ${["Rookie Explorer","Mine Adept","Depth Regular","Beyond the Vistas"][(meta.mastery[job]??0)>=30?3:(meta.mastery[job]??0)>=15?2:(meta.mastery[job]??0)>=5?1:0]} / Mastery ${meta.mastery[job]??0}`)}</small>{meta.grave&&<small className="grave-note">{pick(locale,`墓標：地下${meta.grave.floor}階に遺品が残されている`,`Grave: lost gear remains on Floor ${meta.grave.floor}`)}</small>}<button className="primary start" onClick={start}>{translate(locale,"start.descend")}</button></details>{availableDescentFloor>1&&<label className="descent-checkpoint">{pick(locale,"奈落降下の着地点","Abyss Descent landing")}<select value={descentLanding} onChange={event=>setDescentChoice(Number(event.target.value))}>{descentCheckpointOptions(availableDescentFloor).map(floor=><option key={floor} value={floor}>{pick(locale,`地下${floor}階`,`Floor ${floor}`)}</option>)}</select></label>}{availableDescentFloor>1&&<button className="direct-checkpoint" disabled={!canBeginDescent} onClick={beginDirect}>{pick(locale,`安全地点・地下${descentLanding}階へ直行（別ルート）`,`Go directly to Floor ${descentLanding} (separate route)`)}</button>}<button className="descent-entry" disabled={!canBeginDescent} onClick={()=>beginDescent()}><span>{pick(locale,"奈落降下","Abyss Descent")}</span><small>{availableDescentFloor===1?pick(locale,"階層主を倒すと開く","Defeat a boss to unlock"):!meta.unlocked.includes(job)?pick(locale,"通常で解放済みの職業を選択","Choose a normally unlocked job"):pick(locale,`風喰い傘で地下${descentLanding}階へ`,`Glide to Floor ${descentLanding}`)}</small></button><small className="descent-note">{availableDescentFloor===1?pick(locale,"最初の階層主を倒すと、短い降下ゲームで安全地点まで戻れるようになります。","Defeat your first boss to unlock a short descent game back to a safe depth."):pick(locale,"障害物を避けて成功すると、貸与装備で安全地点から再開できます。降下ルートの結果は総合ランキングに載りません。","Clear the obstacle course to resume from a safe depth with loaned gear. Descent-route runs are excluded from the global ranking.")}</small>{publicSite&&<button className="ranking-entry" onClick={openRanking}>{translate(locale,"start.ranking")}</button>}<button className="test-entry" onClick={()=>setShowTestRecord(true)}>{translate(locale,"start.testRecord")}</button><button className="test-mode-entry" aria-label={pick(locale,"テストモードを開く","Open test mode")} title={pick(locale,"テストモード","Test mode")} aria-expanded={testGate} onClick={()=>setTestGate(!testGate)}>T</button>{testGate&&<div className="test-gate"><label>{pick(locale,"パスワード","Password")}<input type="password" value={testPassword} onChange={e=>setTestPassword(e.target.value)} placeholder={pick(locale,"開発用","Developer")}/></label>{testPassword==="HYAKKEI100"&&<label className="test-art-option"><input type="checkbox" checked={testArt} onChange={event=>setTestArt(event.target.checked)}/>{pick(locale,`熟練技「${MASTERY_ARTS[job].ja}」を試す`,`Practice ${MASTERY_ARTS[job].en}`)}</label>}<label>{pick(locale,"開始階","Start floor")}<input type="number" min="1" max="100" value={testFloor} onChange={e=>setTestFloor(Number(e.target.value))}/></label><button className="primary" onClick={startTest}>{pick(locale,"最強状態で開始","Start Overpowered")}</button><button onClick={startTestNormal}>{pick(locale,"初期状態で開始","Start at Level 1")}</button><small>{testPassword&&testPassword!=="HYAKKEI100"?pick(locale,"パスワードが違います","Incorrect password"):pick(locale,"階層ジャンプ、全職業、最強状態、初期状態テストが有効になります","Enables all jobs, max power, and Level 1 test")}</small></div>}</div>
    </section>:paused?<section className="quick-start resume-panel">
      <p>{pick(locale,`地下${run.floor}階・${run.name}の冒険`,`${run.name} · Floor ${run.floor}`)}</p>
      <button className="primary" onClick={()=>{if(sound.music||sound.effects)void unlockAudio();setPaused(false);}}>{pick(locale,"続きから","Continue")}</button>
      <button onClick={()=>setConfirmAbandon(true)}>{pick(locale,"冒険を諦める","Abandon Run")}</button>
    </section>:<>
      <section className="game-layout"><div className="game-card"><div className="floor-head"><span>{pick(locale,"地下","Floor")} <b>{run.floor}</b>{locale==="ja"&&" 階"}</span><span className="depth-region"><b>{depthTheme.mark} {depthTheme.name}</b><small>{jobText(locale,run.job,"name")}・{run.name}</small></span><span>{pick(locale,"得点","Score")} {score(run).toLocaleString()}</span></div>
        <div className="explore-vitals">
          <b>HP {run.hp}/{s?.maxHp}</b><b>MP {run.mp}/{s?.maxMp}</b>
          <b>{pick(locale,"回復薬","Potions")} {run.potions}/3</b>
        </div>
        {frame&&<div className={`map depth-map ${run.intro?"intro-map":""}`} role="grid" tabIndex={0}
          style={{gridTemplateColumns:`repeat(${frame.width},minmax(0,1fr))`,aspectRatio:`${frame.width}/${frame.height}`}}
          aria-label={pick(locale,`地下${run.floor}階・${depthTheme.name}の地図`,`Map of Floor ${run.floor}, ${depthTheme.name}`)}>
          {run.map.slice(frame.top,frame.top+frame.height).map((row,rowIndex)=>{const y=frame.top+rowIndex;return <div className="map-row" role="row" key={y}>{row.slice(frame.left,frame.left+frame.width).map((tile,colIndex)=>{
            const x=frame.left+colIndex;
            const visible=run.seen[y][x];
            const enemy=run.enemies.find(e=>e.x===x&&e.y===y);
            const player=run.player.x===x&&run.player.y===y;
            const landmark=run.landmark?.x===x&&run.landmark.y===y?regionalLayoutForFloor(run.floor):null;
            const opened=run.opened.includes(y*W+x);
            const tileName=tile==="#"?"wall":tile===">"?"stairs":tile==="$"?"chest":tile==="S"?"shop":"floor";
            const omen=(x*7+y*11+run.floor*3)%29;
            const tappable=visible&&tile!=="#";
            const tileLabel=!visible?undefined:player?pick(locale,"現在地","Your position"):enemy?(enemy.boss?pick(locale,"階層主","Boss"):pick(locale,"魔物","Monster")):tile===">"?pick(locale,"下り階段","Downstairs"):tile==="$"?(opened?pick(locale,"開いた宝箱","Open chest"):pick(locale,"宝箱","Treasure chest")):tile==="S"?pick(locale,"商店","Shop"):landmark?pick(locale,landmark.name,landmark.en):tile==="#"?pick(locale,"壁","Wall"):pick(locale,"通路","Passage");
            const danger=visible&&!player&&visibleBattleRisk(run,{x,y});
            const labelSuffix=danger?pick(locale,"・戦闘注意"," · Combat risk"):"";
            return <div key={`${x}-${y}`} className={`tile t-${tileName} ${visible?"seen":"hidden"} ${tappable?"tap-target":""} omen-${omen%4} ${visible&&landmark?"landmark-tile":""} ${danger?"map-danger":""}`} role="gridcell" tabIndex={-1} aria-label={tileLabel&&pick(locale,`${tileLabel}：${x+1}列 ${y+1}行${labelSuffix}`,`${tileLabel}: column ${x+1}, row ${y+1}${labelSuffix}`)} onClick={tappable?()=>moveToTap(x,y):undefined} onKeyDown={event=>{if(tappable&&(event.key==="Enter"||event.key===" ")){event.preventDefault();moveToTap(x,y);}}}>
              {visible&&(player?<span className="pixel-player" aria-hidden="true"><i/><i/><i/><i/><i/></span>:enemy?<span className={`map-monster variant-${enemy.boss?3:(Number(monsterForBattle(enemy.kind,run.floor).id.slice(1))-1)%4} ${enemy.boss?"map-boss":""}`} aria-hidden="true"><MonsterSprite body={baseIndexForKind(enemy.kind,run.floor)} floor={run.floor} boss={enemy.boss}/></span>:tile===">"?<span className="stairs-mark">▼</span>:tile==="$"&&!opened?<span className="chest-mark" aria-hidden="true"><i/><i/><i/></span>:tile==="S"?<span className="merchant-mark">{pick(locale,"商","$")}</span>:landmark?<span className="landmark-glyph" aria-hidden="true">{depthTheme.mark}</span>:tile==="."&&omen===0?<span className="depth-ornament primary-ornament" aria-hidden="true">{depthTheme.ornaments[0]}</span>:tile==="."&&omen===7?<span className="depth-ornament secondary-ornament" aria-hidden="true">{depthTheme.ornaments[1]}</span>:"")}
            </div>;
          })}</div>;})}
        </div>}
        <div className="map-key" aria-label={pick(locale,"地図の凡例","Map legend")}><span>□ {pick(locale,"宝箱","Chest")}</span><span>▼ {pick(locale,"階段","Stairs")}</span>{run.floor%3===0&&<span>◈ {pick(locale,"商店","Shop")}</span>}<span className="map-risk-key">! {pick(locale,"戦闘注意","Combat risk")}</span></div>
        {introMessage&&<p className="intro-map-tip">{introMessage}</p>}
        <div className="message" role={run.phase==="explore"?"status":undefined}><i aria-hidden="true">◆</i><p>{runMessage}</p></div>
        <div className="dpad"><button aria-label={pick(locale,"上へ","Up")} onClick={()=>{cancelTapMove();move(0,-1)}}>▲</button><button aria-label={pick(locale,"左へ","Left")} onClick={()=>{cancelTapMove();move(-1,0)}}>◀</button><button aria-label={pick(locale,"下へ","Down")} onClick={()=>{cancelTapMove();move(0,1)}}>▼</button><button aria-label={pick(locale,"右へ","Right")} onClick={()=>{cancelTapMove();move(1,0)}}>▶</button></div>
        {run.phase==="explore"&&guidePanel}
      </div><aside className="status"><h2>{JOBS[run.job].mark} {jobText(locale,run.job,"name")}</h2><div className="meters"><GemGauge kind="hp" value={run.hp} max={s?.maxHp||1}/><GemGauge kind="mp" value={run.mp} max={s?.maxMp||1}/></div><StatusBadges statuses={run.statuses} locale={locale}/><div className="numbers"><span>LV <b>{run.level}</b></span><span>EXP <b>{run.exp}/{run.level*12}</b></span><span>{pick(locale,"攻撃","ATK")} <b>{s?.atk}</b></span><span>{pick(locale,"守備","DEF")} <b>{s?.def}</b></span><span>{pick(locale,"金貨","Gold")} <b>{run.gold}G</b></span><span>{pick(locale,"薬","Potions")} <b>{run.potions}/3</b></span></div><h3>{pick(locale,"道具袋","Item Pouch")} {run.testMode?"TEST":`${supplyCount(run.supplies)}/${SUPPLY_LIMIT}`}</h3><div className="supply-summary">{SUPPLY_IDS.filter(id=>(run.supplies[id]??0)>0).map(id=><span key={id}>{displaySupplyName(locale,id)} ×{run.supplies[id]}<button aria-label={pick(locale,`${supplyName(id)}を捨てる`,`Discard ${displaySupplyName(locale,id)}`)} onClick={()=>discardSupply(id)}>×</button></span>)}{!supplyCount(run.supplies)&&<small>{pick(locale,"空っぽ","Empty")}</small>}</div><h3>{pick(locale,"装備","Equipment")}</h3>{(["weapon","armor","accessory"] as GearKind[]).map(k=>{const item=run.equipment[k];return <p className="equip" key={k}><span>{k==="weapon"?pick(locale,"武器","Weapon"):k==="armor"?pick(locale,"防具","Armor"):pick(locale,"装飾","Accessory")}</span><b>{item?displayGearName(locale,item):translate(locale,"common.none")}</b>{item&&<small>{item.loaned?pick(locale,`貸与品・${displayGearEffect(locale,item)}`,`Loaned · ${displayGearEffect(locale,item)}`):displayGearEffect(locale,item)}</small>}</p>})}<h3>{pick(locale,"持ち物","Inventory")} {run.inventory.length}/8</h3><div className="bag">{run.inventory.length?run.inventory.map(i=><div key={i.uid}><span>{displayGearName(locale,i)}<small>{displayGearEffect(locale,i)}<br/>{pick(locale,"装備中と比較：","Vs equipped: ")}{displayGearDelta(locale,i,run.equipment[i.kind])}</small></span><button onClick={()=>equip(i.uid)}>{pick(locale,"装備","Equip")}</button>{run.phase==="shop"&&<button onClick={()=>sell(i.uid)}>{pick(locale,"売る","Sell")}</button>}<button className="discard" onClick={()=>discard(i.uid)}>{pick(locale,"捨てる","Discard")}</button></div>):<small>{pick(locale,"何も持っていない","Nothing carried")}</small>}</div><div className="run-management">
        <button onClick={()=>{
          cancelTapMove();
          const error=saveRecoverable(localStorage,RUN_KEY,RUN_BACKUP_KEY,run,normalizeRun);
          if(error){setRecoveryNotice(error);return;}
          setPaused(true);
        }}>{pick(locale,"保存してタイトルへ","Save and Exit to Title")}</button>
        <button className="abandon" onClick={()=>{cancelTapMove();setConfirmAbandon(true);}}>{pick(locale,"冒険を諦める","Abandon Run")}</button>
      </div></aside></section>
      {run.phase==="battle"&&run.battle&&<div className="overlay battle-overlay"><div className="modal battle" role="dialog" aria-modal="true" aria-labelledby="battle-enemy-name"><div className="battle-depth"><b>{depthTheme.mark} {depthTheme.name}</b><small>{pick(locale,"地下","Floor")} {run.floor}</small></div><div className="stalactites" aria-hidden="true"/><span className="modal-kicker">ENCOUNTER</span><div className={`battle-player-hud ${enemySlash?"enemy-hit":""}`}><div className="portrait"><span className="pixel-player"><i/><i/><i/><i/><i/></span></div><div className="battle-player-vitals"><strong>{run.name} <small>LV {run.level}・{jobText(locale,run.job,"name")}</small></strong><GemGauge kind="hp" value={shownPlayerHp??run.hp} max={s?.maxHp||1}/><GemGauge kind="mp" value={run.mp} max={s?.maxMp||1}/><StatusBadges statuses={run.statuses} locale={locale}/></div></div><div className={`monster pose-${run.battle.intent} variant-${(Number(run.battle.catalogId.slice(1))-1)%4} ${run.battle.boss?"king":""}`} aria-hidden="true"><MonsterSprite body={baseIndexForKind(run.battle.kind,run.floor)} floor={run.floor} boss={run.battle.boss}/></div><h2 id="battle-enemy-name">{localizedBattleName(locale,monsterRecordFor(run.battle.catalogId),run.floor,run.battle.boss,run.battle.graveEater)}</h2>{run.battle.boss&&run.floor===100&&<span className="boss-stage">{run.battle.phaseStartTurn===undefined?pick(locale,"第一形態","Phase I"):pick(locale,"第二形態：砕けた王冠","Phase II: Shattered Crown")}</span>}{battleTelegraph&&<div className="enemy-tactic"><span>{pick(locale,"固有の兆候","Tactical Tell")}</span><b>{battleTelegraph}</b>{run.battle.boss&&battleBossTactic?<small>{battleHint}　{pick(locale,"弱点：","Weak: ")}{battleBossTactic.weakness} / {pick(locale,"耐性：","Resists: ")}{battleBossTactic.resistance}</small>:battleKills>=3?<small>{pick(locale,"攻略：","Tactic: ")}{battleHint}</small>:battleKills>=1&&battleRecord?<small>{pick(locale,"弱点：","Weak: ")}{battleRecord.weakness} / {pick(locale,"耐性：","Resists: ")}{battleRecord.resistance}</small>:<small>{pick(locale,"討伐すると弱点を記録","Defeat it to reveal affinities")}</small>}</div>}<div className={`enemy-intent intent-${run.battle.intent}`}><small>{translate(locale,"battle.enemyNext")}</small><b>{forecast?.ailment?statusCopy(locale,forecast.ailment).name:intentCopy(locale,run.battle.intent).label}</b>
        <div className="forecast-values">{forecast?.hit[1]?<>
          <span>{pick(locale,"被害","Damage")} <strong>{rangeText(forecast.hit)}</strong></span>
          <span>{pick(locale,"防御で","Guard")} <strong>{rangeText(forecast.guarded)}</strong></span>
        </>:<span>{intentCopy(locale,run.battle.intent).detail}</span>}
        {forecast?.ongoing? <span>{pick(locale,"継続ダメージ","Ongoing damage")} <strong>{forecast.ongoing}</strong></span>:null}
        {forecast?.guardCounter? <span>{pick(locale,"防御で反撃","Guard counter")} <strong>{forecast.guardCounter}</strong></span>:null}
        {forecast?.guardFocus?<span className={forecast.finalFocusWindow?"final-focus":undefined}>{forecast.finalFocusWindow?pick(locale,"溜めの隙：防御で","Opening: Guard restores"):pick(locale,"防御で","Guard restores")} <strong>MP +{forecast.guardFocus}</strong></span>:null}
        </div></div><div className="enemy-label"><span>{pick(locale,"敵 HP","Enemy HP")}</span><b>{shownEnemyHp??run.battle.hp} / {run.battle.maxHp}</b></div><div className="enemy-hp"><i style={{width:`${(shownEnemyHp??run.battle.hp)/run.battle.maxHp*100}%`}}/></div>
        <div className="battle-actions"><button onClick={()=>battleAction("attack")}><span>{translate(locale,"battle.attack")}</span><small>{weaponLabel(locale,run.equipment.weapon)}</small></button><button className="guard-action" onClick={()=>battleAction("guard")}>{translate(locale,"battle.guard")}</button><button className={potionPreview?.kind==="use"&&potionPreview.danger!=="safe"?"potion-risk":potionPreview?.kind==="full"||!run.potions?"unavailable":""} aria-describedby={potionPreview?.kind==="use"?"battle-potion-forecast":undefined} onClick={()=>battleAction("potion")}><span>{translate(locale,"battle.potion")} ×{run.potions}</span>{!run.potions?<small>{translate(locale,"battle.noItem")}</small>:potionPreview?.kind==="full"?<small>{pick(locale,"全快","Full HP")}</small>:null}</button></div>
        <div className="battle-actions secondary-actions battle-skills" role="group" aria-label={pick(locale,"職業技","Class skills")}>{([0,1] as const).map(which=>{
          const cost=skillCost(run,which),hint=skillReadout(locale,run,which,(rawBattleBossTactic?.trait??battleRecord?.trait)==="magicMirror");
          return <button key={which} disabled={run.mp<cost} className={hint.warn?"spell-warning":""} onClick={()=>battleAction(which===0?"skill1":"skill2")}><span>{skillName(locale,run,which)} · MP {cost}</span><small>{run.mp<cost?pick(locale,"MP不足","Not enough MP"):hint.text}</small></button>;
        })}</div>
        <PotionReadout preview={potionPreview} locale={locale}/>
        <p className="battle-live-log" role="status">{runMessage}</p>
        <BattlePouch run={run} locale={locale} open={showBattleItems} onToggle={()=>{if(canBattleInput())setShowBattleItems(current=>!current);}} onUse={useSupply}/>
        {guidePanel}
        <details className="battle-options">
          <summary>{pick(locale,"爆裂石・逃げる","Blast Stones and escape")}</summary>
          {(rawBattleBossTactic?.trait??battleRecord?.trait)==="magicMirror"&&<p>{pick(locale,"この敵は属性魔法を反射する。攻撃か爆裂石が有効。","This foe reflects elemental magic. Use attacks or Blast Stones.")}</p>}
          {(rawBattleBossTactic?.trait??battleRecord?.trait)==="fireAbsorb"&&<p>{pick(locale,"この敵は炎を吸収して回復する。","This foe heals when hit with fire.")}</p>}
          <div className="battle-actions secondary-actions"><button className={`bomb-action ${run.bombs?"":"unavailable"}`} title={run.bombs?undefined:pick(locale,"爆裂石を持っていません","No Blast Stones left")} onClick={()=>battleAction("bomb")}><span>{translate(locale,"battle.bomb")} ×{run.bombs}</span>{!run.bombs&&<small>{translate(locale,"battle.noItem")}</small>}</button><button className={run.battle.boss?"unavailable":""} title={run.battle.boss?pick(locale,"階層主からは逃げられません","Cannot flee from a boss"):undefined} onClick={()=>battleAction("flee")}><span>{translate(locale,"battle.flee")}</span>{run.battle.boss&&<small>{pick(locale,"階層主から逃走不可","Boss: no escape")}</small>}</button></div></details></div></div>}
      {run.phase==="shop"&&<div className="overlay"><div className="modal shop"><span className="modal-kicker">SAFE ROOM</span><h2>{pick(locale,"坑道商人","Tunnel Merchant")}</h2><p>{pick(locale,"「金貨は命より軽い。使えるうちに使いな」","“Gold weighs less than life. Spend it while you can.”")}</p><div className="shop-message">◆ {runMessage}</div><p className="regional-stock">{pick(locale,`${depthTheme.name}の名物：${offers[0]?displayGearName(locale,offers[0]):""}`,`${depthTheme.name} specialty: ${offers[0]?displayGearName(locale,offers[0]):""}`)}</p><div className="wares">{offers.map(i=>{const blocked=shopBlocked(i);return <button key={i.id} disabled={blocked} title={blocked?pick(locale,"持ち物がいっぱいです。装備を捨てるか売ると購入できます。","Inventory full. Discard or sell gear before buying."):undefined} onClick={()=>setPendingPurchase(i)}><span>{displayGearName(locale,i)}<small>{blocked?pick(locale,"持ち物がいっぱい","Inventory full"):`${displayGearEffect(locale,i)} / ${pick(locale,"比較：","Compare: ")}${displayGearDelta(locale,i,run.equipment[i.kind])}`}</small></span><b>{i.price}G</b></button>;})}<button disabled={!run.shopPotionAvailable||run.potions>=3} onClick={()=>setPendingPurchase("potion")}><span>{translate(locale,"battle.potion")}<small>{!run.shopPotionAvailable?pick(locale,"売り切れ","Sold out"):run.potions>=3?pick(locale,"所持上限 3/3","Limit 3/3"):pick(locale,`所持 ${run.potions}/3・在庫1`,`Held ${run.potions}/3 · Stock 1`)}</small></span><b>{potionPrice}G</b></button></div>{run.inventory.length>0&&<details className="shop-inventory">
        <summary>{pick(locale,"持ち物を売る","Sell from inventory")} · {run.inventory.length}/8</summary>
        <ul>{run.inventory.map(item=><li key={item.uid}>
          <span>{displayGearName(locale,item)} <small>{displayGearDelta(locale,item,run.equipment[item.kind])}</small></span>
          <button disabled={item.loaned} onClick={()=>sell(item.uid)}>{pick(locale,"売る","Sell")} {Math.floor(item.price/2)}G</button>
        </li>)}</ul>
      </details>}{pendingPurchase&&<div className="purchase-confirm"><strong>{pick(locale,`${pendingPurchase==="potion"?"回復薬":pendingPurchase.name}を買いますか？`,`Buy ${pendingPurchase==="potion"?"Potion":displayGearName(locale,pendingPurchase)}?`)}</strong><small>{pendingPurchase==="potion"?pick(locale,"最大HPの45%（最低18HP）回復。戦闘中に使うと反撃を受けます。","Restores 45% max HP (at least 18). The enemy still acts when used in battle."):<>{displayGearEffect(locale,pendingPurchase)}<br/>{pick(locale,"現在装備と比較：","Vs equipped: ")}{displayGearDelta(locale,pendingPurchase,run.equipment[pendingPurchase.kind])}<br/>{pick(locale,"購入後、すぐに装備します。今の装備は持ち物へ移ります。","Equipped immediately. Current gear moves to inventory.")}</>}</small><div><button className="primary" onClick={purchase}>{pick(locale,"はい・買う","Buy")}</button><button onClick={()=>setPendingPurchase(null)}>{pick(locale,"いいえ","Cancel")}</button></div></div>}<button className="primary" onClick={()=>{setPendingPurchase(null);setRun(g=>g?{...g,phase:"explore",message:"買い物を終え、暗闇へ戻った。"}:g)}}>{pick(locale,"探索へ戻る","Return to Exploration")}</button></div></div>}
      {run.phase==="bossChoice"&&<div className="overlay"><div className="modal choice milestone-choice"><span className="modal-kicker">MILESTONE</span><h2>{pick(locale,"帰還の碑","Stone of Return")}</h2><p>{pick(locale,"ここまでの記録を刻み、地上へ帰ることができる。","You may record this run and return to the surface.")}<br/>{pick(locale,"その先にも、階段は続いている。","The stairs continue deeper.")}</p><button className="primary continue-descent" onClick={()=>{setConfirmReturn(false);setRun(g=>g?enterFloor(g,g.floor+1):g)}}>{pick(locale,"さらに深く潜る","Continue Deeper")}</button>{!confirmReturn?<button className="return-request" onClick={()=>setConfirmReturn(true)}>{pick(locale,"地上へ帰還する（確認）","Return to Surface (Confirm)")}</button>:<div className="return-confirm" role="alert"><b>{pick(locale,"本当に冒険を終えて帰還しますか？","End this run and return to the surface?")}</b><small>{pick(locale,"この冒険を終了し、今回の結果を表示します。","This ends the run and takes you to the results.")}</small><div><button className="danger-confirm" onClick={()=>finish("return")}>{pick(locale,"帰還を確定する","Confirm Return")}</button><button onClick={()=>setConfirmReturn(false)}>{pick(locale,"潜行を続ける","Keep Exploring")}</button></div></div>}</div></div>}
      {run.phase==="relicChoice"&&<div className="overlay"><div className="modal choice relic-choice"><span className="modal-kicker">BOSS RELIC</span><h2>{pick(locale,"遺物を選ぶ","Choose a Relic")}</h2><p>{pick(locale,"階層主の残した加護。今回の冒険だけ、深層へ力を貸す。","A boss's lingering blessing, active only for this run.")}</p><div className="relic-offers">{relicOffers(run).map(item=>{const copy=localizedItem(locale,item);return <button key={item.id} onClick={()=>setRun(g=>g?{...g,relics:g.relics.includes(item.id)?g.relics:[...g.relics,item.id],phase:"bossChoice",message:`遺物「${item.name}」を得た。${relicDescription[item.id]}`} :g)}><b>◆ {copy.name}</b><small>{copy.effect}</small></button>})}{!relicOffers(run).length&&<button onClick={()=>setRun({...run,phase:"bossChoice"})}>{pick(locale,"すべての遺物を所持・先へ進む","All relics collected · Continue")}</button>}</div></div></div>}
      {run.phase==="recoveryChoice"&&<div className="overlay"><div className="modal choice relic-choice" role="dialog" aria-modal="true" aria-label={pick(locale,"遺品を1つ回収","Recover one lost item")}><h2>{pick(locale,"遺品を1つ回収","Recover One Lost Item")}</h2><p>{pick(locale,"装備か消耗品から1つだけ選べます。上限の場合は先に空きを作ってください。","Choose one piece of gear or one consumable. If full, make room first.")}</p><div className="relic-offers">{run.recovery.map(item=><button key={item.uid} disabled={run.inventory.length>=8} onClick={()=>settleGrave({gearUid:item.uid})}>{displayGearName(locale,item)}{run.inventory.length>=8&&<small>{pick(locale,"持ち物が満杯","Inventory full")}</small>}</button>)}{(run.recoverySupplies??[]).map(item=>{const full=item.id==="c1"?run.potions>=3:item.id==="c3"?run.bombs>=2:supplyCount(run.supplies)>=SUPPLY_LIMIT;return <button key={item.id} disabled={full} onClick={()=>settleGrave({supplyId:item.id})}>{item.id==="c1"?pick(locale,"回復薬","Potion"):item.id==="c3"?pick(locale,"爆裂石","Blast Stone"):displaySupplyName(locale,item.id)}{full&&<small>{pick(locale,"所持上限","Capacity full")}</small>}</button>;})}</div>{run.inventory.length>=8&&run.recovery.length>0&&<div><p>{pick(locale,"装備の空きを作る","Make room for gear")}</p>{run.inventory.map(item=><button key={item.uid} onClick={()=>discard(item.uid)}>{displayGearName(locale,item)} · {pick(locale,"捨てる","Discard")}</button>)}</div>}<div className="recovery-full">{run.potions>=3&&run.recoverySupplies?.some(item=>item.id==="c1")&&<button onClick={()=>setRun(current=>current?{...current,potions:current.potions-1}:current)}>{pick(locale,"回復薬を1個捨てる","Discard one Potion")}</button>}{run.bombs>=2&&run.recoverySupplies?.some(item=>item.id==="c3")&&<button onClick={()=>setRun(current=>current?{...current,bombs:current.bombs-1}:current)}>{pick(locale,"爆裂石を1個捨てる","Discard one Blast Stone")}</button>}{supplyCount(run.supplies)>=SUPPLY_LIMIT&&run.recoverySupplies?.some(item=>item.id!=="c1"&&item.id!=="c3")&&SUPPLY_IDS.filter(id=>(run.supplies[id]??0)>0).map(id=><button key={id} onClick={()=>discardSupply(id)}>{displaySupplyName(locale,id)} · {pick(locale,"1個捨てる","Discard one")}</button>)}</div><button onClick={()=>{if(window.confirm(pick(locale,"遺品をすべて諦めますか？","Leave all lost items behind?")))settleGrave({abandon:true});}}>{pick(locale,"回収せず進む","Leave without recovering")}</button></div></div>}
      {run.phase==="ending"&&<div className="overlay"><div className="modal choice ending"><span className="modal-kicker">THE HUNDREDTH VISTA</span><h2>{pick(locale,"地下百景、踏破","The Hundred Vistas Conquered")}</h2><p>{pick(locale,"百の景色は静まり、あなたの足音だけが地上へ続く。","The hundred vistas fall silent. Only your footsteps climb toward the surface.")}<br/>{pick(locale,"失った者たちの灯が、帰り道を照らしている。","The lights of the lost illuminate your way home.")}</p>{run.relics.includes("r10")&&<p>{pick(locale,"遺物「百景の鍵」を手に入れた。","Obtained the Hundred-Vista Key.")}</p>}<strong>{run.testMode?pick(locale,"テストのため踏破報酬は保存されません。","Test run: clear rewards are not saved."):pick(locale,`帰還すると称号「${FINAL_TITLE.ja}」と色「奈落王の金」を記録。`,`Return to record the ${FINAL_TITLE.en} title and Abyss Gold color.`)}</strong><button className="primary" onClick={()=>finish("clear")}>{pick(locale,"地上へ帰る","Return to the Surface")}</button></div></div>}
    </>}
    <footer>{pick(locale,"操作：タップ・クリック / 矢印キー / WASD / 画面の十字キー　・　戦闘：1 攻撃 / 2 防御 / 3・4 技 / 5・I 道具 / Q 薬 / E 爆裂石 / R 逃走　・　冒険中は自動保存","Move: tap/click / arrows / WASD / pad · Battle: 1 Attack / 2 Guard / 3–4 Skills / 5 or I Items / Q Potion / E Blast Stone / R Flee · Auto-save enabled")}　<button onClick={()=>setShowBestiary(true)}>{pick(locale,"モンスター","Monsters")} {MONSTER_CATALOG.filter(monster=>Object.prototype.hasOwnProperty.call(meta.bestiary,monster.id)).length}/100</button><button onClick={()=>setShowItemList(true)}>{pick(locale,"アイテム","Items")} 100</button><button onClick={resetGuides}>{pick(locale,"案内をもう一度","Replay Guide")}</button>{run?.testMode&&<><button onClick={()=>jumpTestFloor(run.floor,true)}>TEST: {pick(locale,"最強化","MAX POWER")}</button><button onClick={()=>{const value=window.prompt(pick(locale,"移動先の階層（1〜100）","Destination floor (1–100)"),String(run.floor));if(value!==null)jumpTestFloor(Number(value));}}>TEST: {pick(locale,"階層ジャンプ","FLOOR JUMP")}</button></>}{publicSite&&<small className="analytics-note">{pick(locale,"匿名のアクセス集計を使用しています","Anonymous web analytics enabled")}</small>}</footer>
    {run&&!paused&&atIntroExit(run)&&<div className="overlay">
      <section className="modal choice" role="dialog" aria-modal="true" aria-labelledby="intro-complete">
        <h2 id="intro-complete">{pick(locale,"地下3階、突破！","Floor 3 cleared!")}</h2>
        <p>{pick(locale,"武器を一つ選び、次の探索へ進もう。","Choose one weapon for the next leg of your descent.")}</p>
        {firstDescentRewards().map(item=><button key={item.id} disabled={Boolean(run.equipment[item.kind]&&run.inventory.length>=8)} onClick={()=>chooseIntroReward(item)}>
          <b>{displayGearName(locale,item)}</b><span className="intro-reward-effect">{displayGearEffect(locale,item)}</span>
        </button>)}
        <button onClick={()=>chooseIntroReward()}>{pick(locale,"受け取らずに進む","Continue without a reward")}</button>
      </section>
    </div>}
    {confirmAbandon&&<div className="overlay abandon-overlay">
      <section className="modal choice" role="dialog" aria-modal="true" aria-labelledby="abandon-heading">
        <h2 id="abandon-heading">{pick(locale,"この冒険を終了しますか？","End this run?")}</h2>
        <p>{pick(locale,"現在の階・装備・持ち物は失われます。","The current floor, equipment, and inventory will be lost.")}</p>
        <button className="primary" onClick={()=>setConfirmAbandon(false)}>{pick(locale,"キャンセル","Cancel")}</button>
        <button className="danger-confirm" onClick={()=>finish("abandon")}>{pick(locale,"終了する","End Run")}</button>
      </section>
    </div>}
    {showBestiary&&<Bestiary meta={meta} locale={locale} onClose={()=>setShowBestiary(false)}/>}
    {showItemList&&<ItemList meta={meta} locale={locale} onClose={()=>setShowItemList(false)}/>}
    {showUpdateHistory&&<div className="overlay"><div className="modal update-history"><button className="bestiary-close" onClick={()=>setShowUpdateHistory(false)}>{translate(locale,"common.close")}</button><span className="modal-kicker">CHRONICLE OF UPDATES</span><h2>{pick(locale,"更新履歴","Update History")}</h2><div>{UPDATE_NOTES.flatMap(note=>{const copy=locale==="ja"?note:note.en;if(!copy)return [];return <article key={`${note.date}-${note.title}`}><span>{note.date}</span><h3>{copy.title}</h3><p>{copy.summary}</p><ul>{copy.details.map(detail=><li key={detail}>{detail}</li>)}</ul></article>;})}</div></div></div>}
    {descent&&!run&&<DescentGame initial={descent} locale={locale} onClose={()=>setDescent(null)} onLand={landDescent} onSound={kind=>beep(kind==="hit"?90:880,.1,.025,kind==="hit"?"sawtooth":"triangle")}/>}
    {showRanking&&<div className="overlay"><div className="modal ranking-modal"><button className="bestiary-close" onClick={()=>setShowRanking(false)}>{translate(locale,"common.close")}</button><span className="modal-kicker">UNDERGROUND RECORDS</span><h2>{translate(locale,"start.ranking")}</h2><p>{pick(locale,"通常ルートの記録を、希望する人が公開できます。","You can choose to publish your completed standard-route result.")}</p>{result&&!result.testMode&&<RunResultCard result={result} meta={meta} locale={locale} compact onRetry={()=>{setShowRanking(false);start();}}/>} {result?.route==="normal"&&!result.testMode&&rankingAvailable()&&!rankingSubmitted&&
        <button className="primary" onClick={()=>void sendRanking()}>{pick(locale,`「${result.name}」の成績を公開する`,`Publish ${result.name}’s result`)}</button>}
      {rankingStatus&&<small className="ranking-status">{rankingStatus}</small>}{rankingEntries.length>0&&<ol className="ranking-list">{rankingEntries.map(entry=><li className={entry.highlighted?"ranking-current":""} key={entry.id}><b>{entry.rank}</b><span><strong>{entry.highlighted&&entry.rank>100?pick(locale,"今回の記録：","Your result: "):""}{entry.name}</strong><small>{jobText(locale,entry.job as JobKey,"name")} / {entry.floor}{pick(locale,"階","F")} / {entry.result==="clear"?pick(locale,"踏破","Clear"):entry.result==="return"?pick(locale,"帰還","Return"):entry.result==="abandon"?pick(locale,"中断","Abandon"):pick(locale,"死亡","Dead")}</small></span><em>{entry.score.toLocaleString()}<small>{pick(locale,"点"," pts")}</small></em></li>)}</ol>}{!rankingAvailable()&&<small className="ranking-note">{pick(locale,"公開準備中です。ゲーム内の記録や匿名テスト記録は外部送信されません。","Ranking service is not configured. Game saves and private playtest records are never sent.")}</small>}</div></div>}
    {showTestRecord&&<div className="overlay"><div className="modal test-record"><span className="modal-kicker">PRIVATE PLAYTEST RECORD</span><h2>{pick(locale,"匿名テスト記録","Private Playtest Record")}</h2><p>{pick(locale,"この記録はこの端末内だけに保存されています。名前・メール・位置情報は含まれず、自動送信もされません。","Stored only on this device. It contains no name, email, or location and is never sent automatically.")}</p><div className="test-metrics"><span>{pick(locale,"プレイ回数","Runs")} <b>{telemetry.runs}</b></span><span>{pick(locale,"最高到達","Best floor")} <b>{telemetry.maxFloor}F</b></span><span>{pick(locale,"利用日数","Active days")} <b>{telemetry.activeDays.length}</b></span><span>{pick(locale,"死亡","Deaths")} <b>{telemetry.outcomes.dead}</b></span><span>{pick(locale,"帰還","Returns")} <b>{telemetry.outcomes.return}</b></span><span>{pick(locale,"踏破","Clears")} <b>{telemetry.outcomes.clear}</b></span></div><div className="floor-metrics"><b>{pick(locale,"到達記録","Floor records")}</b>{[10,30,50,70,90,100].map(f=><small key={f}>{f}F: {telemetry.floorReached[String(f)]??0}</small>)}</div><button className="primary" onClick={copyTestRecord}>{copiedTestRecord?pick(locale,"コピーしました","Copied"):pick(locale,"匿名記録をコピー","Copy private record")}</button><small>{pick(locale,"コピーした内容を開発者へ送ると、難易度・職業別の到達率を確認できます。","Send the copied text to the developer to help compare difficulty and class performance.")}</small><button onClick={()=>setShowTestRecord(false)}>{translate(locale,"common.close")}</button></div></div>}
  </main>;
}

export default function Home(){return <GameErrorBoundary><Game/></GameErrorBoundary>;}
