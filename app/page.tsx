"use client";

import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BOSS_MONSTERS, BOSS_TACTICS, MONSTER_CATALOG, baseIndexForKind, damageMultiplierFor, encodedMonsterKind, monsterForBattle, monsterRecordFor, type DamageKind } from "./monsters";
import { ITEM_CATALOG, PASSIVE_LABELS, equipmentItems, itemById, type PassiveKey } from "./items";
import { startGameTheme, startOpeningTheme, defaultSound, normalizeSound, SOUND_KEY, type SoundSettings, type GameTheme } from "./music";
import { TELEMETRY_KEY, emptyTelemetry, normalizeTelemetry, recordFloor, recordRunEnd, recordRunStart, telemetryExport, touchTelemetry, type TestTelemetry } from "./telemetry";
import { RankingError, flushPendingRankings, loadRanking, rankingAvailable, rankingPlayerId, submitRankingReliably, type RankingEntry } from "./ranking";
import { finalizeRunViewState } from "./run-end";
import { UPDATE_NOTES } from "./updates";
import { clearRecoverable, loadRecoverable, saveRecoverable } from "./storage";
import { ONBOARDING_KEY, emptyGuideProgress, nextGuideStep, normalizeGuideProgress, type GuideProgress, type GuideStep } from "./onboarding";
import { LOCALE_STORAGE_KEY, QUEST_KEYS, detectLocale, normalizeQuestKey, translate, type Locale, type QuestKey, type TranslationKey } from "./i18n";
import { retreatEnemyAfterEscape } from "./escape";
import { ENEMY_IMPACT_DELAY_MS, PLAYER_IMPACT_DELAY_MS, battlePresentation, canIssueBattleCommand, type BattleCommand } from "./battle-presentation";
import { depthThemeForFloor } from "./depth-themes";
import { localizedBattleName, localizedBossTactic, localizedDepth, localizedItem, localizedMonster, passiveLabel, pick } from "./content-localization";
import { createDescent, descentLoanTier, descentStartingLevel, descentSupplyAward, descentTargetFloor, type DescentState } from "./descent";
import { englishGameNotice } from "./game-feedback";
import { createCheckpointRun } from "./run-factory";
import { updateMetaAfterRun, recoverGraveItem } from "./progression";
import { forecastEnemyTurn, resolveBattleAction, resolveEnemyTurn, resolveSupply, type BattleResolution } from "./battle-engine";
import { DescentGame } from "./descent-game";
import "./descent.css";
import { defaultMeta, normalizeMeta, normalizeRun } from "./game-save";

import type { JobKey, Phase, Point, Tile, GearKind, EnemyIntent, StatusKind, Status, SupplyId, BattleFx, Gear, OwnedGear, DungeonEnemy, BattleEnemy, RunRoute, Run, Meta, DeathCause, DeathDetail, FinishDetail, QuestProgress, Result } from "./game-types";
import { JOBS, gear, INTENTS, statusName, SKILL_COSTS, statusFor, statusDamage, statusText, supplyCount, supplyName, supplyUnavailableReason, passivePower, questTarget, stats, enemyFor, nextIntentFor, intentFor, generateFloor, reveal, openChest, questProgressFor, relicOffers, descentLoanedEquipment, atIntroExit, firstDescentRewards } from "./game-rules";

const RUN_KEY = "chika-hyakkei-run-v3";
const RUN_BACKUP_KEY = "chika-hyakkei-run-backup-v1";
const RUN_QUARANTINE_KEY = "chika-hyakkei-run-quarantine-v1";
const META_KEY = "chika-hyakkei-meta-v2";
const LEGACY_META_KEY = "chika-hyakkei-meta-v1";
const META_BACKUP_KEY = "chika-hyakkei-meta-backup-v1";
const META_QUARANTINE_KEY = "chika-hyakkei-meta-quarantine-v1";
const W = 13, H = 11;
const SFX_MAX_GAIN = .04;
const SUPPLY_IDS: SupplyId[] = ["c2","c4","c5","c6","c7","c8","c9","c10"];
const SUPPLY_LIMIT = 5;

const jobText=(locale:Locale,job:JobKey,field:"name"|"desc"|"skill1"|"skill2")=>translate(locale,`job.${job}.${field}` as TranslationKey);
const jobUnlockText=(locale:Locale,job:JobKey)=>job==="knight"?pick(locale,"10階ボスで解放","Unlock by defeating the Floor 10 boss"):job==="sage"?pick(locale,"20階到達で解放","Unlock by reaching Floor 20"):job==="samurai"?pick(locale,"50階到達で解放","Unlock by reaching Floor 50"):job==="alchemist"?pick(locale,"80階到達で解放","Unlock by reaching Floor 80"):pick(locale,"解放済み","Unlocked");
const questText=(locale:Locale,quest:QuestKey)=>translate(locale,`quest.${quest}` as TranslationKey);
const rangeText=([min,max]:readonly [number,number])=>min===max?String(min):`${min}–${max}`;

const WEAPONS = ["錆びた短剣","銅の剣","樫の杖","鉄の斧","銀の細剣","戦槌","火紋の杖","黒鋼の剣","月影の刃","竜骨の斧","星喰いの杖","奈落の大剣"];
const ARMORS = ["旅布の服","革の鎧","鎖かたびら","鉄の胸当て","銀糸の衣","石守の鎧","火鼠の外套","黒鋼の鎧","月白の法衣","竜鱗の鎧","星守の衣","奈落の鎧"];
const ACCESSORIES = ["木彫りの環","力の指輪","守り石","命の首飾り","魔力の輪","疾風の鈴","王家の印","深淵の瞳"];
const DEEP_FORGE_NAMES: Record<GearKind, string[]> = {
  weapon: ["鬼火の短剣","断層の剣","冥府の杖","黒曜の斧","星断ちの細剣","地獄鎚","熾天の杖","虚無の剣","月蝕の刃","竜滅の斧","天蓋の杖","終焉の大剣"],
  armor: ["炭衣","瘴気の革鎧","深潭の鎖帷子","黒曜の胸当て","夜織の衣","地殻の鎧","紅蓮の外套","冥鉄の鎧","月蝕の法衣","竜禍の鎧","天蓋の衣","終焉の鎧"],
  accessory: ["骨環","刃の指輪","墓守石","深命の首飾り","灼魂の輪","疾影の鈴","亡王の印","虚空の瞳"],
};

const nextRandom = (seed: number) => { const n = (seed * 1664525 + 1013904223) >>> 0; return [n / 4294967296, n] as const; };
const key = (p: Point) => `${p.x},${p.y}`;
const tapPath = (map: Tile[][], seen: boolean[][], start: Point, goal: Point) => {
  if (map[goal.y]?.[goal.x] === "#") return [] as Point[];
  const queue = [start], previous = new Map<string, Point | null>([[key(start), null]]);
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index];
    if (current.x === goal.x && current.y === goal.y) break;
    for (const delta of [{x:0,y:-1},{x:-1,y:0},{x:0,y:1},{x:1,y:0}]) {
      const next = {x:current.x+delta.x,y:current.y+delta.y}, id = key(next);
      if (previous.has(id) || map[next.y]?.[next.x] === "#" || !seen[next.y]?.[next.x]) continue;
      previous.set(id,current); queue.push(next);
    }
  }
  if (!previous.has(key(goal))) return [] as Point[];
  const path: Point[] = []; let current: Point | null = goal;
  while (current) { path.unshift(current); current = previous.get(key(current)) ?? null; }
  return path;
};

const STATUS_INFO: Record<StatusKind,{effect:string;cure:string}>={
  poison:{effect:"敵の攻撃時に3追加ダメージ",cure:"回復薬で解除"},
  bleed:{effect:"敵の攻撃時に4追加ダメージ",cure:"回復薬で解除"},
  curse:{effect:"受けるダメージが25%増加",cure:"回復薬で解除"},
  blind:{effect:"攻撃が外れることがある",cure:"回復薬で解除"},
  paralysis:{effect:"行動できないことがある",cure:"回復薬で解除"},
};

const passiveEffect=(item:Gear)=>{if(!item.passive)return"";const value=item.passiveValue??0;return{vampire:`吸血：与えた傷の${value}%を回復`,critical:`会心率 +${value}%`,guardCounter:`防御反撃：攻撃力${value}%`,mpFlow:`攻撃命中時 MP${value}回復`,statusResist:`状態耐性 ${value}%`,lastStand:`瀕死時の傷 +${value}%`}[item.passive];};
const gearEffect=(item:Gear)=>[item.atk?`攻撃 +${item.atk}`:"",item.def?`守備 +${item.def}`:"",item.hp?`最大HP +${item.hp}`:"",item.mp?`最大MP +${item.mp}`:"",passiveEffect(item)].filter(Boolean).join("・");
const gearDelta=(item:Gear,current:OwnedGear|null|undefined)=>{const parts=([["atk","攻"],["def","守"],["hp","HP"],["mp","MP"]] as const).flatMap(([key,label])=>{const delta=(item[key]??0)-(current?.[key]??0);return delta?[`${label}${delta>0?"+":""}${delta}`]:[];});if(item.passive!==current?.passive)parts.push(item.passive?`${PASSIVE_LABELS[item.passive]}へ変更`:"特殊効果なし");return parts.join(" / ")||"能力は同等";};
const displayItem=(locale:Locale,item:Gear)=>{const master=itemById(item.id.split("-f")[0]);return master?localizedItem(locale,master):{name:item.name,effect:gearEffect(item)};};
const displayGearName=(locale:Locale,item:Gear)=>{if(locale==="ja")return item.name;const mark=item.kind==="weapon"?"⚔":item.kind==="armor"?"▣":"◉";return`${mark} ${displayItem(locale,item).name}`;};
const displayGearEffect=(locale:Locale,item:Gear)=>locale==="ja"?gearEffect(item):[item.atk?`ATK +${item.atk}`:"",item.def?`DEF +${item.def}`:"",item.hp?`Max HP +${item.hp}`:"",item.mp?`Max MP +${item.mp}`:"",item.passive?`${passiveLabel(locale,item.passive)} ${item.passiveValue??0}${item.passive==="mpFlow"?" MP":"%"}`:""].filter(Boolean).join(" · ");
const displayGearDelta=(locale:Locale,item:Gear,current:OwnedGear|null|undefined)=>{if(locale==="ja")return gearDelta(item,current);const parts=([["atk","ATK"],["def","DEF"],["hp","HP"],["mp","MP"]] as const).flatMap(([key,label])=>{const delta=(item[key]??0)-(current?.[key]??0);return delta?[`${label} ${delta>0?"+":""}${delta}`]:[];});if(item.passive!==current?.passive)parts.push(item.passive?`Switch to ${passiveLabel(locale,item.passive)}`:"No passive");return parts.join(" / ")||"Same stats";};
const displaySupplyName=(locale:Locale,id:SupplyId)=>{const item=itemById(id);return item?localizedItem(locale,item).name:id;};
const displaySupplyReason=(locale:Locale,run:Run,id:SupplyId)=>{const reason=supplyUnavailableReason(run,id);if(locale==="ja"||!reason)return reason;return({"持っていない":"None left","状態異常ではない":"No ailment to cure","階層主には効かない":"Cannot escape a boss","呪われていない":"Not cursed","出血していない":"Not bleeding","MPは満タン":"MP is full"} as Record<string,string>)[reason]??reason;};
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
const titleFor=(mastery:number)=>mastery>=30?"百景を越えた者":mastery>=15?"深層の常連":mastery>=5?"坑道の熟練者":"駆け出し探索者";
const titleText=(locale:Locale,mastery:number)=>locale==="ja"?titleFor(mastery):mastery>=30?"Beyond the Vistas":mastery>=15?"Depth Regular":mastery>=5?"Mine Adept":"Rookie Explorer";
const nextMasteryTarget=(mastery:number)=>[5,15,30].find(target=>mastery<target)??null;
const nextMasteryTitle=(locale:Locale,target:number|null)=>target===5?pick(locale,"坑道の熟練者","Mine Adept"):target===15?pick(locale,"深層の常連","Depth Regular"):target===30?pick(locale,"百景を越えた者","Beyond the Vistas"):pick(locale,"全称号を解放済み","All titles unlocked");

const questGoal=(locale:Locale,quest:QuestKey)=>quest==="slay"?pick(locale,"8体討伐","Defeat 8 monsters"):quest==="descend"?pick(locale,"地下10階へ到達","Reach Floor 10"):quest==="chests"?pick(locale,"宝箱を3個開ける","Open 3 chests"):pick(locale,"開発用依頼","Developer request");
const relicDescription:Record<string,string>=Object.fromEntries(ITEM_CATALOG.filter(item=>item.category==="relic").map(item=>[item.id,item.effect]));

function Bestiary({ meta, locale, onClose }: { meta: Meta; locale: Locale; onClose: () => void }) {
  const discovered = MONSTER_CATALOG.filter(monster=>Object.prototype.hasOwnProperty.call(meta.bestiary,monster.id)).length;
  return <div className="overlay bestiary-overlay"><section className="modal bestiary"><button className="bestiary-close" onClick={onClose}>{translate(locale,"common.close")}</button><span className="modal-kicker">MONSTER ARCHIVE</span><h2>{translate(locale,"archive.monsters")} <small>{discovered}/100</small></h2><div className="bestiary-grid">{MONSTER_CATALOG.map((source,index)=>{const monster=localizedMonster(locale,source),seen=Object.prototype.hasOwnProperty.call(meta.bestiary,source.id),kills=meta.bestiary[source.id]??0;return <article key={source.id} className={seen?"found":"unknown"}><span className={`archive-monster species-${Math.floor(index/4)%10} variant-${index%4}`}><i/><i/><i/></span>{seen?<><b>{monster.name}</b><small>{monster.floor}{kills>=1?pick(locale,`・弱点：${monster.weakness}／耐性：${monster.resistance}`,` · Weak: ${monster.weakness} / Resists: ${monster.resistance}`):pick(locale,"・未撃破"," · Not defeated")}</small><em>{kills>=3?`${monster.action}: ${monster.telegraph}`:kills>=1?pick(locale,`討伐 ${kills}／あと${3-kills}体で固有行動を記録`,`Kills ${kills} / ${3-kills} more to reveal its tactic`):pick(locale,"倒すと弱点が判明","Defeat it to reveal affinities")}</em>{kills>=5&&<small className="archive-hint">{pick(locale,"攻略：","Tactic: ")}{monster.hint}</small>}</>:<><b>?????</b><small>{pick(locale,"未遭遇","Not encountered")}</small></>}</article>})}</div></section></div>;
}

function ItemList({ meta, locale, onClose }: { meta: Meta; locale: Locale; onClose: () => void }) {
  const found=ITEM_CATALOG.filter(item=>meta.itemDiscovery[item.id]).length;
  const categoryNames={weapon:pick(locale,"武器","Weapons"),armor:pick(locale,"防具","Armor"),accessory:pick(locale,"装飾品","Accessories"),consumable:pick(locale,"消耗品","Consumables"),relic:pick(locale,"遺物","Relics")};
  return <div className="overlay"><section className="modal item-list"><button className="bestiary-close" onClick={onClose}>{translate(locale,"common.close")}</button><span className="modal-kicker">ITEM ARCHIVE</span><h2>{translate(locale,"archive.items")} <small>{found}/100 {pick(locale,"入手","found")}</small></h2><p className="archive-rule">{pick(locale,"存在と分類は最初から確認できます。効果は一度入手すると記録されます。","All items and categories are visible. Effects are recorded after you find an item once.")}</p>{(["weapon","armor","accessory","consumable","relic"] as const).map(category=><section key={category}><h3>{categoryNames[category]}</h3><div className="item-list-grid">{ITEM_CATALOG.filter(item=>item.category===category).map(item=>{const discovered=Boolean(meta.itemDiscovery[item.id]),copy=localizedItem(locale,item);return <article className={discovered?"found":"unknown"} key={item.id}><b>{copy.name}</b><small>{discovered?<>{item.tier>1?`${pick(locale,"段階","Tier")} ${item.tier} / `:""}{copy.effect}</>:pick(locale,"未入手・効果は未記録","Not found · Effect unknown")}</small>{discovered&&<em>{pick(locale,"効果を記録済み","Effect recorded")}</em>}</article>})}</div></section>)}</section></div>;
}

function GemGauge({ kind, value, max }: { kind: "hp" | "mp"; value: number; max: number }) {
  const ratio=Math.max(0,Math.min(1,value/Math.max(1,max)));
  return <div className={`gem-gauge gem-${kind}`} role="meter" aria-label={`${kind.toUpperCase()} ${value}/${max}`} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}><span className="gem-caption"><i aria-hidden="true"/><b>{kind.toUpperCase()}</b><em>{value}/{max}</em></span><span className="gem-track" aria-hidden="true">{Array.from({length:10},(_,index)=>{const fill=Math.max(0,Math.min(1,ratio*10-index));return <i className={fill>0?"lit":""} key={index}><em style={{width:`${fill*100}%`}}/></i>;})}</span></div>;
}

function StatusBadges({ statuses, locale }: { statuses: Status[]; locale: Locale }) {
  if(!statuses.length)return null;
  return <div className="status-badges" aria-label={pick(locale,"状態異常","Status ailments")}>{statuses.map(status=>{const info=statusCopy(locale,status.kind);return <span className={`status-badge status-${status.kind}`} key={status.kind} aria-label={`${info.name}, ${status.turns} turns. ${info.effect}. ${info.cure}`}><b>{info.name}</b><em>{status.turns}T</em><small>{info.effect} · {info.cure}</small></span>;})}</div>;
}

const resultLabel=(locale:Locale,reason:Result["reason"])=>reason==="dead"?pick(locale,"YOU DIED","YOU DIED"):reason==="clear"?pick(locale,"DUNGEON CONQUERED","DUNGEON CONQUERED"):reason==="return"?pick(locale,"RETURNED","RETURNED"):pick(locale,"ABANDONED","ABANDONED");
const deathCauseLabel=(locale:Locale,cause:DeathCause)=>cause==="heavy"?pick(locale,"強攻撃を受けた","Heavy attack"):cause==="status"?pick(locale,"状態異常・継続ダメージ","Ailment / damage over time"):cause==="reflect"?pick(locale,"魔法反射","Magic reflection"):pick(locale,"敵の攻撃","Enemy attack");
const deathAdvice=(locale:Locale,cause:DeathCause)=>cause==="heavy"?pick(locale,"赤い強攻撃の予告が出たら、防御で大きく軽減できます。","Guard when the red Heavy Attack warning appears to greatly reduce the damage."):cause==="status"?pick(locale,"状態異常の予告は防御で持続を短くし、回復薬・道具で早めに解除できます。","Guard ailment warnings to shorten them, then cure them early with a Potion or item."):cause==="reflect"?pick(locale,"鏡面の敵には物理攻撃か爆裂石を使い、属性魔法を重ねないようにします。","Use physical attacks or a Blast Stone against mirrored enemies; avoid repeated elemental magic."):pick(locale,"敵の次行動を一手先に確認し、HPが危険になる前に防御か回復を選びます。","Read the enemy's next action first, then guard or heal before your HP becomes critical.");

function RunResultCard({ result, meta, locale, onRetry, onOpenRanking, compact = false }: { result: Result; meta: Meta; locale: Locale; onRetry: () => void; onOpenRanking?: () => void; compact?: boolean }) {
  const death=result.death;
  const enemy=death?localizedBattleName(locale,monsterRecordFor(death.enemyCatalogId),death.enemyFloor,death.boss,death.graveEater):"";
  const grave=meta.grave;
  return <section className={`run-result ${result.reason} ${compact?"compact":""}`} aria-live="polite">
    <span>{resultLabel(locale,result.reason)}</span>
    <h2>{pick(locale,"地下","Floor")} {result.floor}</h2>
    <p>{pick(locale,`得点 ${result.score.toLocaleString()} ／ 討伐 ${result.kills} ／ 階層主 ${result.bosses}`,`Score ${result.score.toLocaleString()} / Kills ${result.kills} / Bosses ${result.bosses}`)}</p>
    {result.route==="descent"&&<small className="ranking-note">{pick(locale,"奈落降下ルートの記録は総合ランキングに登録されません。","Abyss Descent route runs are excluded from the global ranking.")}</small>}
    {death&&<div className="death-review"><b>{pick(locale,"死因","Cause")}: {deathCauseLabel(locale,death.cause)}</b><small>{enemy} · {intentCopy(locale,death.intent).label}</small><p>{deathAdvice(locale,death.cause)}</p></div>}
    <div className={`result-quest ${result.questComplete?"complete":""}`}><b>{pick(locale,"地下依頼","Request")}</b><span>{questText(locale,result.quest)} · {result.questProgress}/{result.questTarget}{result.questComplete?pick(locale,"　達成","  Complete"):""}</span></div>
    <div className="result-meta"><span>{pick(locale,"熟練度","Mastery")} {result.mastery}（+{result.masteryGain}）</span><span>{result.nextMastery?`${pick(locale,"次の称号","Next title")}: ${nextMasteryTitle(locale,result.nextMastery)} / ${result.nextMastery-result.mastery}`:nextMasteryTitle(locale,null)}</span></div>
    {result.reason==="dead"&&result.graveItems>0&&grave&&<div className="result-grave"><b>{pick(locale,`墓：地下${grave.floor}階・${result.graveItems}件`,`Grave: Floor ${grave.floor} · ${result.graveItems} items`)}</b><small>{pick(locale,"回収候補：","Recovery candidates: ")}{grave.items.slice(0,3).map(item=>displayGearName(locale,item)).join(" / ")}{grave.items.length>3?` +${grave.items.length-3}`:""}</small></div>}
    {!compact&&<div className="run-result-actions"><button className="primary" onClick={onRetry}>{pick(locale,"もう一度潜る","Descend Again")}</button>{onOpenRanking&&<button onClick={onOpenRanking}>{pick(locale,"ランキングを見る","View Ranking")}</button>}</div>}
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
  const [confirmAbandon,setConfirmAbandon]=useState(false);
  const rankingConsent=useRef(false);
  const [sound,setSound]=useState(defaultSound);
  const [showAudio,setShowAudio]=useState(false);
  const [audioUnlocked,setAudioUnlocked]=useState(false);
  const [audioVisible,setAudioVisible]=useState(true);
  const effectBus=useRef<GainNode|null>(null);
  const dungeonCursor=useRef({step:0});
  const [rankingSubmitted,setRankingSubmitted]=useState(false);
  const [recoveryNotice,setRecoveryNotice]=useState("");
  const [name,setName]=useState(""); const [job,setJob]=useState<JobKey>("warrior"); const [quest,setQuest]=useState<QuestKey>(QUEST_KEYS[0]); const [locale,setLocale]=useState<Locale>("ja"); const [ready,setReady]=useState(false); const [pendingPurchase,setPendingPurchase]=useState<Gear|"potion"|null>(null); const [battleFx,setBattleFx]=useState<BattleFx>(""); const [enemySlash,setEnemySlash]=useState(false); const [turnStep,setTurnStep]=useState<"idle"|"player"|"enemy">("idle"); const [shownPlayerHp,setShownPlayerHp]=useState<number|null>(null); const [shownEnemyHp,setShownEnemyHp]=useState<number|null>(null); const [showBestiary,setShowBestiary]=useState(false); const [showItemList,setShowItemList]=useState(false); const [showBattleItems,setShowBattleItems]=useState(false); const [confirmReturn,setConfirmReturn]=useState(false); const [testGate,setTestGate]=useState(false); const [testPassword,setTestPassword]=useState(""); const [testFloor,setTestFloor]=useState(1); const [descent,setDescent]=useState<DescentState|null>(null); const audio=useRef<AudioContext|null>(null); const tapMoveId=useRef(0);
  const [heroFacing,setHeroFacing]=useState<"front"|"back"|"left"|"right">("front"); const [heroStride,setHeroStride]=useState(false);
  const [guideProgress,setGuideProgress]=useState<GuideProgress>(emptyGuideProgress); const [guideStep,setGuideStep]=useState<GuideStep|null>(null); const [coarsePointer,setCoarsePointer]=useState(false);
  useEffect(()=>{if(!("serviceWorker" in navigator))return;void navigator.serviceWorker.register("/sw.js",{scope:"/"}).catch(()=>{});},[]);
  useEffect(()=>{const direction=(value:string)=>({ArrowUp:"back",w:"back",ArrowDown:"front",s:"front",ArrowLeft:"left",a:"left",ArrowRight:"right",d:"right",上へ:"back",下へ:"front",左へ:"left",右へ:"right",Up:"back",Down:"front",Left:"left",Right:"right"} as Record<string,"front"|"back"|"left"|"right">)[value];const step=(value:string)=>{const facing=direction(value);if(facing){setHeroFacing(facing);setHeroStride(current=>!current);}};const onKey=(event:KeyboardEvent)=>step(event.key);const onClick=(event:MouseEvent)=>{const label=(event.target as HTMLElement).closest("button")?.getAttribute("aria-label");if(label)step(label);};window.addEventListener("keydown",onKey);window.addEventListener("click",onClick,true);return()=>{window.removeEventListener("keydown",onKey);window.removeEventListener("click",onClick,true);};},[]);
  useEffect(()=>{try{const notices:string[]=[];const englishPath=/\/en\/?$/.test(window.location.pathname);setLocale(englishPath?"en":detectLocale(localStorage.getItem(LOCALE_STORAGE_KEY),navigator.languages));const metaSource=localStorage.getItem(META_KEY)?META_KEY:LEGACY_META_KEY,recoveredMeta=loadRecoverable(localStorage,metaSource,META_BACKUP_KEY,META_QUARANTINE_KEY,normalizeMeta);if(recoveredMeta.value)setMeta(recoveredMeta.value);if(recoveredMeta.error)notices.push(`図鑑・最高記録：${recoveredMeta.error}`);const t=localStorage.getItem(TELEMETRY_KEY);if(t)try{setTelemetry(touchTelemetry(normalizeTelemetry(JSON.parse(t) as Partial<TestTelemetry>)));}catch{setTelemetry(touchTelemetry(emptyTelemetry()));notices.push("匿名テスト記録を読み込めなかったため、新しい記録を開始します。");}else setTelemetry(touchTelemetry(emptyTelemetry()));const guide=localStorage.getItem(ONBOARDING_KEY);if(guide)try{setGuideProgress(normalizeGuideProgress(JSON.parse(guide)));}catch{setGuideProgress(emptyGuideProgress());}setCoarsePointer(window.matchMedia("(pointer: coarse)").matches);const recovered=loadRecoverable(localStorage,RUN_KEY,RUN_BACKUP_KEY,RUN_QUARANTINE_KEY,normalizeRun);if(recovered.value){setRun(recovered.value);setPaused(true);}if(recovered.error)notices.push(recovered.error);setRecoveryNotice(notices.join(" "));setReady(true);}catch{setRecoveryNotice("端末の保存領域を利用できません。この状態では進行を保存できません。ブラウザの設定を確認してください。");setReady(true);}},[]);
  useEffect(()=>{if(!ready)return;try{localStorage.setItem(LOCALE_STORAGE_KEY,locale);}catch{setRecoveryNotice("言語設定を保存できません。");}document.documentElement.lang=locale;},[locale,ready]);
  useEffect(()=>{if(ready){const error=saveRecoverable(localStorage,META_KEY,META_BACKUP_KEY,meta,normalizeMeta);if(error)setRecoveryNotice(error);}},[meta,ready]); useEffect(()=>{if(ready)try{localStorage.setItem(TELEMETRY_KEY,JSON.stringify(telemetry));}catch{setRecoveryNotice("プレイ記録を保存できません。保存領域を確認してください。");}},[telemetry,ready]); useEffect(()=>{if(ready)try{localStorage.setItem(ONBOARDING_KEY,JSON.stringify(guideProgress));}catch{setRecoveryNotice("案内の進行を保存できません。保存領域を確認してください。");}},[guideProgress,ready]); useEffect(()=>{if(!ready)return;if(run){const error=saveRecoverable(localStorage,RUN_KEY,RUN_BACKUP_KEY,run,normalizeRun);if(error)setRecoveryNotice(error);}else clearRecoverable(localStorage,RUN_KEY,RUN_BACKUP_KEY);},[run,ready]);
  useEffect(()=>{if(!ready||!rankingAvailable())return;void flushPendingRankings().then(({sent,remaining,rejected})=>{if(rejected)setRankingStatus(pick(locale,`${rejected}件の形式不正記録を端末へ退避しました。他の記録は送信を継続しています。`,`${rejected} rejected record(s) were kept on this device. Other records can still be sent.`));else if(sent)setRankingStatus(`${sent}件の保留記録を送信しました。`);else if(remaining)setRankingStatus(`${remaining}件の記録を端末に保留しています。`);}).catch(()=>setRankingStatus("通信できないため、終了記録を端末に保留しています。"));},[ready]);
  useEffect(()=>{if(!showRanking)return;if(!rankingAvailable()){setRankingEntries([]);setRankingStatus("ランキングサーバーを準備中です。");return;}setRankingStatus(current=>current.includes("保存")||current.includes("点滅")?current:"読み込み中…");void loadRanking(rankingHighlightId).then(entries=>{setRankingEntries(entries);setRankingStatus(current=>current.includes("保存")||current.includes("点滅")?current:entries.length?"":"まだ記録がありません。最初の一人になろう。");}).catch(error=>setRankingStatus(error instanceof Error?error.message:"ランキングを読み込めませんでした。"));},[showRanking,rankingHighlightId]);
  useEffect(()=>{if(!rankingAvailable())return;let active=true;void loadRanking().then(entries=>{if(active)setTotalLeaders(entries.slice(0,3));}).catch(()=>{if(active)setTotalLeaders([]);});return()=>{active=false;};},[]);
  const ensureAudio=useCallback(()=>{
    try {
      const Context=window.AudioContext||(window as typeof window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
      if(!Context)return null;
      const context=audio.current??new Context();
      audio.current=context;
      return context;
    } catch { return null; }
  },[]);
  const unlockAudio=useCallback(()=>{
    const context=ensureAudio();
    if(!context)return;
    void context.resume().then(()=>setAudioUnlocked(true)).catch(()=>{});
  },[ensureAudio]);
  useEffect(()=>{
    try { setSound(normalizeSound(JSON.parse(localStorage.getItem(SOUND_KEY)??"null"))); } catch {}
    const visibility=()=>setAudioVisible(!document.hidden);
    document.addEventListener("visibilitychange",visibility);
    visibility();
    return ()=>document.removeEventListener("visibilitychange",visibility);
  },[]);
  const changeSound=(channel:keyof SoundSettings,value:number)=>{
    const next={...sound,[channel]:value};
    if(effectBus.current)effectBus.current.gain.value=next.effects;
    setSound(next);
    if(value>0)unlockAudio();
    try { localStorage.setItem(SOUND_KEY,JSON.stringify(next)); } catch {}
  };
  const beep=useCallback((f=440,d=.06,volume=.02,type:OscillatorType="square",delay=0)=>{
    if(!sound.effects||!audioVisible)return;
    const context=ensureAudio();
    if(!context)return;
    try {
      void context.resume().catch(()=>{});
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
  },[sound.effects,audioVisible,ensureAudio]);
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
  const gameTheme:GameTheme|null=run&&!paused?(run.phase==="battle"?(run.battle?.boss?"boss":"battle"):run.phase==="shop"?"shop":"dungeon"):result?.reason==="dead"?"death":null;
  useEffect(()=>{
    if(!audioUnlocked||!audioVisible||!sound.music||!audio.current)return;
    const context=audio.current;
    return gameTheme?startGameTheme(context,gameTheme,depthTheme.band,sound.music,gameTheme==="dungeon"?dungeonCursor.current:undefined)
      :startOpeningTheme(context,sound.music);
  },[gameTheme,depthTheme.band,audioUnlocked,audioVisible,sound.music]);
  const s=run?stats(run):null;
  const forecast=run?.phase==="battle"?forecastEnemyTurn(run):null;
  const availableDescentFloor=descentTargetFloor(meta.deepestSafeFloor);
  const canBeginDescent=availableDescentFloor>1&&meta.unlocked.includes(job);
  const runQuest=run?questProgressFor(run):null;
  const battleRecord=run?.battle?localizedMonster(locale,monsterRecordFor(run.battle.catalogId)):null,rawBattleBossTactic=run?.battle?.boss?BOSS_TACTICS[run.floor]:undefined,battleBossTactic=rawBattleBossTactic?localizedBossTactic(locale,run!.floor,rawBattleBossTactic):undefined,battleTelegraph=battleBossTactic?.telegraph??battleRecord?.telegraph,battleHint=battleBossTactic?.hint??battleRecord?.hint,battleKills=run?.battle&&!run.battle.boss?(meta.bestiary[run.battle.catalogId]??0):0;
  const runMessage=!run?"":locale==="ja"?run.message:englishGameNotice(run)??(run.phase==="battle"&&run.battle
    ?`${localizedBattleName(locale,monsterRecordFor(run.battle.catalogId),run.floor,run.battle.boss,run.battle.graveEater)} is watching your next move. Read the warning before you act.`
    :run.phase==="shop"?"The merchant raises a lantern and waits."
    :`Exploring Floor ${run.floor}, ${depthTheme.name}. Check the map and proceed carefully.`);
  useEffect(()=>{const battle=run?.battle;if(run?.testMode||run?.phase!=="battle"||!battle||battle.boss||Object.prototype.hasOwnProperty.call(meta.bestiary,battle.catalogId))return;setMeta(current=>({...current,bestiary:{...current.bestiary,[battle.catalogId]:0}}));},[run?.phase,run?.battle?.catalogId,run?.battle?.boss,meta.bestiary]);
  useEffect(()=>{if(!run||run.testMode)return;const ids=[...(run.potions?["c1"]:[]),...(run.bombs?["c3"]:[]),...SUPPLY_IDS.filter(id=>(run.supplies[id]??0)>0),...run.relics,...run.inventory.filter(item=>!item.loaned).map(item=>item.id.split("-f")[0]),...(Object.values(run.equipment).filter(Boolean) as OwnedGear[]).filter(item=>!item.loaned).map(item=>item.id.split("-f")[0])];const missing=ids.filter(id=>itemById(id)&&!meta.itemDiscovery[id]);if(!missing.length)return;setMeta(current=>{const itemDiscovery={...current.itemDiscovery};for(const id of missing)itemDiscovery[id]=(itemDiscovery[id]??0)+1;return{...current,itemDiscovery};});},[run?.potions,run?.bombs,run?.supplies,run?.relics,run?.inventory,run?.equipment,meta.itemDiscovery]);
  useEffect(()=>{if(guideStep)return;const suggestion=nextGuideStep(guideProgress,{active:Boolean(run&&!run.testMode),phase:run?.phase,intent:run?.battle?.intent,hp:run?.hp,maxHp:s?.maxHp,potions:run?.potions,hasStatus:Boolean(run?.statuses.length)});if(suggestion)setGuideStep(suggestion);},[guideProgress,guideStep,run?.phase,run?.battle?.intent,run?.hp,run?.potions,run?.statuses.length,run?.testMode,s?.maxHp]);
  const dismissGuide=()=>{if(!guideStep)return;setGuideProgress(current=>({...current,[guideStep]:true}));setGuideStep(null);};
  const skipGuides=()=>{setGuideProgress({move:true,intent:true,guard:true,heal:true,status:true});setGuideStep(null);};
  const resetGuides=()=>{setGuideProgress(emptyGuideProgress());setGuideStep(null);};
  const activeStatus=run?.statuses[0], guideContent=guideStep?{
    move:{title:pick(locale,"まず一歩","Your First Step"),body:coarsePointer?pick(locale,"光っている床をタップすると、そこまで歩きます。画面の十字キーでも一歩ずつ進めます。","Tap a lit tile to walk there. Use the on-screen pad for one step at a time."):pick(locale,"矢印キーか WASD で進みます。見えている床をクリックすると、そこまで歩きます。","Move with the arrow keys or WASD. Click a visible floor tile to walk there.")},
    intent:{title:pick(locale,"敵の予告を読む","Read the Warning"),body:pick(locale,"敵の次行動は攻撃前に表示されます。通常攻撃なら攻め、強攻撃なら防御するのが基本です。","The enemy reveals its next action. Attack into normal moves; guard against heavy attacks.")},
    guard:{title:pick(locale,"強攻撃には防御","Guard Heavy Attacks"),body:pick(locale,"赤い「強攻撃」の予告中です。防御すると受ける傷を大幅に減らせます。","A red Heavy Attack is coming. Guard to greatly reduce the damage.")},
    heal:{title:pick(locale,"回復にも1ターン","Healing Takes a Turn"),body:pick(locale,"回復薬はHPを45%回復しますが、その後に敵が予告どおり行動します。危険になる一歩前に使いましょう。","A Potion restores 45% HP, then the enemy performs its warned action. Heal before danger peaks.")},
    status:{title:pick(locale,"状態異常","Status Ailments"),body:activeStatus?locale==="ja"?`${statusName[activeStatus.kind]}・残り${activeStatus.turns}ターン：${STATUS_INFO[activeStatus.kind].effect}。${STATUS_INFO[activeStatus.kind].cure}できます。`:(()=>{const info=statusCopy(locale,activeStatus.kind);return`${info.name} · ${activeStatus.turns}T: ${info.effect}. ${info.cure}.`;})():pick(locale,"状態異常には残りターンと効果を表示します。回復薬で解除できます。","Ailments show their duration and effect. Potions can cure them.")},
  }[guideStep]:null;
  const start=()=>{if(sound.music||sound.effects)unlockAudio();dungeonCursor.current.step=0;const runId=crypto.randomUUID();if(!meta.unlocked.includes(job)){setTestGate(true);return;}const intro=telemetry.runs===0&&meta.bestFloor===0;const d=generateFloor(1,(Date.now()^Math.floor(Math.random()*999999))>>>0,intro),graveSpawn=meta.grave?.floor===1&&d.enemies[0]?{...d.enemies[0],id:777,graveEater:true}:null;const clean=name.trim().slice(0,8)||translate(locale,"start.anonymous"),base=JOBS[job],questLabel=questText(locale,quest);setResult(null);setTelemetry(current=>recordRunStart(current,job,{runId,route:"normal",startFloor:1}));setRun({runId,intro,chestsOpened:0,name:clean,job,phase:"explore",floor:1,level:1,exp:0,hp:base.hp,mp:base.mp,gold:0,totalGold:0,kills:0,bosses:0,seed:d.seed,nextUid:1,map:d.map,seen:d.seen,player:d.player,enemies:graveSpawn?[graveSpawn,...d.enemies.slice(1)]:d.enemies,opened:d.opened,inventory:[],equipment:{weapon:null,armor:null,accessory:null},potions:1,bombs:0,supplies:{},combo:0,relics:[],testMode:false,testPower:false,route:"normal",quest,recovery:[],shopPotionAvailable:true,battle:null,pendingEnemyTurn:null,guard:0,statuses:[],message:graveSpawn?`地下1階に遺品喰らいが現れた。 ${questLabel}を受注。`:`${questLabel}を受注した。`});beep(520,.15);};
  const beginDescent=()=>{if(!meta.unlocked.includes(job)){setTestGate(true);return;}const target=descentTargetFloor(meta.deepestSafeFloor);if(target===1)return;setResult(null);setDescent(createDescent(target,(Date.now()^Math.floor(Math.random()*999999))>>>0));beep(310,.12,.03,"triangle");};
  const landDescent=(descent:DescentState)=>{if(descent.status!=="landed"||!meta.unlocked.includes(job))return;const runId=crypto.randomUUID(),next=createCheckpointRun({job,floor:descent.targetFloor,seed:(Date.now()^Math.floor(Math.random()*999999))>>>0,name:name.trim().slice(0,8)||translate(locale,"start.anonymous"),runId,quest,award:descentSupplyAward(descent),grave:meta.grave});setTelemetry(current=>recordRunStart(current,job,{runId,route:"descent",startFloor:next.floor}));setDescent(null);setRun(next);beep(660,.16,.035,"triangle");};
  const startTest=()=>{if(testPassword!=="HYAKKEI100")return;const floor=Math.min(100,Math.max(1,Math.floor(testFloor)||1)),d=generateFloor(floor,(Date.now()^Math.floor(Math.random()*999999))>>>0),clean=name.trim().slice(0,8)||"TESTER",eq={weapon:{...gear.filter(i=>i.kind==="weapon"&&i.tier===5).at(-1)!,uid:1},armor:{...gear.filter(i=>i.kind==="armor"&&i.tier===5).at(-1)!,uid:2},accessory:{...gear.filter(i=>i.kind==="accessory"&&i.tier>=4).at(-1)!,uid:3}},base={runId:crypto.randomUUID(),chestsOpened:0,name:clean,job,phase:"explore" as Phase,floor,level:50,exp:0,hp:9999,mp:9999,gold:9999,totalGold:9999,kills:0,bosses:Math.floor((floor-1)/10),seed:d.seed,nextUid:4,map:d.map,seen:d.seen,player:d.player,enemies:d.enemies,opened:d.opened,inventory:[],equipment:eq,potions:3,bombs:2,supplies:Object.fromEntries(SUPPLY_IDS.map(id=>[id,2])) as Run["supplies"],combo:0,relics:["r1","r2","r3","r4","r5","r6","r7","r8","r9","r10"],testMode:true,testPower:true,route:"normal" as RunRoute,quest:"test" as QuestKey,recovery:[],shopPotionAvailable:true,battle:null,pendingEnemyTurn:null,guard:0,statuses:[],message:`TEST MODE：地下${floor}階へ。最強状態を適用。`};const st=stats(base);setResult(null);setRun({...base,hp:st.maxHp,mp:st.maxMp});beep(880,.15);};
  const startTestNormal=()=>{if(testPassword!=="HYAKKEI100")return;const floor=Math.min(100,Math.max(1,Math.floor(testFloor)||1)),d=generateFloor(floor,(Date.now()^Math.floor(Math.random()*999999))>>>0),clean=name.trim().slice(0,8)||"TESTER",base=JOBS[job];setResult(null);setRun({runId:crypto.randomUUID(),chestsOpened:0,name:clean,job,phase:"explore" as Phase,floor,level:1,exp:0,hp:base.hp,mp:base.mp,gold:0,totalGold:0,kills:0,bosses:Math.floor((floor-1)/10),seed:d.seed,nextUid:1,map:d.map,seen:d.seen,player:d.player,enemies:d.enemies,opened:d.opened,inventory:[],equipment:{weapon:null,armor:null,accessory:null},potions:1,bombs:0,supplies:{},combo:0,relics:[],testMode:true,testPower:false,route:"normal",quest:"test" as QuestKey,recovery:[],shopPotionAvailable:true,battle:null,pendingEnemyTurn:null,guard:0,statuses:[],message:`TEST MODE：地下${floor}階へ。初期状態で開始。`});beep(520,.15);};
  const jumpTestFloor=(value:number,forcePower=false)=>setRun(g=>{if(!g?.testMode)return g;const floor=Math.min(100,Math.max(1,Math.floor(value)||1)),powered=forcePower||g.testPower,armed={...g,testPower:powered,...powered?{level:50,hp:9999,mp:9999,potions:3,bombs:2,supplies:Object.fromEntries(SUPPLY_IDS.map(id=>[id,2])) as Run["supplies"],statuses:[]}:{}},next=enterFloor(armed,floor),st=stats(next);return{...next,hp:powered?st.maxHp:next.hp,mp:powered?st.maxMp:next.mp,message:powered?`TEST MODE：地下${floor}階へジャンプ。最強状態を再適用。`:`TEST MODE：地下${floor}階へジャンプ。初期状態を維持。`};});
  const enterFloor=(old:Run,floor:number)=>{if(!old.testMode)setTelemetry(current=>recordFloor(current,old.job,floor,old.runId));const d=generateFloor(floor,old.seed,old.intro),graveSpawn=!old.testMode&&meta.grave?.floor===floor&&d.enemies[0]?{...d.enemies[0],id:777,graveEater:true}:null;const st=stats(old),relics=old.relics??[],hpRate=.18+(relics.includes("r3")?.08:0),mpGain=3+(relics.includes("r8")?2:0),region=depthThemeForFloor(floor),regionStart=floor>1&&(floor-1)%10===0;return{...old,notice:undefined,phase:"explore" as Phase,floor,intro:old.intro===true&&floor<=3,seed:d.seed,map:d.map,seen:d.seen,player:d.player,enemies:graveSpawn?[graveSpawn,...d.enemies.slice(1)]:d.enemies,opened:d.opened,shopPotionAvailable:true,battle:null,pendingEnemyTurn:null,statuses:old.statuses.filter(s=>s.kind==="curse").map(s=>({...s,turns:Math.max(1,s.turns-1)})),hp:Math.min(old.hp+Math.ceil(st.maxHp*hpRate),st.maxHp),mp:Math.min(old.mp+mpGain,st.maxMp),message:graveSpawn?`地下${floor}階。遺品喰らいが墓をあさっている。`:regionStart?`${region.mark} 「${region.name}」へ踏み入れた。${region.subtitle}。`:`地下${floor}階。${region.name}をさらに進む。`};};
  const chooseIntroReward=(item?:Gear)=>{
    if(!run||!atIntroExit(run))return;
    const previous=item?run.equipment[item.kind]:null;
    if(previous&&run.inventory.length>=8)return;
    const awarded:Run=item?{
      ...run,
      nextUid:run.nextUid+1,
      inventory:previous?[...run.inventory,previous]:run.inventory,
      equipment:{...run.equipment,[item.kind]:{...item,uid:run.nextUid}},
    }:run;
    setRun(enterFloor(awarded,4));
    if(item)setMeta(current=>({...current,itemDiscovery:{...current.itemDiscovery,[item.id]:1}}));
  };
  const finish=(reason:Result["reason"],current=run,detail:FinishDetail={})=>{if(!current)return;if(endedRunIds.current.has(current.runId))return;endedRunIds.current.add(current.runId);clearTurn();const total=score(current),masteryGain=current.testMode?0:Math.max(1,Math.ceil(current.floor/10)),mastery={...meta.mastery,[current.job]:(meta.mastery[current.job]??0)+masteryGain},masteryValue=mastery[current.job]??0,title=titleFor(masteryValue),lost=[...current.inventory,...Object.values(current.equipment).filter(Boolean) as OwnedGear[]].filter(item=>!item.loaned);const unlocked=[...meta.unlocked];if(current.floor>=10&&!unlocked.includes("knight"))unlocked.push("knight");if(current.floor>=20&&!unlocked.includes("sage"))unlocked.push("sage");if(current.floor>=50&&!unlocked.includes("samurai"))unlocked.push("samurai");if(current.floor>=80&&!unlocked.includes("alchemist"))unlocked.push("alchemist");const newly=unlocked.filter(x=>!meta.unlocked.includes(x)),progress=questProgressFor(current),transition=finalizeRunViewState(reason,current,total,newly),death=reason==="dead"&&current.battle?{cause:detail.cause??(current.message.includes("反射")?"reflect":current.message.includes("強攻撃")?"heavy":current.message.includes("継続ダメージ")?"status":"enemy"),enemyCatalogId:current.battle.catalogId,enemyFloor:current.floor,boss:current.battle.boss,graveEater:current.battle.graveEater,intent:detail.intent??current.battle.intent}:undefined,finished={...transition.result,quest:current.quest,questProgress:progress.value,questTarget:progress.target,questComplete:progress.complete,mastery:masteryValue,masteryGain,nextMastery:nextMasteryTarget(masteryValue),graveItems:reason==="dead"&&!current.testMode?lost.length:0,death};if(!current.testMode)setTelemetry(value=>recordRunEnd(value,{runId:current.runId,route:current.route,job:current.job,floor:current.floor,result:reason,kills:current.kills,bosses:current.bosses,cause:reason==="dead"?(death?.cause==="status"?"status":"enemy"):undefined}));setMeta(updateMetaAfterRun(meta,current,reason,total));setJob(current.job);setName(current.name);if(current.quest!=="test")setQuest(current.quest);rankingConsent.current=false;setRankingSubmitted(false);setResult(finished);setRun(transition.run);setRankingHighlightId(null);setRankingStatus("");setPaused(false);setConfirmAbandon(false);beep(reason==="dead"?90:780,.3);};
  const openRanking=()=>setShowRanking(true);
  const sendRanking=async(finished:Result|null=result)=>{if(!finished||finished.testMode||finished.route!=="normal"||!rankingAvailable()||rankingConsent.current)return;rankingConsent.current=true;setRankingSubmitted(true);setRankingStatus("今回の記録を保存中…");try{const recorded=await submitRankingReliably({submissionId:crypto.randomUUID(),playerId:rankingPlayerId(),name:finished.name,job:finished.job,floor:finished.floor,score:finished.score,kills:finished.kills,bosses:finished.bosses,result:finished.reason});setRankingSubmitted(true);setRankingHighlightId(recorded.entryId);setRankingStatus("今回の記録を点滅表示しています。");}catch(error){setRankingStatus(error instanceof RankingError&&error.permanent?pick(locale,"送信形式に問題があるため、この記録を端末へ退避しました。他の記録の送信は続けます。","This record was rejected and kept on this device. Other records can still be sent."):pick(locale,"通信できないため端末に保留しました。次回接続時に自動送信します。","Offline: your record is saved on this device and will retry when connected."));}};
  const copyTestRecord=async()=>{const text=telemetryExport(telemetry);try{await navigator.clipboard.writeText(text);setCopiedTestRecord(true);}catch{window.prompt("この記録をコピーして共有してください",text);}window.setTimeout(()=>setCopiedTestRecord(false),2200);};

  const beginBattle=(g:Run,e:DungeonEnemy)=>{const enemy=enemyFor(e,g.floor);const battle:BattleEnemy=g.intro&&g.floor===1&&!e.graveEater?{...enemy,intent:"heavy",turn:2}:enemy;return{...g,notice:undefined,phase:"battle" as Phase,battle,guard:0,message:`${e.boss?"階層主":"魔物"}「${battle.name}」が立ちはだかった！ 次は${INTENTS[battle.intent].label}。`};};
  const move=(dx:number,dy:number)=>setRun(old=>{if(!old||atIntroExit(old)||old.phase!=="explore")return old;const target={x:old.player.x+dx,y:old.player.y+dy};if(target.x<0||target.y<0||target.x>=W||target.y>=H||old.map[target.y][target.x]==="#")return{...old,message:"岩壁に道を阻まれた。"};const hit=old.enemies.find(e=>e.x===target.x&&e.y===target.y);if(hit)return beginBattle(old,hit);let g:Run={...old,notice:undefined,player:target,seen:old.seen.map(a=>[...a])};reveal(g.seen,target);const tile=g.map[target.y][target.x];if(tile==="$"&&!g.opened.includes(target.y*W+target.x))g=openChest(g,target.x,target.y);if(tile==="S"){g.phase="shop";g.message="坑道商人がランタンを掲げた。";return g;}if(tile===">"){if(atIntroExit(g))return g;const bossAlive=g.enemies.some(e=>e.boss);if(bossAlive){g.message="階層主の気配が階段を封じている。";return g;}if(g.floor%10===0){g.phase="bossChoice";g.message="帰還の碑が淡く光っている。";return g;}return enterFloor(g,g.floor+1);}
    const occupied=new Set(g.enemies.map(e=>key(e)));const moved:DungeonEnemy[]=[];for(const e of g.enemies){if(e.boss){moved.push(e);continue;}occupied.delete(key(e));let ne={...e};const dist=Math.abs(e.x-target.x)+Math.abs(e.y-target.y);if(dist<=5){const opts:Point[]=[];const sx=Math.sign(target.x-e.x),sy=Math.sign(target.y-e.y);if(sx)opts.push({x:e.x+sx,y:e.y});if(sy)opts.push({x:e.x,y:e.y+sy});for(const p of opts)if(g.map[p.y]?.[p.x]!=="#"&&!occupied.has(key(p))){ne={...e,...p};break;}}if(ne.x===target.x&&ne.y===target.y)return beginBattle({...g,enemies:[...moved,ne,...g.enemies.slice(moved.length+1)]},ne);occupied.add(key(ne));moved.push(ne);}g.enemies=moved;return g;});
  const cancelTapMove=()=>{tapMoveId.current+=1;};
  const moveToTap=(x:number,y:number)=>{if(!run||run.phase!=="explore"||!run.seen[y]?.[x])return;const path=tapPath(run.map,run.seen,run.player,{x,y});if(path.length<2)return;const id=++tapMoveId.current;const advance=(index:number)=>{if(tapMoveId.current!==id)return;const from=path[index-1],to=path[index],dx=to.x-from.x,dy=to.y-from.y;setHeroFacing(dx>0?"right":dx<0?"left":dy>0?"front":"back");setHeroStride(current=>!current);move(dx,dy);if(index+1<path.length)window.setTimeout(()=>advance(index+1),220);};advance(1);};
  const applyBattleResolution=(resolution:BattleResolution)=>{
    const g=resolution.run,b=resolution.victory;
    if(b){triggerFx("vanish");victorySfx();if(!g.testMode&&!b.graveEater)setMeta(current=>b.boss?({...current,deepestSafeFloor:Math.max(current.deepestSafeFloor,Math.min(91,g.floor+1))}):({...current,bestiary:{...current.bestiary,[b.catalogId]:(current.bestiary[b.catalogId]??0)+1}}));}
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
      const resolution=resolveEnemyTurn({...current,pendingEnemyTurn:null},pending.battle,pending.message,pending.skip,meta.grave?.items??[]);
      applyBattleResolution(resolution);
      if(resolution.death||resolution.run.phase!=="battle")return;
      turnTimers.current.push(window.setTimeout(()=>{setEnemySlash(false);setTurnStep("idle");battleInputLocked.current=false;},ENEMY_IMPACT_DELAY_MS+105));
    },PLAYER_IMPACT_DELAY_MS+105);
    return()=>window.clearTimeout(timer);
  },[run?.pendingEnemyTurn,paused]);
  const frontOverlay=paused||confirmAbandon||showBestiary||showItemList||showRanking||showTestRecord||showUpdateHistory||Boolean(pendingPurchase);
  const canBattleInput=()=>canIssueBattleCommand(run,turnStep,battleInputLocked.current,frontOverlay);
  const battleAction=(mode:BattleCommand)=>{
    if(!run||!canBattleInput()||showBattleItems)return;
    const skillIndex=mode==="skill1"?0:mode==="skill2"?1:null;
    const unavailable=skillIndex!==null&&run.mp<SKILL_COSTS[run.job][skillIndex]||mode==="potion"&&!run.potions||mode==="bomb"&&!run.bombs||mode==="flee"&&Boolean(run.battle?.boss);
    if(unavailable){const message=mode==="potion"?"回復薬を持っていない。":mode==="bomb"?"爆裂石を持っていない。":mode==="flee"?"階層主からは逃げられない！":"MPが足りない。";const en=mode==="potion"?"You have no Potions.":mode==="bomb"?"You have no Blast Stones.":mode==="flee"?"You cannot flee a boss.":"Not enough MP.";setRun({...run,message,notice:{type:"message",en}});return;}
    const presentation=battlePresentation(mode,run.job);
    const resolution=resolveBattleAction(run,mode,meta.grave?.items??[]);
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
    const resolution=resolveSupply(run,id,meta.grave?.items??[]);
    setShowBattleItems(false);showTurn(["c4","c5","c6"].includes(id)?"magic":"potion",Boolean(resolution.run.pendingEnemyTurn));triggerFx(["c4","c5","c6"].includes(id)?"magic":"heal");
    applyBattleResolution(resolution);
  };
  useEffect(()=>{if(run?.phase!=="battle")setShowBattleItems(false);},[run?.phase]);
  useEffect(()=>{const h=(event:KeyboardEvent)=>{if(run?.phase!=="battle"||frontOverlay||battleInputLocked.current||turnStep!=="idle"||(event.target as HTMLElement)?.matches("input,textarea"))return;if(event.key==="5"||event.key.toLowerCase()==="i"){event.preventDefault();if(!run.pendingEnemyTurn)setShowBattleItems(current=>!current);}else if(event.key==="Escape")setShowBattleItems(false);};window.addEventListener("keydown",h,true);return()=>window.removeEventListener("keydown",h,true);},[run?.phase,run?.pendingEnemyTurn,frontOverlay,turnStep]);
  useEffect(()=>{const h=(event:KeyboardEvent)=>{if(!run||run.phase!=="battle")return;if((event.target as HTMLElement)?.matches("input,textarea"))return;const action:Partial<Record<string,BattleCommand>>={"1":"attack","2":"guard","3":"skill1","4":"skill2",Digit1:"attack",Digit2:"guard",Digit3:"skill1",Digit4:"skill2",q:"potion",e:"bomb",r:"flee",KeyQ:"potion",KeyE:"bomb",KeyR:"flee"};const selected=action[event.key.toLowerCase()]??action[event.code];if(selected){event.preventDefault();battleAction(selected);}};window.addEventListener("keydown",h,true);return()=>window.removeEventListener("keydown",h,true);},[run?.phase,run?.job,run?.mp,run?.potions,run?.bombs,run?.battle?.boss,battleAction]);
  const offers=useMemo(()=>{if(!run)return[];const tier=Math.min(5,Math.max(1,Math.ceil(run.floor/20))),forge=Math.floor(run.floor/20);return (["weapon","armor","accessory"] as GearKind[]).map((kind,kindIndex)=>{const list=gear.filter(g=>g.kind===kind&&Math.abs(g.tier-tier)<=1),base=list[(Math.floor(run.floor/3)+kindIndex*7)%list.length]??gear.find(g=>g.kind===kind)!,boost=1+forge*.25,deep=run.floor>=30?`${base.name.replace(/^[⚔▣◉]\s/,"")}・${DEEP_FORGE_NAMES[kind][(Math.floor(run.floor/10)+kindIndex)%DEEP_FORGE_NAMES[kind].length]}`:base.name;return{...base,id:`${base.id}-f${forge}`,name:`${deep}${forge?`＋${forge}`:""}`,price:Math.ceil(base.price*(1+forge*.35)),atk:base.atk?Math.ceil(base.atk*boost):base.atk,def:base.def?Math.ceil(base.def*boost):base.def,hp:base.hp?Math.ceil(base.hp*boost):base.hp,mp:base.mp?Math.ceil(base.mp*boost):base.mp};});},[run?.floor]);
  const potionPrice=run?Math.min(48,12+Math.floor((run.floor-1)/30)*12):12;
  const shopBlocked=(item:Gear)=>Boolean(run?.equipment[item.kind]&&!run.equipment[item.kind]?.loaned&&run.inventory.length>=8);
  const purchase=()=>{if(!run||!pendingPurchase)return;const item=pendingPurchase;const price=item==="potion"?potionPrice:item.price;if(run.gold<price){setRun({...run,notice:{type:"message",en:"Not enough gold."},message:"金貨が足りない。"});beep(85,.18,.035);setPendingPurchase(null);return;}if(item==="potion"){if(!run.shopPotionAvailable){setRun({...run,notice:{type:"message",en:"This shop has sold its only Potion."},message:"この店の回復薬は売り切れだ。"});setPendingPurchase(null);return;}if(run.potions>=3){setRun({...run,notice:{type:"message",en:"You can carry only 3 Potions."},message:"回復薬は3個までしか持てない。"});setPendingPurchase(null);return;}setRun({...run,gold:run.gold-price,potions:run.potions+1,shopPotionAvailable:false,notice:{type:"message",en:"Purchased a Potion."},message:"チャリーン！ 回復薬を買った。"});chime();setPendingPurchase(null);return;}const old=run.equipment[item.kind];if(old&&!old.loaned&&run.inventory.length>=8){setRun({...run,notice:{type:"message",en:"Inventory full. Sell or discard an item before replacing this equipment."},message:"持ち物がいっぱいで、今の装備を外せない。先に捨てるか売ろう。"});beep(85,.18,.035);setPendingPurchase(null);return;}const owned={...item,uid:run.nextUid};setRun({...run,gold:run.gold-price,nextUid:run.nextUid+1,inventory:old&&!old.loaned?[...run.inventory,old]:run.inventory,equipment:{...run.equipment,[item.kind]:owned},notice:{type:"message",en:"Purchased and equipped "+displayGearName("en",item)+"."},message:`チャリーン！ ${item.name}を買って装備した。`});chime();setPendingPurchase(null);return;};
  const equip=(uid:number)=>setRun(g=>{if(!g)return g;const item=g.inventory.find(i=>i.uid===uid);if(!item)return g;const old=g.equipment[item.kind];return{...g,inventory:[...g.inventory.filter(i=>i.uid!==uid),...(old&&!old.loaned?[old]:[])],equipment:{...g.equipment,[item.kind]:item},message:`${item.name}を装備した。`};});
  const sell=(uid:number)=>setRun(g=>{if(!g||g.phase!=="shop")return g;const item=g.inventory.find(i=>i.uid===uid);if(!item)return g;if(item.loaned)return{...g,message:"貸与装備は売れない。"};const value=Math.floor(item.price/2);return{...g,inventory:g.inventory.filter(i=>i.uid!==uid),gold:g.gold+value,totalGold:g.totalGold+value,message:`${item.name}を${value}Gで売った。`};});
  const discard=(uid:number)=>setRun(g=>{if(!g)return g;const item=g.inventory.find(i=>i.uid===uid);if(!item)return g;beep(105,.12,.025);return{...g,inventory:g.inventory.filter(i=>i.uid!==uid),message:`${item.name}を捨てた。`};});
  const discardSupply=(id:SupplyId)=>setRun(g=>{if(!g||(g.supplies[id]??0)<=0)return g;const remaining=(g.supplies[id]??0)-1;beep(105,.12,.025);return{...g,supplies:{...g.supplies,[id]:remaining},message:`${supplyName(id)}を1個捨てた。`};});
  useEffect(()=>{const h=(e:KeyboardEvent)=>{if(!run||paused||confirmAbandon||frontOverlay||run.phase!=="explore")return;if((e.target as HTMLElement)?.matches("input,textarea"))return;const dirs:Record<string,[number,number]>={ArrowUp:[0,-1],w:[0,-1],ArrowDown:[0,1],s:[0,1],ArrowLeft:[-1,0],a:[-1,0],ArrowRight:[1,0],d:[1,0]};const d=dirs[e.key];if(d){e.preventDefault();cancelTapMove();move(...d);}};window.addEventListener("keydown",h,true);return()=>window.removeEventListener("keydown",h,true);});
  return <main className={`shell depth-${run?depthTheme.band:0} fx-${battleFx} turn-${turnStep} action-${turnAction} job-${run?.job??"none"} ${run&&s&&(shownPlayerHp??run.hp)/s.maxHp<=.5?"hp-critical":""} ${run?.phase==="explore"?"is-exploring":""} facing-${heroFacing} stride-${heroStride?"b":"a"}`}>
      <header><div className="site-logo"><img src="/assets/title-logo.webp" alt="地下百景"/></div><div className="records"><span>{translate(locale,"header.bestFloor")} <b>{meta.bestFloor}F</b></span><span>{translate(locale,"header.bestScore")} <b>{meta.bestScore.toLocaleString()}</b></span><a className="webgame-vote" href="https://webgame.jp/games/3664" target="_blank" rel="noopener noreferrer" aria-label={pick(locale,"WebGameJpで地下百景に投票する（別タブで開く）","Vote for Chika Hyakkei on WebGameJp (opens a new tab)")}><img src="https://webgame.jp/in/3664?b=blue" alt={pick(locale,"地下百景に投票","Vote for Chika Hyakkei")}/></a><button aria-label={locale==="ja"?translate(locale,"language.switchToEnglish"):translate(locale,"language.switchToJapanese")} onClick={()=>setLocale(current=>current==="ja"?"en":"ja")}>{locale==="ja"?"EN":"日本語"}</button><button aria-expanded={showAudio} onClick={()=>setShowAudio(!showAudio)}>{pick(locale,"音設定","Sound")}</button></div></header>
    {showAudio&&<section className="sound-settings" aria-label={pick(locale,"音設定","Sound settings")}>
      <label>BGM <input type="range" min="0" max="100" value={Math.round(sound.music*100)} onChange={event=>changeSound("music",Number(event.target.value)/100)}/></label>
      <label>{pick(locale,"効果音","Effects")} <input type="range" min="0" max="100" value={Math.round(sound.effects*100)} onChange={event=>changeSound("effects",Number(event.target.value)/100)}/></label>
      <button onClick={()=>{unlockAudio();setShowAudio(false);}}>{translate(locale,"common.close")}</button>
    </section>}
    {recoveryNotice&&<aside className="recovery-notice" role="status"><span>{pick(locale,"復旧のお知らせ","Recovery notice")}</span><p>{recoveryNotice}</p><button aria-label={pick(locale,"復旧のお知らせを閉じる","Close recovery notice")} onClick={()=>setRecoveryNotice("")}>{translate(locale,"common.close")}</button></aside>}
    {!run&&!result&&<aside className="start-progress" aria-label={pick(locale,"再挑戦の記録","Retry progress")}><span>{pick(locale,"今回の目標","Current goal")}</span><b>{questGoal(locale,quest)}</b><small>{pick(locale,`選択中：${questText(locale,quest)}`,`Selected: ${questText(locale,quest)}`)}　・　{pick(locale,`次の称号：${nextMasteryTitle(locale,nextMasteryTarget(meta.mastery[job]??0))}`,`Next title: ${nextMasteryTitle(locale,nextMasteryTarget(meta.mastery[job]??0))}`)}</small>{meta.grave&&<small className="start-grave">{pick(locale,`墓：地下${meta.grave.floor}階　回収候補 ${meta.grave.items.slice(0,2).map(item=>displayGearName(locale,item)).join(" / ")}`,`Grave: Floor ${meta.grave.floor} · ${meta.grave.items.slice(0,2).map(item=>displayGearName(locale,item)).join(" / ")}`)}</small>}</aside>}
    {run&&!paused&&runQuest&&<aside className={`quest-ribbon ${runQuest.complete?"complete":""}`} aria-label={pick(locale,"地下依頼の進行","Dungeon request progress")}><b>{pick(locale,"地下依頼","Request")}</b><span>{questText(locale,run.quest)}</span><strong>{runQuest.value}/{runQuest.target}{runQuest.complete?pick(locale,"　達成","　Complete"):""}</strong></aside>}
    {!run&&result&&!result.testMode&&<RunResultCard result={result} meta={meta} locale={locale} onRetry={start} onOpenRanking={openRanking}/>} {!run&&result?.testMode&&<div className={`result ${result.reason} title-result`}><span>{resultLabel(locale,result.reason)}</span><h2>{pick(locale,"地下","Floor")} {result.floor}</h2><p>{pick(locale,`得点 ${result.score.toLocaleString()} ／ 討伐 ${result.kills} ／ 階層主 ${result.bosses}`,`Score ${result.score.toLocaleString()} / Kills ${result.kills} / Bosses ${result.bosses}`)}</p><small className="ranking-note">{pick(locale,"テストモードの記録はランキング対象外です。","Test Mode runs are excluded from rankings.")}</small></div>}
    {!run&&!result&&<section className="quick-start">
      <p>{pick(locale,"宝箱を探し、敵の次の手を読んで、地下100階へ。","Find treasure, read your enemies, and descend to Floor 100.")}</p>
      <button className="primary" onClick={start}>{pick(locale,"すぐ遊ぶ","Play Now")}</button>
    </section>}
    {!run?<section className="start-panel">
      <div className="title-copy"><div className="title-shade"><p>{translate(locale,"start.tagline").split("\n").map((line,index)=><span key={line}>{line}{index===0&&<br/>}</span>)}</p></div><div className="title-ledger"><section className="title-update"><span>UPDATE {UPDATE_NOTES[0].date}</span><b>{pick(locale,UPDATE_NOTES[0].title,"English Edition")}</b><small>{pick(locale,UPDATE_NOTES[0].summary,"Explore, fight, shop, and study every floor in English.")}</small><button onClick={()=>setShowUpdateHistory(true)}>{pick(locale,"更新履歴","Update History")}</button></section><section className="weekly-podium total-podium"><span>ALL-TIME TOP 3</span>{totalLeaders.length?<ol>{totalLeaders.map(entry=><li key={`${entry.rank}-${entry.name}`}><b>{entry.rank}</b><strong>{entry.name}</strong><em>{entry.floor}F</em></li>)}</ol>:<small>{pick(locale,"総合記録はまだありません","No records yet")}</small>}<button onClick={openRanking}>{translate(locale,"start.ranking")}</button></section></div></div>
      {result?.testMode&&<div className={`result ${result.reason}`}><span>{result.reason==="dead"?"YOU DIED":result.reason==="clear"?"DUNGEON CONQUERED":result.reason==="return"?"RETURNED":"ABANDONED"}</span><h2>{pick(locale,"地下","Floor")} {result.floor}</h2><p>{pick(locale,`得点 ${result.score.toLocaleString()} ／ 討伐 ${result.kills} ／ 階層主 ${result.bosses}`,`Score ${result.score.toLocaleString()} / Kills ${result.kills} / Bosses ${result.bosses}`)}</p><small className="ranking-note">{pick(locale,"テストモードの記録はランキング対象外です。","Test Mode runs are excluded from rankings.")}</small></div>}
      <div className="setup"><details className="adventure-settings"><summary>{pick(locale,"職業・依頼を変更","Class and Request")}</summary><label>{translate(locale,"start.name")}<input value={name} maxLength={8} placeholder={translate(locale,"start.anonymous")} onChange={e=>setName(e.target.value)}/></label><p className="choose-label">{translate(locale,"start.chooseJob")}</p><div className="jobs">{(Object.keys(JOBS) as JobKey[]).map(k=>{const open=meta.unlocked.includes(k)||(testGate&&testPassword==="HYAKKEI100");return<button key={k} disabled={!open} aria-pressed={job===k} className={job===k?"selected":""} onClick={()=>open&&setJob(k)}><b>{JOBS[k].mark}</b><span>{jobText(locale,k,"name")}</span><small>{open?jobText(locale,k,"desc"):jobUnlockText(locale,k)}</small></button>})}</div><p className="choose-label">{translate(locale,"start.chooseQuest")}</p><div className="quest-list">{QUEST_KEYS.map(q=><button key={q} aria-pressed={quest===q} className={quest===q?"selected":""} onClick={()=>setQuest(q)}>{questText(locale,q)}</button>)}</div><small className="meta-note">{pick(locale,`称号：${titleFor(meta.mastery[job]??0)} ／ 熟練度 ${meta.mastery[job]??0}`,`Title: ${["Rookie Explorer","Mine Adept","Depth Regular","Beyond the Vistas"][(meta.mastery[job]??0)>=30?3:(meta.mastery[job]??0)>=15?2:(meta.mastery[job]??0)>=5?1:0]} / Mastery ${meta.mastery[job]??0}`)}</small>{meta.grave&&<small className="grave-note">{pick(locale,`墓標：地下${meta.grave.floor}階に遺品が残されている`,`Grave: lost gear remains on Floor ${meta.grave.floor}`)}</small>}<button className="primary start" onClick={start}>{translate(locale,"start.descend")}</button></details><button className="descent-entry" disabled={!canBeginDescent} onClick={beginDescent}><span>{pick(locale,"奈落降下","Abyss Descent")}</span><small>{availableDescentFloor===1?pick(locale,"階層主を倒すと開く","Defeat a boss to unlock"):!meta.unlocked.includes(job)?pick(locale,"通常で解放済みの職業を選択","Choose a normally unlocked job"):pick(locale,`風喰い傘で地下${availableDescentFloor}階へ`,`Glide to Floor ${availableDescentFloor}`)}</small></button><small className="descent-note">{availableDescentFloor===1?pick(locale,"最初の階層主を倒すと、短い降下ゲームで安全地点まで戻れるようになります。","Defeat your first boss to unlock a short descent game back to a safe depth."):pick(locale,"障害物を避けて成功すると、貸与装備で安全地点から再開できます。降下ルートの結果は総合ランキングに載りません。","Clear the obstacle course to resume from a safe depth with loaned gear. Descent-route runs are excluded from the global ranking.")}</small><button className="ranking-entry" onClick={openRanking}>{translate(locale,"start.ranking")}</button><button className="test-entry" onClick={()=>setShowTestRecord(true)}>{translate(locale,"start.testRecord")}</button><button className="test-mode-entry" aria-label={pick(locale,"テストモードを開く","Open test mode")} title={pick(locale,"テストモード","Test mode")} aria-expanded={testGate} onClick={()=>setTestGate(!testGate)}>T</button>{testGate&&<div className="test-gate"><label>{pick(locale,"パスワード","Password")}<input type="password" value={testPassword} onChange={e=>setTestPassword(e.target.value)} placeholder={pick(locale,"開発用","Developer")}/></label><label>{pick(locale,"開始階","Start floor")}<input type="number" min="1" max="100" value={testFloor} onChange={e=>setTestFloor(Number(e.target.value))}/></label><button className="primary" onClick={startTest}>{pick(locale,"最強状態で開始","Start Overpowered")}</button><button onClick={startTestNormal}>{pick(locale,"初期状態で開始","Start at Level 1")}</button><small>{testPassword&&testPassword!=="HYAKKEI100"?pick(locale,"パスワードが違います","Incorrect password"):pick(locale,"階層ジャンプ、全職業、最強状態、初期状態テストが有効になります","Enables all jobs, max power, and Level 1 test")}</small></div>}</div>
    </section>:paused?<section className="quick-start resume-panel">
      <p>{pick(locale,`地下${run.floor}階・${run.name}の冒険`,`${run.name} · Floor ${run.floor}`)}</p>
      <button className="primary" onClick={()=>setPaused(false)}>{pick(locale,"続きから","Continue")}</button>
      <button onClick={()=>setConfirmAbandon(true)}>{pick(locale,"冒険を諦める","Abandon Run")}</button>
    </section>:<>
      <section className="game-layout"><div className="game-card"><div className="floor-head"><span>{pick(locale,"地下","Floor")} <b>{run.floor}</b>{locale==="ja"&&" 階"}</span><span className="depth-region"><b>{depthTheme.mark} {depthTheme.name}</b><small>{jobText(locale,run.job,"name")}・{run.name}</small></span><span>{pick(locale,"得点","Score")} {score(run).toLocaleString()}</span></div>
        <div className="explore-vitals">
          <b>HP {run.hp}/{s?.maxHp}</b><b>MP {run.mp}/{s?.maxMp}</b>
          <b>{pick(locale,"回復薬","Potions")} {run.potions}/3</b>
        </div>
        <div className="map depth-map" role="grid" aria-label={pick(locale,`地下${run.floor}階・${depthTheme.name}の地図`,`Map of Floor ${run.floor}, ${depthTheme.name}`)}>
          {run.map.flatMap((row,y)=>row.map((tile,x)=>{
            const visible=run.seen[y][x];
            const enemy=run.enemies.find(e=>e.x===x&&e.y===y);
            const player=run.player.x===x&&run.player.y===y;
            const opened=run.opened.includes(y*W+x);
            const tileName=tile==="#"?"wall":tile===">"?"stairs":tile==="$"?"chest":tile==="S"?"shop":"floor";
            const omen=(x*7+y*11+run.floor*3)%29;
            const tappable=visible&&tile!=="#";
            return <div key={`${x}-${y}`} className={`tile t-${tileName} ${visible?"seen":"hidden"} ${tappable?"tap-target":""} omen-${omen%4}`} role="gridcell" tabIndex={tappable?0:-1} aria-label={tappable?pick(locale,`${x+1}列 ${y+1}行へ移動`,`Move to column ${x+1}, row ${y+1}`):undefined} onClick={tappable?()=>moveToTap(x,y):undefined} onKeyDown={event=>{if(tappable&&(event.key==="Enter"||event.key===" ")){event.preventDefault();moveToTap(x,y);}}}>
              {visible&&(player?<span className="pixel-player" aria-label={pick(locale,"探索者","Explorer")}><i/><i/><i/><i/><i/></span>:enemy?<span className={`map-monster species-${baseIndexForKind(enemy.kind,run.floor)%10} variant-${enemy.boss?3:(Number(monsterForBattle(enemy.kind,run.floor).id.slice(1))-1)%4} ${enemy.boss?"map-boss":""}`} aria-label={enemy.boss?pick(locale,"階層主","Boss"):pick(locale,"魔物","Monster")}><i/><i/><i/></span>:tile===">"?<span className="stairs-mark">▼</span>:tile==="$"&&!opened?<span className="chest-mark" aria-hidden="true"><i/><i/><i/></span>:tile==="S"?<span className="merchant-mark">{pick(locale,"商","$")}</span>:tile==="."&&omen===0?<span className="depth-ornament primary-ornament" aria-hidden="true">{depthTheme.ornaments[0]}</span>:tile==="."&&omen===7?<span className="depth-ornament secondary-ornament" aria-hidden="true">{depthTheme.ornaments[1]}</span>:"")}
            </div>;
          }))}
        </div>
        <div className="message"><i>◆</i><p>{runMessage}</p></div>
        <div className="dpad"><button aria-label={pick(locale,"上へ","Up")} onClick={()=>{cancelTapMove();move(0,-1)}}>▲</button><button aria-label={pick(locale,"左へ","Left")} onClick={()=>{cancelTapMove();move(-1,0)}}>◀</button><button aria-label={pick(locale,"下へ","Down")} onClick={()=>{cancelTapMove();move(0,1)}}>▼</button><button aria-label={pick(locale,"右へ","Right")} onClick={()=>{cancelTapMove();move(1,0)}}>▶</button></div>
      </div><aside className="status"><h2>{JOBS[run.job].mark} {jobText(locale,run.job,"name")}</h2><div className="meters"><GemGauge kind="hp" value={run.hp} max={s?.maxHp||1}/><GemGauge kind="mp" value={run.mp} max={s?.maxMp||1}/></div><StatusBadges statuses={run.statuses} locale={locale}/><div className="numbers"><span>LV <b>{run.level}</b></span><span>EXP <b>{run.exp}/{run.level*12}</b></span><span>{pick(locale,"攻撃","ATK")} <b>{s?.atk}</b></span><span>{pick(locale,"守備","DEF")} <b>{s?.def}</b></span><span>{pick(locale,"金貨","Gold")} <b>{run.gold}G</b></span><span>{pick(locale,"薬","Potions")} <b>{run.potions}/3</b></span></div><h3>{pick(locale,"道具袋","Item Pouch")} {run.testMode?"TEST":`${supplyCount(run.supplies)}/${SUPPLY_LIMIT}`}</h3><div className="supply-summary">{SUPPLY_IDS.filter(id=>(run.supplies[id]??0)>0).map(id=><span key={id}>{displaySupplyName(locale,id)} ×{run.supplies[id]}<button aria-label={pick(locale,`${supplyName(id)}を捨てる`,`Discard ${displaySupplyName(locale,id)}`)} onClick={()=>discardSupply(id)}>×</button></span>)}{!supplyCount(run.supplies)&&<small>{pick(locale,"空っぽ","Empty")}</small>}</div><h3>{pick(locale,"装備","Equipment")}</h3>{(["weapon","armor","accessory"] as GearKind[]).map(k=>{const item=run.equipment[k];return <p className="equip" key={k}><span>{k==="weapon"?pick(locale,"武器","Weapon"):k==="armor"?pick(locale,"防具","Armor"):pick(locale,"装飾","Accessory")}</span><b>{item?displayGearName(locale,item):translate(locale,"common.none")}</b>{item&&<small>{item.loaned?pick(locale,`貸与品・${displayGearEffect(locale,item)}`,`Loaned · ${displayGearEffect(locale,item)}`):displayGearEffect(locale,item)}</small>}</p>})}<h3>{pick(locale,"持ち物","Inventory")} {run.inventory.length}/8</h3><div className="bag">{run.inventory.length?run.inventory.map(i=><div key={i.uid}><span>{displayGearName(locale,i)}<small>{displayGearEffect(locale,i)}<br/>{pick(locale,"装備中と比較：","Vs equipped: ")}{displayGearDelta(locale,i,run.equipment[i.kind])}</small></span><button onClick={()=>equip(i.uid)}>{pick(locale,"装備","Equip")}</button>{run.phase==="shop"&&<button onClick={()=>sell(i.uid)}>{pick(locale,"売る","Sell")}</button>}<button className="discard" onClick={()=>discard(i.uid)}>{pick(locale,"捨てる","Discard")}</button></div>):<small>{pick(locale,"何も持っていない","Nothing carried")}</small>}</div><div className="run-management">
        <button onClick={()=>{
          cancelTapMove();
          const error=saveRecoverable(localStorage,RUN_KEY,RUN_BACKUP_KEY,run,normalizeRun);
          if(error){setRecoveryNotice(error);return;}
          setPaused(true);
        }}>{pick(locale,"保存してタイトルへ","Save and Exit to Title")}</button>
        <button className="abandon" onClick={()=>{cancelTapMove();setConfirmAbandon(true);}}>{pick(locale,"冒険を諦める","Abandon Run")}</button>
      </div></aside></section>
      {run.phase==="battle"&&run.battle&&<div className="overlay battle-overlay"><div className="modal battle" role="dialog" aria-modal="true" aria-labelledby="battle-enemy-name"><div className="battle-depth"><b>{depthTheme.mark} {depthTheme.name}</b><small>{pick(locale,"地下","Floor")} {run.floor}</small></div><div className="stalactites" aria-hidden="true"/><span className="modal-kicker">ENCOUNTER</span><div className={`battle-player-hud ${enemySlash?"enemy-hit":""}`}><div className="portrait"><span className="pixel-player"><i/><i/><i/><i/><i/></span></div><div className="battle-player-vitals"><strong>{run.name} <small>LV {run.level}・{jobText(locale,run.job,"name")}</small></strong><GemGauge kind="hp" value={shownPlayerHp??run.hp} max={s?.maxHp||1}/><GemGauge kind="mp" value={run.mp} max={s?.maxMp||1}/><StatusBadges statuses={run.statuses} locale={locale}/></div></div><div className={`monster species-${baseIndexForKind(run.battle.kind,run.floor)%10} variant-${(Number(run.battle.catalogId.slice(1))-1)%4} ${run.battle.boss?"king":""}`}><i/><i/><i/><i/><b>{run.battle.boss?pick(locale,"王","B"):pick(locale,"魔","M")}</b></div><h2 id="battle-enemy-name">{localizedBattleName(locale,monsterRecordFor(run.battle.catalogId),run.floor,run.battle.boss,run.battle.graveEater)}</h2>{battleTelegraph&&<div className="enemy-tactic"><span>{pick(locale,"固有の兆候","Tactical Tell")}</span><b>{battleTelegraph}</b>{run.battle.boss&&battleBossTactic?<small>{battleHint}　{pick(locale,"弱点：","Weak: ")}{battleBossTactic.weakness} / {pick(locale,"耐性：","Resists: ")}{battleBossTactic.resistance}</small>:battleKills>=3?<small>{pick(locale,"攻略：","Tactic: ")}{battleHint}</small>:battleKills>=1&&battleRecord?<small>{pick(locale,"弱点：","Weak: ")}{battleRecord.weakness} / {pick(locale,"耐性：","Resists: ")}{battleRecord.resistance}</small>:<small>{pick(locale,"討伐すると弱点を記録","Defeat it to reveal affinities")}</small>}</div>}<div className={`enemy-intent intent-${run.battle.intent}`}><small>{translate(locale,"battle.enemyNext")}</small><b>{forecast?.ailment?statusCopy(locale,forecast.ailment).name:intentCopy(locale,run.battle.intent).label}</b>
        <span>{forecast?.hit[1]?pick(locale,`被害 ${rangeText(forecast.hit)} ／ 防御で ${rangeText(forecast.guarded)}`,`Damage ${rangeText(forecast.hit)} · Guard ${rangeText(forecast.guarded)}`):intentCopy(locale,run.battle.intent).detail}
        {forecast?.ongoing?pick(locale,` ＋継続ダメージ ${forecast.ongoing}`,` + ${forecast.ongoing} ongoing`):""}</span></div><div className="enemy-label"><span>{pick(locale,"敵 HP","Enemy HP")}</span><b>{shownEnemyHp??run.battle.hp} / {run.battle.maxHp}</b></div><div className="enemy-hp"><i style={{width:`${(shownEnemyHp??run.battle.hp)/run.battle.maxHp*100}%`}}/></div><p className="battle-live-log" role="status">{runMessage}</p>
        <div className="battle-actions"><button onClick={()=>battleAction("attack")}>{translate(locale,"battle.attack")}</button><button className="guard-action" onClick={()=>battleAction("guard")}>{translate(locale,"battle.guard")}</button><button className={run.potions?"":"unavailable"} title={run.potions?undefined:pick(locale,"回復薬を持っていません","No Potions left")} onClick={()=>battleAction("potion")}><span>{translate(locale,"battle.potion")} ×{run.potions}</span>{!run.potions&&<small>{translate(locale,"battle.noItem")}</small>}</button></div>
        <details className="battle-options">
          <summary>{pick(locale,"技・道具・逃げる","Skills, items and escape")}</summary>
          {(rawBattleBossTactic?.trait??battleRecord?.trait)==="magicMirror"&&<p>{pick(locale,"この敵は属性魔法を反射する。攻撃か爆裂石が有効。","This foe reflects elemental magic. Use attacks or Blast Stones.")}</p>}
          {(rawBattleBossTactic?.trait??battleRecord?.trait)==="fireAbsorb"&&<p>{pick(locale,"この敵は炎を吸収して回復する。","This foe heals when hit with fire.")}</p>}
          <div className="battle-actions secondary-actions">{([0,1] as const).map(which=>{const cost=SKILL_COSTS[run.job][which],unavailable=run.mp<cost;return <button className={unavailable?"unavailable":""} title={unavailable?pick(locale,`MPが${cost}必要です`,`Requires ${cost} MP`):undefined} key={which} onClick={()=>battleAction(which===0?"skill1":"skill2")}><span>{jobText(locale,run.job,which===0?"skill1":"skill2")}</span><small>MP {cost}{unavailable?pick(locale,"・不足"," · Low"):""}</small></button>;})}<button className={`bomb-action ${run.bombs?"":"unavailable"}`} title={run.bombs?undefined:pick(locale,"爆裂石を持っていません","No Blast Stones left")} onClick={()=>battleAction("bomb")}><span>{translate(locale,"battle.bomb")} ×{run.bombs}</span>{!run.bombs&&<small>{translate(locale,"battle.noItem")}</small>}</button><button className="supply-action" onClick={()=>setShowBattleItems(current=>!current)}><span>{pick(locale,"道具袋","Item Pouch")} ×{supplyCount(run.supplies)}</span><small>{pick(locale,"5 / I で開閉","5 / I to toggle")}</small></button><button className={run.battle.boss?"unavailable":""} title={run.battle.boss?pick(locale,"階層主からは逃げられません","Cannot flee from a boss"):undefined} onClick={()=>battleAction("flee")}><span>{translate(locale,"battle.flee")}</span>{run.battle.boss&&<small>{pick(locale,"階層主から逃走不可","Boss: no escape")}</small>}</button></div></details>{showBattleItems&&<div className="battle-item-menu"><div><b>{pick(locale,"道具を選ぶ","Choose an item")}</b><button onClick={()=>setShowBattleItems(false)}>{translate(locale,"common.close")}</button></div>{SUPPLY_IDS.map(id=>{const item=itemById(id)!,copy=localizedItem(locale,item),reason=displaySupplyReason(locale,run,id);return <button key={id} className={reason?"unavailable":""} disabled={Boolean(reason)} title={reason||copy.effect} onClick={()=>useSupply(id)}><b>{copy.name} ×{run.supplies[id]??0}</b><small>{reason||copy.effect}</small></button>})}</div>}</div></div>}
      {run.phase==="shop"&&<div className="overlay"><div className="modal shop"><span className="modal-kicker">SAFE ROOM</span><h2>{pick(locale,"坑道商人","Tunnel Merchant")}</h2><p>{pick(locale,"「金貨は命より軽い。使えるうちに使いな」","“Gold weighs less than life. Spend it while you can.”")}</p><div className="shop-message">◆ {runMessage}</div><div className="wares">{offers.map(i=>{const blocked=shopBlocked(i);return <button key={i.id} disabled={blocked} title={blocked?pick(locale,"持ち物がいっぱいです。装備を捨てるか売ると購入できます。","Inventory full. Discard or sell gear before buying."):undefined} onClick={()=>setPendingPurchase(i)}><span>{displayGearName(locale,i)}<small>{blocked?pick(locale,"持ち物がいっぱい","Inventory full"):`${displayGearEffect(locale,i)} / ${pick(locale,"比較：","Compare: ")}${displayGearDelta(locale,i,run.equipment[i.kind])}`}</small></span><b>{i.price}G</b></button>;})}<button disabled={!run.shopPotionAvailable||run.potions>=3} onClick={()=>setPendingPurchase("potion")}><span>{translate(locale,"battle.potion")}<small>{!run.shopPotionAvailable?pick(locale,"売り切れ","Sold out"):run.potions>=3?pick(locale,"所持上限 3/3","Limit 3/3"):pick(locale,`所持 ${run.potions}/3・在庫1`,`Held ${run.potions}/3 · Stock 1`)}</small></span><b>{potionPrice}G</b></button></div>{run.inventory.length>0&&<details className="shop-inventory">
        <summary>{pick(locale,"持ち物を売る","Sell from inventory")} · {run.inventory.length}/8</summary>
        <ul>{run.inventory.map(item=><li key={item.uid}>
          <span>{displayGearName(locale,item)} <small>{displayGearDelta(locale,item,run.equipment[item.kind])}</small></span>
          <button disabled={item.loaned} onClick={()=>sell(item.uid)}>{pick(locale,"売る","Sell")} {Math.floor(item.price/2)}G</button>
        </li>)}</ul>
      </details>}{pendingPurchase&&<div className="purchase-confirm"><strong>{pick(locale,`${pendingPurchase==="potion"?"回復薬":pendingPurchase.name}を買いますか？`,`Buy ${pendingPurchase==="potion"?"Potion":displayGearName(locale,pendingPurchase)}?`)}</strong><small>{pendingPurchase==="potion"?pick(locale,"最大HPの45%（最低18HP）回復。戦闘中に使うと反撃を受けます。","Restores 45% max HP (at least 18). The enemy still acts when used in battle."):<>{displayGearEffect(locale,pendingPurchase)}<br/>{pick(locale,"現在装備と比較：","Vs equipped: ")}{displayGearDelta(locale,pendingPurchase,run.equipment[pendingPurchase.kind])}<br/>{pick(locale,"購入後、すぐに装備します。今の装備は持ち物へ移ります。","Equipped immediately. Current gear moves to inventory.")}</>}</small><div><button className="primary" onClick={purchase}>{pick(locale,"はい・買う","Buy")}</button><button onClick={()=>setPendingPurchase(null)}>{pick(locale,"いいえ","Cancel")}</button></div></div>}<button className="primary" onClick={()=>{setPendingPurchase(null);setRun(g=>g?{...g,phase:"explore",message:"買い物を終え、暗闇へ戻った。"}:g)}}>{pick(locale,"探索へ戻る","Return to Exploration")}</button></div></div>}
      {run.phase==="bossChoice"&&<div className="overlay"><div className="modal choice milestone-choice"><span className="modal-kicker">MILESTONE</span><h2>{pick(locale,"帰還の碑","Stone of Return")}</h2><p>{pick(locale,"ここまでの記録を刻み、地上へ帰ることができる。","You may record this run and return to the surface.")}<br/>{pick(locale,"その先にも、階段は続いている。","The stairs continue deeper.")}</p><button className="primary continue-descent" onClick={()=>{setConfirmReturn(false);setRun(g=>g?enterFloor(g,g.floor+1):g)}}>{pick(locale,"さらに深く潜る","Continue Deeper")}</button>{!confirmReturn?<button className="return-request" onClick={()=>setConfirmReturn(true)}>{pick(locale,"地上へ帰還する（確認）","Return to Surface (Confirm)")}</button>:<div className="return-confirm" role="alert"><b>{pick(locale,"本当に冒険を終えて帰還しますか？","End this run and return to the surface?")}</b><small>{pick(locale,"この冒険を終了し、今回の結果を表示します。","This ends the run and takes you to the results.")}</small><div><button className="danger-confirm" onClick={()=>finish("return")}>{pick(locale,"帰還を確定する","Confirm Return")}</button><button onClick={()=>setConfirmReturn(false)}>{pick(locale,"潜行を続ける","Keep Exploring")}</button></div></div>}</div></div>}
      {run.phase==="relicChoice"&&<div className="overlay"><div className="modal choice relic-choice"><span className="modal-kicker">BOSS RELIC</span><h2>{pick(locale,"遺物を選ぶ","Choose a Relic")}</h2><p>{pick(locale,"階層主の残した加護。今回の冒険だけ、深層へ力を貸す。","A boss's lingering blessing, active only for this run.")}</p><div className="relic-offers">{relicOffers(run).map(item=>{const copy=localizedItem(locale,item);return <button key={item.id} onClick={()=>setRun(g=>g?{...g,relics:g.relics.includes(item.id)?g.relics:[...g.relics,item.id],phase:"bossChoice",message:`遺物「${item.name}」を得た。${relicDescription[item.id]}`} :g)}><b>◆ {copy.name}</b><small>{copy.effect}</small></button>})}{!relicOffers(run).length&&<button onClick={()=>setRun({...run,phase:"bossChoice"})}>{pick(locale,"すべての遺物を所持・先へ進む","All relics collected · Continue")}</button>}</div></div></div>}
      {run.phase==="recoveryChoice"&&<div className="overlay"><div className="modal choice relic-choice"><span className="modal-kicker">GRAVE RECOVERY</span><h2>{pick(locale,"遺品を1つ回収","Recover One Lost Item")}</h2><p>{pick(locale,"持ち帰れるのは一品だけだ。","Only one item can be reclaimed.")}</p>{run.inventory.length>=8&&<div className="recovery-full"><p>{pick(locale,"持ち物がいっぱいです。不要な品を1つ捨てると回収できます。","Inventory full. Discard one item to reclaim your gear.")}</p>{run.inventory.map(item=><button key={item.uid} onClick={()=>discard(item.uid)}>{displayGearName(locale,item)} · {pick(locale,"捨てる","Discard")}</button>)}</div>}<div className="relic-offers">{run.recovery.map(item=><button key={item.uid} disabled={run.inventory.length>=8} onClick={()=>{const next=recoverGraveItem(run,item.uid);if(next===run)return;setRun(next);setMeta(current=>({...current,grave:null}));}}><b>{displayGearName(locale,item)}</b><small>{pick(locale,"装備として持ち物へ戻す","Return it to your inventory")}</small></button>)}</div></div></div>}
      {run.phase==="ending"&&<div className="overlay"><div className="modal choice ending"><span className="modal-kicker">THE HUNDREDTH VISTA</span><h2>{pick(locale,"地下百景、踏破","The Hundred Vistas Conquered")}</h2><p>{pick(locale,"百の景色は静まり、あなたの足音だけが地上へ続く。","The hundred vistas fall silent. Only your footsteps climb toward the surface.")}<br/>{pick(locale,"失った者たちの灯が、帰り道を照らしている。","The lights of the lost illuminate your way home.")}</p><strong>{pick(locale,"「百景を越えた者」","“Beyond the Vistas”")}</strong><button className="primary" onClick={()=>finish("clear")}>{pick(locale,"地上へ帰る","Return to the Surface")}</button></div></div>}
    </>}
    <footer>{pick(locale,"操作：タップ・クリック / 矢印キー / WASD / 画面の十字キー　・　戦闘：1 攻撃 / 2 防御 / 3・4 技 / 5・I 道具 / Q 薬 / E 爆裂石 / R 逃走　・　冒険中は自動保存","Move: tap/click / arrows / WASD / pad · Battle: 1 Attack / 2 Guard / 3–4 Skills / 5 or I Items / Q Potion / E Blast Stone / R Flee · Auto-save enabled")}　<button onClick={()=>setShowBestiary(true)}>{pick(locale,"モンスター","Monsters")} {MONSTER_CATALOG.filter(monster=>Object.prototype.hasOwnProperty.call(meta.bestiary,monster.id)).length}/100</button><button onClick={()=>setShowItemList(true)}>{pick(locale,"アイテム","Items")} 100</button><button onClick={resetGuides}>{pick(locale,"案内をもう一度","Replay Guide")}</button>{run?.testMode&&<><button onClick={()=>jumpTestFloor(run.floor,true)}>TEST: {pick(locale,"最強化","MAX POWER")}</button><button onClick={()=>{const value=window.prompt(pick(locale,"移動先の階層（1〜100）","Destination floor (1–100)"),String(run.floor));if(value!==null)jumpTestFloor(Number(value));}}>TEST: {pick(locale,"階層ジャンプ","FLOOR JUMP")}</button></>}<small className="analytics-note">{pick(locale,"匿名のアクセス集計を使用しています","Anonymous web analytics enabled")}</small></footer>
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
    {guideContent&&!paused&&!confirmAbandon&&<aside className={`guide-tip guide-${guideStep}`} role="status" aria-live="polite"><span>FIRST DESCENT</span><h2>{guideContent.title}</h2><p>{guideContent.body}</p><div><button className="primary" onClick={dismissGuide}>{pick(locale,"わかった","Got it")}</button><button onClick={skipGuides}>{pick(locale,"案内を終了","End guide")}</button></div></aside>}
    {showBestiary&&<Bestiary meta={meta} locale={locale} onClose={()=>setShowBestiary(false)}/>}
    {showItemList&&<ItemList meta={meta} locale={locale} onClose={()=>setShowItemList(false)}/>}
    {showUpdateHistory&&<div className="overlay"><div className="modal update-history"><button className="bestiary-close" onClick={()=>setShowUpdateHistory(false)}>{translate(locale,"common.close")}</button><span className="modal-kicker">CHRONICLE OF UPDATES</span><h2>{pick(locale,"更新履歴","Update History")}</h2><div>{locale==="en"?<article><span>2026.07.25</span><h3>English Edition</h3><p>Core exploration, combat, shops, archives, rankings, guidance, and all 100 floors are now playable in English.</p><ul><li>Use the JP / EN button at any time without changing save data.</li><li>Open /en/ to enter directly in English.</li><li>Continue Deeper is now the primary milestone action; returning requires confirmation.</li></ul></article>:UPDATE_NOTES.map(note=><article key={`${note.date}-${note.title}`}><span>{note.date}</span><h3>{note.title}</h3><p>{note.summary}</p><ul>{note.details.map(detail=><li key={detail}>{detail}</li>)}</ul></article>)}</div></div></div>}
    {descent&&!run&&<DescentGame initial={descent} locale={locale} onClose={()=>setDescent(null)} onLand={landDescent} onSound={kind=>beep(kind==="hit"?90:880,.1,.025,kind==="hit"?"sawtooth":"triangle")}/>}
    {showRanking&&<div className="overlay"><div className="modal ranking-modal"><button className="bestiary-close" onClick={()=>setShowRanking(false)}>{translate(locale,"common.close")}</button><span className="modal-kicker">UNDERGROUND RECORDS</span><h2>{translate(locale,"start.ranking")}</h2><p>{pick(locale,"通常ルートの記録を、希望する人が公開できます。","You can choose to publish your completed standard-route result.")}</p>{result&&!result.testMode&&<RunResultCard result={result} meta={meta} locale={locale} compact onRetry={()=>{setShowRanking(false);start();}}/>} {result?.route==="normal"&&!result.testMode&&rankingAvailable()&&!rankingSubmitted&&
        <button className="primary" onClick={()=>void sendRanking()}>{pick(locale,`「${result.name}」の成績を公開する`,`Publish ${result.name}’s result`)}</button>}
      {rankingStatus&&<small className="ranking-status">{rankingStatus}</small>}{rankingEntries.length>0&&<ol className="ranking-list">{rankingEntries.map(entry=><li className={entry.highlighted?"ranking-current":""} key={entry.id}><b>{entry.rank}</b><span><strong>{entry.highlighted&&entry.rank>100?pick(locale,"今回の記録：","Your result: "):""}{entry.name}</strong><small>{jobText(locale,entry.job as JobKey,"name")} / {entry.floor}{pick(locale,"階","F")} / {entry.result==="clear"?pick(locale,"踏破","Clear"):entry.result==="return"?pick(locale,"帰還","Return"):entry.result==="abandon"?pick(locale,"中断","Abandon"):pick(locale,"死亡","Dead")}</small></span><em>{entry.score.toLocaleString()}<small>{pick(locale,"点"," pts")}</small></em></li>)}</ol>}{!rankingAvailable()&&<small className="ranking-note">{pick(locale,"公開準備中です。ゲーム内の記録や匿名テスト記録は外部送信されません。","Ranking service is not configured. Game saves and private playtest records are never sent.")}</small>}</div></div>}
    {showTestRecord&&<div className="overlay"><div className="modal test-record"><span className="modal-kicker">PRIVATE PLAYTEST RECORD</span><h2>{pick(locale,"匿名テスト記録","Private Playtest Record")}</h2><p>{pick(locale,"この記録はこの端末内だけに保存されています。名前・メール・位置情報は含まれず、自動送信もされません。","Stored only on this device. It contains no name, email, or location and is never sent automatically.")}</p><div className="test-metrics"><span>{pick(locale,"プレイ回数","Runs")} <b>{telemetry.runs}</b></span><span>{pick(locale,"最高到達","Best floor")} <b>{telemetry.maxFloor}F</b></span><span>{pick(locale,"利用日数","Active days")} <b>{telemetry.activeDays.length}</b></span><span>{pick(locale,"死亡","Deaths")} <b>{telemetry.outcomes.dead}</b></span><span>{pick(locale,"帰還","Returns")} <b>{telemetry.outcomes.return}</b></span><span>{pick(locale,"踏破","Clears")} <b>{telemetry.outcomes.clear}</b></span></div><div className="floor-metrics"><b>{pick(locale,"到達記録","Floor records")}</b>{[10,30,50,70,90,100].map(f=><small key={f}>{f}F: {telemetry.floorReached[String(f)]??0}</small>)}</div><button className="primary" onClick={copyTestRecord}>{copiedTestRecord?pick(locale,"コピーしました","Copied"):pick(locale,"匿名記録をコピー","Copy private record")}</button><small>{pick(locale,"コピーした内容を開発者へ送ると、難易度・職業別の到達率を確認できます。","Send the copied text to the developer to help compare difficulty and class performance.")}</small><button onClick={()=>setShowTestRecord(false)}>{translate(locale,"common.close")}</button></div></div>}
  </main>;
}

export default function Home(){return <GameErrorBoundary><Game/></GameErrorBoundary>;}
