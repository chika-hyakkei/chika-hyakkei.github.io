import assert from "node:assert/strict";
import test from "node:test";
import { defaultSound, normalizeSound } from "../app/music.ts";

test("untouched or malformed settings are silent and valid channels are independent",()=>{
 assert.deepEqual(normalizeSound(null),defaultSound);
 assert.deepEqual(normalizeSound({music:.75,effects:0}),{music:.75,effects:0});
 assert.deepEqual(normalizeSound({music:4,effects:-10}),{music:1,effects:0});
 assert.deepEqual(normalizeSound({music:"1",effects:Infinity}),defaultSound);
});
