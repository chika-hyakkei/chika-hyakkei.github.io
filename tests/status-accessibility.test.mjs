import assert from "node:assert/strict";
import test from "node:test";
import {statusAccessibleLabel} from "../app/content-localization.ts";

test("status announcements match the chosen language and remaining turn count",()=>{
 assert.equal(statusAccessibleLabel("ja","毒",2,"毎ターンダメージ","回復薬で解除"),"毒、残り2ターン。毎ターンダメージ。回復薬で解除");
 assert.equal(statusAccessibleLabel("en","Poison",1,"Damage each turn","Use a Potion"),"Poison, 1 turn. Damage each turn. Use a Potion");
 assert.equal(statusAccessibleLabel("en","Poison",2,"Damage each turn","Use a Potion"),"Poison, 2 turns. Damage each turn. Use a Potion");
});
