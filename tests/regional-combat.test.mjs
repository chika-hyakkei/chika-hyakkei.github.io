import assert from "node:assert/strict";
import test from "node:test";
import { MONSTER_CATALOG, baseIndexForKind, damageMultiplierFor, encodedMonsterKind, monsterForBattle } from "../app/monsters.ts";
import { createRun } from "../app/run-factory.ts";
import { enemyFor, gear, generateFloor } from "../app/game-rules.ts";
import { localizedItem, localizedMonster } from "../app/content-localization.ts";
import { ITEM_CATALOG, itemById, weaponStyleFor } from "../app/items.ts";
import { merchantOffers, equipFromBag, potionCost } from "../app/shop-rules.ts";
import { resolveBattleAction, resolveEnemyTurn } from "../app/battle-engine.ts";
import { englishGameNotice } from "../app/game-feedback.ts";
import { defaultMeta, normalizeMeta, normalizeRun } from "../app/game-save.ts";
import { bossArchiveKey, recordBestiary } from "../app/progression.ts";
import { regionalEcologyFor } from "../app/region-ecology.ts";

test("all regional enemy pools remain reachable and the first generated enemy matches its habitat",()=>{
 const found=new Set();
 for(let floor=1;floor<=100;floor++)for(let seed=1;seed<=(floor>=81?256:48);seed++){
  const dungeon=generateFloor(floor,Math.imul(seed,2654435761));
  const local=dungeon.enemies[0];
  if(floor>=4)assert.ok(regionalEcologyFor(floor).bodies.includes(baseIndexForKind(local.kind,floor)));
  for(const enemy of dungeon.enemies.filter(enemy=>!enemy.boss))found.add(monsterForBattle(enemy.kind,floor).id);
 }
 assert.deepEqual([...found].sort(),MONSTER_CATALOG.map(monster=>monster.id).sort());
});

test("shops rotate their specialty weapon every ten floors and keep the other slots and potion price",()=>{
 const all=[];
 for(let floor=1;floor<=100;floor++){
  const [weapon,armor,accessory]=merchantOffers(floor);
  assert.deepEqual([weapon.kind,armor.kind,accessory.kind],["weapon","armor","accessory"]);
  assert.ok(weapon.id.startsWith(`w${regionalEcologyFor(floor).weaponFamily}-`));
  assert.ok(potionCost(floor)>=12&&potionCost(floor)<=48);
  if(floor%10===1)all.push(weapon.id.split("-")[0]);
 }
 assert.ok(all.slice(1).every((family,index)=>family!==all[index]));
});

test("standard attacks use slash, impact, and piercing; a forged or legacy ID resolves safely",()=>{
 assert.equal(ITEM_CATALOG.length,100);
 assert.equal(ITEM_CATALOG.filter(item=>item.category==="weapon"&&item.weaponStyle).length,30);
 assert.equal(weaponStyleFor({id:"w4-5-f2"}),"strike");
 assert.equal(weaponStyleFor({id:"w6-2"}),"pierce");
 assert.equal(weaponStyleFor({id:"legacy-sword"}),"physical");
 const run={...createRun("warrior",21,7919),level:15,hp:100,phase:"battle"};
 const index=MONSTER_CATALOG.findIndex(record=>record.base==="岩トカゲ");
 const foe={...enemyFor({id:1,x:1,y:1,boss:false,kind:encodedMonsterKind(index)},21),hp:400,maxHp:400,def:2,atk:24,intent:"attack"};
 const equipped=id=>({...run,battle:foe,equipment:{...run.equipment,weapon:{...gear.find(item=>item.id===id),uid:1,atk:20,passive:undefined}}});
 const slash=resolveBattleAction(equipped("w2-1"),"attack").run;
 const hit=resolveBattleAction(equipped("w4-1"),"attack").run;
 const pierce=resolveBattleAction(equipped("w6-1"),"attack").run;
 assert.ok(hit.notice.enemyDamage>pierce.notice.enemyDamage&&pierce.notice.enemyDamage>slash.notice.enemyDamage);
 assert.equal(hit.notice.impact,"weak");
 assert.equal(slash.notice.impact,"resisted");
 assert.equal(equipFromBag({...run,inventory:[equipped("w4-1").equipment.weapon]},1).equipment.weapon,null);
 const pending=hit.pendingEnemyTurn;
 const saved=normalizeRun(JSON.parse(JSON.stringify(hit)));
 assert.equal(saved.notice.impact,"weak");
 assert.equal(normalizeRun({...saved,notice:{...saved.notice,impact:["weak"]}}).notice.impact,undefined);
 assert.match(englishGameNotice(resolveEnemyTurn({...saved,pendingEnemyTurn:null},pending.battle,pending.message).run),/Hit a weakness/);
 assert.match(localizedItem("en",itemById("w4-1")).effect,/Impact/);
 const record=MONSTER_CATALOG.find(m=>m.base==="火喰い虫");
 assert.match(localizedMonster("en",record).weakness,/Ice \/ Pierce/);
 assert.equal(damageMultiplierFor(record,"pierce"),1.35);
});

test("absorption and reflection are explicit in the English battle result",()=>{
 const run={...createRun("mage",31,990),hp:50,mp:21,phase:"battle"};
 const fireAgainst=(trait)=>{
  const index=MONSTER_CATALOG.findIndex(record=>record.trait===trait);
  const enemy=enemyFor({id:1,x:1,y:1,boss:false,kind:encodedMonsterKind(index)},run.floor);
  const battle={...enemy,hp:40,maxHp:100,intent:"charge"};
  return resolveBattleAction({...run,battle},"skill1").run;
 };
 const absorbed=fireAgainst("fireAbsorb"),reflected=fireAgainst("magicMirror");
 assert.equal(absorbed.notice.impact,"absorbed");
 assert.match(englishGameNotice(absorbed),/absorbed the fire/);
 assert.equal(reflected.notice.impact,"reflected");
 assert.match(englishGameNotice(reflected),/reflected the attack/);
});

test("boss encounters and defeats save separately without altering the hundred archived monsters",()=>{
 const run=createRun("warrior",20,14),boss=enemyFor({id:99,x:2,y:2,boss:true,kind:1},20);
 const before={...defaultMeta,bestiary:{m001:4}};
 const encountered=recordBestiary(before,run,boss);
 assert.equal(encountered.bestiary[bossArchiveKey(20)],0);
 assert.equal(recordBestiary(encountered,run,boss),encountered);
 const won=recordBestiary(encountered,run,boss,true);
 assert.equal(won.deepestSafeFloor,21);
 assert.equal(won.bestiary.m001,4);
 assert.deepEqual(normalizeMeta(JSON.parse(JSON.stringify(won))).bestiary,{m001:4,"boss-20":1});
 assert.equal(recordBestiary(won,{...run,testMode:true},boss,true),won);
 assert.equal(recordBestiary(won,run,{...boss,boss:false,graveEater:true}),won);
});
