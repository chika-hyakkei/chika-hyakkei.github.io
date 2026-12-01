import assert from "node:assert/strict";
import test from "node:test";
import { MONSTER_SPRITES, portraitIndex } from "../app/monster-sprites.ts";
import { baseIndexForKind, encodedMonsterKind } from "../app/monsters.ts";

test("one silhouette per creature body and one exclusive portrait per boss",()=>{
  assert.equal(MONSTER_SPRITES.length,35);
  const outlines=MONSTER_SPRITES.map(sprite=>sprite.pixels
    .split(",").map(pixel=>pixel.replace(/ var.*$/,"")).join(","));
  assert.equal(new Set(outlines).size,35);
  for(let base=0;base<25;base++)for(let variant=0;variant<4;variant++){
    assert.equal(portraitIndex(baseIndexForKind(encodedMonsterKind(base*4+variant),95),95,false),base);
  }
  assert.deepEqual(Array.from({length:10},(_,index)=>portraitIndex(0,(index+1)*10,true)),
    Array.from({length:10},(_,index)=>25+index));
  for(const sprite of MONSTER_SPRITES){
    assert.match(sprite.color,/^#[\da-f]{6}$/);
    const pixels=sprite.pixels.split(",");
    assert.ok(pixels.length>=20&&pixels.length<=81,sprite.name);
    assert.ok(pixels.every(pixel=>/^[0-8]em [0-8]em var\(--pixel-[1-3]\)$/.test(pixel)),sprite.name);
  }
});
