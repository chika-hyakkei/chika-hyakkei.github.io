import { BOSS_TACTICS, monsterRecordFor, damageMultiplierFor, type DamageKind, type MonsterTrait } from "./monsters.ts";
import { weaponStyleFor } from "./items.ts";
import { retreatEnemyAfterEscape } from "./escape.ts";
import { stats, INTENTS, statusName, statusFor, statusDamage, statusText, nextIntentFor, nextRandom, passivePower, supplyName, supplyUnavailableReason } from "./game-rules.ts";
import { masteryArtFor, skillCost, type MasteryArt } from "./skills.ts";
import type { Run, BattleEnemy, OwnedGear, SupplyId, StatusKind, FinishDetail, GameNotice, EnemyIntent, CombatImpact } from "./game-types.ts";
import type { BattleCommand } from "./battle-presentation.ts";
import type { LostSupply } from "./grave-supplies.ts";
export type BattleResolution={run:Run;victory:BattleEnemy|null;death:FinishDetail|null};
const queueEnemyTurn=(g:Run,b:BattleEnemy,message:string,skip=false):Run=>({...g,battle:b,message,pendingEnemyTurn:{battle:b,message,skip}});

export const victoryRun=(g:Run,b:BattleEnemy,graveItems:OwnedGear[]=[],graveSupplies:LostSupply[]=[]):Run=>{if(b.graveEater)return{...g,phase:graveItems.length||graveSupplies.length?"recoveryChoice":"explore",battle:null,pendingEnemyTurn:null,enemies:g.enemies.filter(e=>e.id!==b.id),recovery:graveItems,recoverySupplies:graveSupplies,message:"遺品喰らいを倒した！"};const exp=g.exp+b.exp;let level=g.level;let remain=exp;let hp=g.hp,mp=g.mp;while(remain>=level*12){remain-=level*12;level++;hp+=5;mp+=2;}const bosses=g.bosses+(b.boss?1:0),combo=g.combo+1,echo=combo%3===0,final=b.boss&&g.floor===100;const echoHeal=echo?Math.ceil(stats(g).maxHp*.15):0,bloodHeal=g.relics?.includes("r1")?4:0,gold=Math.ceil(b.gold*(g.relics?.includes("r2")?1.15:1));hp=Math.min(stats({...g,level}).maxHp,hp+echoHeal+bloodHeal);mp=Math.min(stats({...g,level}).maxMp,mp);const gotBomb=echo&&g.bombs<2;const next={...g,relics:final?[...new Set([...g.relics,"r10"])]:g.relics,phase:(final?"ending":b.boss?"relicChoice":"explore") as Run["phase"],battle:null,pendingEnemyTurn:null,enemies:g.enemies.filter(e=>e.id!==b.id),gold:g.gold+gold,totalGold:g.totalGold+gold,kills:g.kills+1,bosses,combo,bombs:gotBomb?g.bombs+1:g.bombs,level,exp:remain,hp,mp,message:final?"百景の奈落王は霧となって消えた。地下百景、踏破。":`${b.name}を倒した！ ${gold}Gを得た。${bloodHeal?` 血の杯でHPを${bloodHeal}回復。`:""}${echo?` 魂火連鎖！ HPを${echoHeal}回復${gotBomb?"、爆裂石を得た":""}。`:""}${b.boss?" 遺物を1つ選べ。":""}${level>g.level?` レベル${level}へ！`:""}`};return next;};

const affinityImpact=(multiplier:number):CombatImpact|undefined=>multiplier>1?"weak":multiplier<1?"resisted":undefined;
const mageInterrupts=(skill:0|1,intent:EnemyIntent,trait:MonsterTrait)=>
  skill===1?intent==="attack":trait==="regenerate"&&(intent==="guard"||intent==="charge");
const mageGuardFocus=(run:Run,enemy:BattleEnemy,maxMp?:number)=>
  run.job==="mage"&&enemy.intent==="heavy"?Math.min(1,Math.max(0,(maxMp??stats(run).maxMp)-run.mp)):0;
const finalFirstCharge=BOSS_TACTICS[100].pattern.indexOf("charge");
const isFinalFocusWindow=(run:Run,enemy:BattleEnemy)=>
  run.floor===100&&enemy.boss&&enemy.intent==="charge"&&enemy.turn===(enemy.phaseStartTurn??finalFirstCharge);
const finalGuardFocus=(run:Run,enemy:BattleEnemy,maxMp:number)=>
  isFinalFocusWindow(run,enemy)?Math.max(0,Math.min(18,maxMp-run.mp)):0;

export function mageSpellHint(run:Run,skill:0|1){
  if(run.job!=="mage"||!run.battle)return null;
  if(masteryArtFor(run,skill)?.id==="stone-shot")return null;
  const enemy=run.battle,trait=(enemy.boss?BOSS_TACTICS[run.floor]?.trait:undefined)??monsterRecordFor(enemy.catalogId).trait;
  if(trait==="magicMirror")return "reflect";
  if(skill===0&&trait==="fireAbsorb")return "absorb";
  return mageInterrupts(skill,enemy.intent,trait)?"interrupt":null;
}

function masteryEffect(art:MasteryArt,run:Run,next:Run,enemy:BattleEnemy,st:ReturnType<typeof stats>){
  const weapon=(multiplier:number)=>Math.max(1,Math.floor(st.atk*multiplier)-enemy.def);
  const message=art.ja+"！";
  switch(art.id){
    case "flank-cut":return {message,damage:weapon(1.55),guardScale:.79};
    case "trip-strike":return {message,damage:weapon(.9),skip:enemy.intent==="attack"};
    case "cleanse":{
      next.statuses=run.statuses.filter(s=>s.kind!=="poison"&&s.kind!=="bleed");
      const removed=run.statuses.length-next.statuses.length;
      const heal=removed?Math.max(0,Math.min(6+run.level,st.maxHp-run.hp)):0;
      next.hp+=heal;
      if(!removed)next.guard=.32;
      return {message:removed?`${message} 毒・出血を解除、HPが${heal}回復。`:`${message} 身を守る。`,damage:0};
    }
    case "stone-shot":return {message,damage:7+run.level*3,kind:"strike" as const};
    case "shield-cut":next.guard=.62;return {message,damage:weapon(.85)};
    case "seal-light":return {message,damage:12+Math.floor(run.level*4.7),kind:"holy" as const,skip:enemy.intent==="status"};
    case "draw-parry":if(enemy.intent==="heavy")next.guard=.66;return {message,damage:weapon(1.35)};
    case "frost-draught":return {message,damage:Math.max(12,Math.ceil(enemy.maxHp*.26)+Math.floor(run.floor*.6)),kind:"ice" as const,skip:enemy.intent==="attack"};
  }
}

function preparePotion(run:Run,maxHp:number):{kind:"empty"}|{kind:"full"}|{kind:"use";heal:number;run:Run}{
  if(run.potions<=0)return {kind:"empty"};
  if(run.hp>=maxHp&&!run.statuses.length)return {kind:"full"};
  const heal=Math.max(0,Math.min(Math.max(18,Math.ceil(maxHp*.45)),maxHp-run.hp));
  return {kind:"use",heal,run:{...run,hp:run.hp+heal,potions:run.potions-1,statuses:[]}};
}

function withBattleNotice(old:Run,next:Run,command:string,enemyIntent:EnemyIntent|undefined,victory:boolean,dead:boolean,impact?:CombatImpact,interrupted=false):Run {
  if(next===old||(next.notice?.type==="message"&&next.notice!==old.notice))return next;
  const notice:GameNotice={type:"combat",command,enemyIntent,impact,interrupted:interrupted||undefined,
    playerDamage:Math.max(0,old.hp-next.hp),enemyDamage:Math.max(0,(old.battle?.hp??0)-(next.battle?.hp??0)),
    healing:Math.max(0,next.hp-old.hp),enemyHealing:Math.max(0,(next.battle?.hp??0)-(old.battle?.hp??0)),
    mpChange:next.mp-old.mp,status:next.statuses.map(s=>s.kind),victory,dead};
  if(command==="enemy"&&old.notice?.type==="combat"){
    notice.impact=old.notice.impact;
    notice.command=old.notice.command;notice.playerDamage+=old.notice.playerDamage;notice.enemyDamage+=old.notice.enemyDamage;
    notice.healing+=old.notice.healing;notice.enemyHealing+=old.notice.enemyHealing;notice.mpChange+=old.notice.mpChange;
  }
  return {...next,notice};
}

export function resolveBattleAction(g:Run,mode:BattleCommand,graveItems:OwnedGear[]=[],graveSupplies:LostSupply[]=[]):BattleResolution{
  let victory:BattleEnemy|null=null,death:FinishDetail|null=null;
  let impact:CombatImpact|undefined;
  const win=(run:Run,battle:BattleEnemy):Run=>{victory=battle;return victoryRun(run,battle,graveItems,graveSupplies);};
  const act=(g:Run):Run=>{if(!g||g.phase!=="battle"||!g.battle||g.pendingEnemyTurn)return g;let b={...g.battle},next={...g},message="";const st=stats(g),record=monsterRecordFor(b.catalogId),bossTactic=b.boss?BOSS_TACTICS[g.floor]:undefined,trait=bossTactic?.trait??record.trait,affinityTarget=bossTactic??record;let [r,seed]=nextRandom(g.seed);next.seed=seed;if(mode!=="potion"&&g.statuses.some(status=>status.kind==="paralysis")&&r<.28)return queueEnemyTurn(next,b,"麻痺で体が動かない！");if(mode==="guard"){next.guard=.4;const focus=finalGuardFocus(g,b,st.maxMp);next.mp+=focus;return queueEnemyTurn(next,b,focus?`防御しながら息を整え、MPを${focus}回復。`:"防御の構え。");}if(mode==="potion"){const potion=preparePotion(g,st.maxHp);if(potion.kind==="empty")return{...g,message:"回復薬を持っていない。",notice:{type:"message",en:"No Potions left."}};if(potion.kind==="full")return{...g,message:"HPは満タンで、状態異常もない。",notice:{type:"message",en:"HP is full and you have no ailments."}};return queueEnemyTurn({...potion.run,seed},b,`回復薬でHPを${potion.heal}回復した。`);}if(mode==="bomb"){if(g.bombs<=0)return{...g,message:"爆裂石を持っていない。"};next.bombs--;const baseDamage=Math.max(24,Math.ceil(b.maxHp*.38)+g.floor),guardScale=b.intent==="guard"?(trait==="shell"?.18:trait==="shieldWall"?.25:.55):1,affinity=damageMultiplierFor(affinityTarget,"blast"),damage=Math.max(1,Math.floor(baseDamage*affinity*guardScale));impact=affinityImpact(affinity);b.hp-=damage;if(b.hp<=0)return win(next,b);return queueEnemyTurn(next,b,`爆裂石が砕け、${damage}の傷を与えた！${affinity>1?" 弱点を突いた！":""}${guardScale<1?" 敵の防御に阻まれた。":""}`);}if(mode==="flee"){if(b.boss)return{...g,message:"階層主からは逃げられない！"};if(r<.65+(g.job==="thief"?.2:0))return{...g,phase:"explore",battle:null,pendingEnemyTurn:null,enemies:retreatEnemyAfterEscape(g.map,g.player,g.enemies,b.id),message:"闇へ身を隠し、敵を振り切った。"};return queueEnemyTurn(next,b,"逃げ道を塞がれた！");}
    let damage=0,skip=false,masteryGuardScale:number|undefined,damageKind:DamageKind=weaponStyleFor(g.equipment.weapon);if(mode==="attack"){damage=Math.max(1,st.atk-b.def+Math.floor(r*4));message=`${g.name}の攻撃。`;}else{const which=mode==="skill1"?0:1;const cost=skillCost(g,which);if(g.mp<cost)return{...g,message:"MPが足りない。"};next.mp-=cost;
      const art=masteryArtFor(g,which);
      if(art){const effect=masteryEffect(art,g,next,b,st);damage=effect.damage;damageKind=effect.kind??damageKind;skip=effect.skip??false;masteryGuardScale=effect.guardScale;message=effect.message;}
      else {if(g.job==="warrior"){if(which===0){damage=Math.max(1,Math.floor(st.atk*1.8)-b.def);message=`強打！`;}else{next.guard=.35;message="盾を構え、次の攻撃に備えた。";}}if(g.job==="thief"){if(which===0){damage=Math.max(2,Math.floor(st.atk*1.45)-b.def);message="連撃！";if(b.intent==="attack"){next.guard=.65;message+=" 足運びで通常攻撃をかわす。";}}else{const gain=4+g.floor;next.gold+=gain;next.totalGold+=gain;message=`${gain}Gを盗んだ。`;}}if(g.job==="priest"){if(which===0){const heal=Math.min(12+g.level*3,st.maxHp-g.hp);next.hp+=heal;message=`治療の祈り。HPが${heal}回復。`;}else{next.guard=.3;message="守りの祈りが身を包む。";}}if(g.job==="mage"){damage=which===0?10+g.level*4:7+g.level*3;damageKind=which===0?"fire":"ice";skip=mageInterrupts(which,b.intent,trait);message=which===0?"火球が弾けた！":"氷結が走った！";}if(g.job==="knight"){if(which===0){damage=Math.max(2,Math.floor(st.atk*1.4)-b.def);damageKind="strike";skip=r<.3;message=`盾打ち！`;}else{next.guard=.2;message="鉄壁の構えを取った。";}}if(g.job==="sage"){if(which===0){const heal=Math.min(20+g.level*4,st.maxHp-g.hp);next.hp+=heal;message=`大治療。HPが${heal}回復。`;}else{damage=14+g.level*5;damageKind="lightning";message=`雷撃が落ちた！`;}}if(g.job==="samurai"){if(which===0){damage=Math.max(3,Math.floor(st.atk*2.1)-b.def);message="居合斬り！";}else{next.guard=.22;message="見切りの構え。次の一撃を読む。";}}if(g.job==="alchemist"){if(which===0){damage=Math.max(24,Math.ceil(b.maxHp*.42)+g.floor);damageKind="blast";message="爆薬調合が炸裂した！";}else{const heal=Math.min(16+g.level*3,st.maxHp-next.hp);next.hp+=heal;next.mp=Math.min(st.maxMp,next.mp+3);next.statuses=[];message=`再生調合。HPが${heal}回復し、状態異常を洗い流した。`;}}}}
    if(damage>0&&g.statuses.some(status=>status.kind==="blind")&&r<.32){damage=0;impact="missed";message="暗闇で攻撃を外した！";}else if(damage>0&&trait==="fireAbsorb"&&damageKind==="fire"){const absorbed=Math.min(b.maxHp-b.hp,Math.max(1,Math.ceil(damage*.65)));b.hp+=absorbed;damage=0;impact="absorbed";message=`${b.name}は炎を吸収し、HPを${absorbed}回復した！`;}else if(damage>0&&trait==="magicMirror"&&(["fire","ice","lightning","holy"] as DamageKind[]).includes(damageKind)){const reflected=Math.max(1,Math.ceil(damage*.3));next.hp=Math.max(0,next.hp-reflected);damage=0;impact="reflected";message=`${b.name}の鏡面が魔法を反射。${g.name}は${reflected}の傷！`;if(next.hp<=0){const deathMessage=`${message} 反射で倒れた……`;death={cause:"reflect",intent:b.intent};return{...next,hp:0,battle:b,message:deathMessage};}}else if(damage>0){const affinity=damageMultiplierFor(affinityTarget,damageKind),flurry=g.job==="thief"&&mode==="skill1",guardScale=b.intent==="guard"?(masteryGuardScale??(flurry?.85:trait==="shell"?.18:trait==="shieldWall"?.25:.55)):1,lastStand=passivePower(g,"lastStand"),criticalChance=passivePower(g,"critical")+(g.relics?.includes("r6")?18:0);let combatNote="";impact=affinityImpact(affinity);damage=Math.max(1,Math.floor(damage*affinity*guardScale));if(lastStand&&g.hp/st.maxHp<=.35){damage=Math.ceil(damage*(1+lastStand/100));combatNote+=` 瀕死強化！`;}if(criticalChance&&r<criticalChance/100){damage=Math.ceil(damage*1.75);combatNote+=` 会心！`;}if(affinity>1)combatNote+=` 弱点を突いた！`;else if(affinity<1)combatNote+=` 耐性に阻まれた。`;if((flurry||masteryGuardScale!==undefined)&&b.intent==="guard")combatNote+=" 守りの隙を突いた！";else if(guardScale<1)combatNote+=trait==="shell"||trait==="shieldWall"?` 強固な守りにほぼ弾かれた。`:` 防御で軽減された。`;if((trait==="curseCounter"||trait==="bleedCounter")&&b.intent==="guard"){const counterKind=trait==="curseCounter"?"curse":"bleed";next.statuses=[...next.statuses.filter(status=>status.kind!==counterKind),{kind:counterKind,turns:3}];combatNote+=` ${counterKind==="curse"?"呪い":"出血"}の反撃を受けた。`; }const vampire=passivePower(g,"vampire"),mpFlow=passivePower(g,"mpFlow"),healed=vampire?Math.min(st.maxHp-next.hp,Math.max(1,Math.floor(damage*vampire/100))):0,restoredMp=mpFlow?Math.min(st.maxMp-next.mp,mpFlow):0;if(healed){next.hp+=healed;combatNote+=` 吸血でHP${healed}回復。`;}if(restoredMp){next.mp+=restoredMp;combatNote+=` MP循環で${restoredMp}回復。`;}message+=` ${damage}の傷。${combatNote}`;}
    b.hp-=damage;if(b.hp>0&&trait==="split"&&!b.traitUsed&&b.hp<=b.maxHp*.5){const restored=Math.ceil(b.maxHp*.28);b.hp=Math.min(b.maxHp,b.hp+restored);b.traitUsed=true;message+=` 苔スライムが分裂し、HPを${restored}戻した！`;}if(b.hp<=0)return win(next,b);return queueEnemyTurn(next,b,message,skip&&damage>0);};
  const next=act(g);
  return {run:withBattleNotice(g,next,mode,undefined,Boolean(victory),Boolean(death),impact),victory,death};
}

function incomingAttack(run: Run, enemy: BattleEnemy, guard: number, variance: number) {
  const multiplier=INTENTS[enemy.intent].multiplier;
  if(!multiplier)return 0;
  const trait=(enemy.boss?BOSS_TACTICS[run.floor]?.trait:undefined)??monsterRecordFor(enemy.catalogId).trait;
  const {def,maxHp}=stats(run);
  const defense=trait==="armorPierce"?Math.floor(def*.45):def;
  const curse=run.statuses.some(status=>status.kind==="curse")?1.25:1;
  const attackScale=trait==="multiHit"&&enemy.intent==="attack"?1.14:trait==="tripleHit"&&enemy.intent==="attack"?1.22:trait==="flameSurge"&&enemy.intent==="heavy"?1.18:trait==="execute"&&run.hp/maxHp<=.35?1.3:1;
  return Math.max(1,Math.floor((enemy.atk*multiplier-defense)*guard*curse*attackScale)+variance);
}

function hpAfterEnemyTurn(run:Run,enemy:BattleEnemy){
  const hitMin=incomingAttack(run,enemy,run.guard||1,0),hitMax=incomingAttack(run,enemy,run.guard||1,2);
  const activeDot=statusDamage(run.statuses);
  const least=hitMin+activeDot,most=hitMax+activeDot;
  return {after:[Math.max(0,run.hp-most),Math.max(0,run.hp-least)] as const,
    enemyCanStrike:hitMax>0,openWindow:(enemy.intent==="guard"||enemy.intent==="charge")&&activeDot===0,
    danger:least>=run.hp?"fatal":most>=run.hp?"risky":"safe"} as const;
}

export function forecastEnemyTurn(run:Run) {
  const enemy=run.battle;
  if(!enemy)return null;
  const finalFocusWindow=isFinalFocusWindow(run,enemy);
  return {
    hit:[incomingAttack(run,enemy,1,0),incomingAttack(run,enemy,1,2)] as const,
    guarded:[incomingAttack(run,enemy,.4,0),incomingAttack(run,enemy,.4,2)] as const,
    ongoing:statusDamage(run.statuses),
    ailment:enemy.intent==="status"?statusFor(enemy,run.floor):null,
    guardCounter:counterDamageFor(run,enemy),
    guardFocus:finalFocusWindow?finalGuardFocus(run,enemy,stats(run).maxMp):mageGuardFocus(run,enemy),
    finalFocusWindow,
  };
}

// Compute the damage after healing and removing ailments. Do not read or advance the random seed.
export function forecastPotionUse(run:Run) {
  const enemy=run.battle;
  if(run.phase!=="battle"||!enemy||run.pendingEnemyTurn)return null;
  const potion=preparePotion(run,stats(run).maxHp);
  if(potion.kind!=="use")return potion;
  return {kind:"use" as const,heal:potion.heal,cures:run.statuses.length,...hpAfterEnemyTurn(potion.run,enemy)};
}

function counterDamageFor(run:Run,enemy:BattleEnemy) {
  const power=passivePower(run,"guardCounter")+(enemy.intent==="heavy"?(run.floor<=12?80:50):0);
  return !INTENTS[enemy.intent].multiplier||!power?0:Math.max(1,Math.floor(stats(run).atk*power/100));
}

export function resolveEnemyTurn(g:Run,b:BattleEnemy,message:string,skip=false,graveItems:OwnedGear[]=[],graveSupplies:LostSupply[]=[]):BattleResolution{
  let victory:BattleEnemy|null=null,death:FinishDetail|null=null;
  let interrupted=false;
  const win=(run:Run,battle:BattleEnemy):Run=>{victory=battle;return victoryRun(run,battle,graveItems,graveSupplies);};
  const act=(g:Run,b:BattleEnemy,message:string,skip=false):Run=>{
    const current=INTENTS[b.intent], record=monsterRecordFor(b.catalogId), bossTactic=b.boss?BOSS_TACTICS[g.floor]:undefined, trait=bossTactic?.trait??record.trait, activeStatuses=g.statuses;
    const dot=statusDamage(activeStatuses);
    const aged=activeStatuses.map(status=>({...status,turns:status.turns-1})).filter(status=>status.turns>0);
    const settle=(battle:BattleEnemy,statuses:Run["statuses"],log:string)=>{
      const hp=Math.max(0,g.hp-dot);
      if(!hp)death={cause:"status",intent:b.intent};
      return {...g,hp,battle,statuses,guard:0,message:`${message} ${log}${dot?` ${dot}の継続ダメージ。`:""} 次は${INTENTS[battle.intent].label}。${statusText(statuses)}`};
    };
    const stopped=g.relics?.includes("r9")&&current.multiplier>0&&((g.seed+b.turn*17)%100)<16;
    interrupted=skip||Boolean(stopped);
    const turn=b.turn+1, restingHeal=!skip&&trait==="regenerate"&&(b.intent==="guard"||b.intent==="charge")?Math.max(1,Math.ceil(b.maxHp*.08)):0;
    const advance=(enemy:BattleEnemy):BattleEnemy=>{
      const phaseStart=enemy.boss&&g.floor===100&&enemy.hp<=Math.floor(enemy.maxHp*.5)&&enemy.phaseStartTurn===undefined;
      const state={...enemy,turn,...(phaseStart?{phaseStartTurn:turn}:{})};
      return {...state,intent:nextIntentFor(state,g.floor,turn)};
    };
    const advanced={...advance(b),hp:Math.min(b.maxHp,b.hp+restingHeal)};
    if(stopped)return settle(advanced,aged,"時止めの砂が敵の行動を止めた！");
    if(skip||current.multiplier===0){
      if(b.intent==="status"&&!skip){
        const kind=statusFor(b,g.floor),resist=passivePower(g,"statusResist");
        if(resist>0&&((g.seed+b.turn*29)%100)<resist)return settle(advanced,aged,`装備の状態耐性が${statusName[kind]}を防いだ！`);
        const statuses=[...aged.filter(status=>status.kind!==kind),{kind,turns:g.guard?1:3}];
        return settle(advanced,statuses,`${b.name}が${statusName[kind]}を与えた。${g.guard?"防御で1ターンに軽減。":""}`);
      }
      return settle(advanced,aged,`${skip?"敵は動けない！":`${b.name}は${current.label}。`}${restingHeal?` HPを${restingHeal}再生。`:""}`);
    }

    const st=stats(g);
    const dmg=incomingAttack(g,b,g.guard||1,g.seed%3);
    const focus=g.guard?mageGuardFocus(g,b,st.maxMp):0;
    const stolen=trait==="steal"?Math.min(g.gold,2+g.floor):0,drained=trait==="drain"?Math.max(1,Math.ceil(dmg*.35)):0,resolvedBattle=drained?{...advanced,hp:Math.min(advanced.maxHp,advanced.hp+drained)}:advanced;
    const mpStolen=trait==="manaDrain"?Math.min(g.mp,2+Math.floor(g.floor/30)):0,resist=passivePower(g,"statusResist"),paralyzeTriggered=trait==="paralyzeStrike"&&b.intent==="attack"&&((g.seed+b.turn*13)%4===0),paralyzed=paralyzeTriggered&&!(((g.seed+b.turn*29)%100)<resist),addedStatuses=paralyzed?[...activeStatuses.filter(status=>status.kind!=="paralysis"),{kind:"paralysis" as StatusKind,turns:2}]:activeStatuses;
    const counterDamage=g.guard?counterDamageFor(g,b):0;
    const afterCounter=counterDamage?{...resolvedBattle,hp:resolvedBattle.hp-counterDamage}:resolvedBattle;
    const counteredBattle=counterDamage&&b.boss&&g.floor===100?advance(afterCounter):afterCounter;
    const hp=g.hp-dmg-dot, statuses=addedStatuses.map(s=>({...s,turns:s.turns-1})).filter(s=>s.turns>0),traitText=`${trait==="multiHit"?" 二連噛み！":trait==="tripleHit"?" 三連撃！":""}${trait==="armorPierce"?" 守備を貫いた。":""}${trait==="flameSurge"&&b.intent==="heavy"?" 火柱が膨れ上がった！":""}${trait==="execute"&&g.hp/st.maxHp<=.35?" 瀕死狩り！":""}${drained?` ${drained}HPを吸収。`:""}${stolen?` ${stolen}Gを盗まれた。`:""}${mpStolen?` MPを${mpStolen}奪われた。`:""}${paralyzed?" 麻痺針が刺さった。":paralyzeTriggered&&resist?" 状態耐性で麻痺を防いだ！":""}${counterDamage?` 盾の反撃で${counterDamage}の傷！`:""}${focus?` 魔力を整え、MPを${focus}回復。`:""}`;
    if(hp<=0){const deathMessage=`${message} ${b.name}の${current.label}で倒れた……`;death={cause:dmg<g.hp?"status":b.intent==="heavy"?"heavy":"enemy",intent:b.intent};return{...g,hp:0,mp:g.mp-mpStolen,gold:g.gold-stolen,statuses,battle:counteredBattle,message:deathMessage};}
    if(counteredBattle.hp<=0){const victory=win({...g,hp,mp:g.mp-mpStolen+focus,gold:g.gold-stolen,statuses},counteredBattle);return{...victory,message:`${victory.message} 防御反撃が決め手になった！`};}
    return{...g,hp,mp:g.mp-mpStolen+focus,gold:g.gold-stolen,statuses,battle:counteredBattle,guard:0,message:`${message} ${b.name}の${current.label}、${dmg}の傷。${traitText}${dot?` ${dot}の継続ダメージ。`:""} 次は${INTENTS[counteredBattle.intent].label}。${statusText(statuses)}`};
  };
  const next=act(g,b,message,skip);
  return {run:withBattleNotice(g,next,"enemy",b.intent,Boolean(victory),Boolean(death),undefined,interrupted),victory,death};
}

function supportSupply(run:Run,id:SupplyId){
  const s=stats(run);
  const target=id==="c8"?"curse":id==="c9"?"bleed":null;
  const amount=id==="c9"?Math.min(24,Math.max(12,Math.ceil(s.maxHp*.12))):12;
  const heal=target?Math.max(0,Math.min(amount,s.maxHp-run.hp)):0;
  const mpGain=id==="c10"?Math.max(0,Math.min(10,s.maxMp-run.mp)):0;
  const removed=run.statuses.filter(status=>id==="c2"||status.kind===target).map(status=>status.kind);
  const next={...run,statuses:run.statuses.filter(status=>!removed.includes(status.kind)),hp:run.hp+heal,mp:run.mp+mpGain};
  const message=id==="c2"?"万能薬ですべての状態異常を解除した。":target
    ?`${supplyName(id)}で${removed.length?`${statusName[target]}を解除し、`:""}HPを${heal}回復した。`
    :`星蜜でMPを${mpGain}回復した。`;
  return {run:next,heal,mpGain,removed,message};
}

type AttackSupply="c4"|"c5"|"c6";
function isAttackSupply(id:SupplyId):id is AttackSupply{return id==="c4"||id==="c5"||id==="c6";}
const ICE_CHARM_STOP=.35;
function attackSupply(run:Run,enemy:BattleEnemy,id:AttackSupply){
  const st=stats(run),bossTactic=enemy.boss?BOSS_TACTICS[run.floor]:undefined,affinityTarget=bossTactic??monsterRecordFor(enemy.catalogId);
  const trait=affinityTarget.trait,kind=id==="c4"?"fire":id==="c5"?"ice":"lightning";
  const base=id==="c4"?Math.max(20,Math.ceil(st.atk*.85)+run.floor*2)
    :id==="c5"?Math.max(18,Math.ceil(st.atk*.7)+Math.ceil(run.floor*1.7)):Math.max(24,st.atk+Math.ceil(run.floor*2.1));
  if(trait==="fireAbsorb"&&kind==="fire")return {kind:"absorb",value:Math.min(enemy.maxHp-enemy.hp,Math.max(1,Math.ceil(base*.65)))} as const;
  if(trait==="magicMirror")return {kind:"reflect",value:Math.max(1,Math.ceil(base*.3))} as const;
  const affinity=damageMultiplierFor(affinityTarget,kind);
  const guard=enemy.intent==="guard"?(trait==="shell"?.18:trait==="shieldWall"?.25:.55):1;
  return {kind:"hit",value:Math.max(1,Math.floor(base*affinity*guard)),affinity,guard,stopChance:id==="c5"?ICE_CHARM_STOP:0} as const;
}

export function forecastSupplyUse(run:Run,id:SupplyId) {
  const enemy=run.battle;
  if(run.phase!=="battle"||!enemy||run.pendingEnemyTurn||supplyUnavailableReason(run,id))return null;
  if(id==="c7")return {kind:"escape"} as const;
  if(isAttackSupply(id)){
    const plan=attackSupply(run,enemy,id);
    if(plan.kind==="reflect")return {...plan,...hpAfterEnemyTurn({...run,hp:Math.max(0,run.hp-plan.value)},enemy)};
    if(plan.kind==="absorb")return {...plan,...hpAfterEnemyTurn(run,enemy)};
    return {...plan,defeats:plan.value>=enemy.hp,...hpAfterEnemyTurn(run,enemy)};
  }
  const plan=supportSupply(run,id);
  return {kind:"support",heal:plan.heal,mpGain:plan.mpGain,removed:plan.removed,...hpAfterEnemyTurn(plan.run,enemy)} as const;
}

export function resolveSupply(g:Run,id:SupplyId,graveItems:OwnedGear[]=[],graveSupplies:LostSupply[]=[]):BattleResolution{
  let victory:BattleEnemy|null=null,death:FinishDetail|null=null;
  let impact:CombatImpact|undefined;
  const win=(run:Run,battle:BattleEnemy):Run=>{victory=battle;return victoryRun(run,battle,graveItems,graveSupplies);};
  const act=(g:Run):Run=>{
    if(g.phase!=="battle"||!g.battle||g.pendingEnemyTurn)return g;
    const unavailable=supplyUnavailableReason(g,id);
    if(unavailable)return {...g,message:`${supplyName(id)}は使えない：${unavailable}。`};
    const b={...g.battle};
    const next={...g,supplies:{...g.supplies,[id]:(g.supplies[id]??1)-1}};
    if(id==="c7")return {...next,phase:"explore",battle:null,pendingEnemyTurn:null,enemies:retreatEnemyAfterEscape(g.map,g.player,g.enemies,b.id),message:"煙玉の煙に紛れ、敵を振り切った。"};
    if(!isAttackSupply(id)){
      const support=supportSupply(next,id);
      return queueEnemyTurn(support.run,b,support.message);
    }
    const attack=attackSupply(g,b,id);
    const [roll,seed]=nextRandom(g.seed);next.seed=seed;
    if(attack.kind==="absorb"){
      b.hp+=attack.value;impact="absorbed";
      return queueEnemyTurn(next,b,`${b.name}は火炎瓶を吸収し、HPを${attack.value}回復した！`);
    }
    if(attack.kind==="reflect"){
      impact="reflected";
      const hp=Math.max(0,g.hp-attack.value),message=`${b.name}の鏡面が${supplyName(id)}を反射。`;
      if(hp<=0){death={cause:"reflect",intent:b.intent};return {...next,hp:0,battle:b,message:`${message}${attack.value}の傷で倒れた……`};}
      return queueEnemyTurn({...next,hp},b,`${message}${g.name}は${attack.value}の傷！`);
    }
    impact=affinityImpact(attack.affinity);b.hp-=attack.value;
    const skip=roll<attack.stopChance;
    const message=`${supplyName(id)}が炸裂し、${attack.value}の傷！${attack.affinity>1?" 弱点を突いた！":attack.affinity<1?" 耐性に阻まれた。":""}${attack.guard<1?" 敵の防御に阻まれた。":""}${skip?" 冷気で敵の動きが止まった！":""}`;
    return b.hp<=0?win(next,b):queueEnemyTurn(next,b,message,skip);
  };
  const next=act(g);
  return {run:withBattleNotice(g,next,id,undefined,Boolean(victory),Boolean(death),impact),victory,death};
}
