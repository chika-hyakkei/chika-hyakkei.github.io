import assert from "node:assert/strict";
import test from "node:test";
import {ITEM_CATALOG,itemById} from "../app/items.ts";
import {MONSTER_CATALOG} from "../app/monsters.ts";

test("the 100-item archive has the required categories and unique, resolvable IDs",()=>{
 const categories={weapon:30,armor:30,accessory:20,consumable:10,relic:10};
 assert.equal(ITEM_CATALOG.length,100);
 assert.equal(new Set(ITEM_CATALOG.map(item=>item.id)).size,100);
 for(const [category,count] of Object.entries(categories))assert.equal(ITEM_CATALOG.filter(item=>item.category===category).length,count,category);
 for(const item of ITEM_CATALOG)assert.equal(itemById(item.id),item,item.id);
});

test("the 100-monster archive has 25 bodies with all four unique variants",()=>{
 const variants=["通常","凶暴","呪染","深淵"].sort(),groups=new Map();
 assert.equal(MONSTER_CATALOG.length,100);
 assert.equal(new Set(MONSTER_CATALOG.map(monster=>monster.id)).size,100);
 for(const monster of MONSTER_CATALOG){const entries=groups.get(monster.base)??[];entries.push(monster.variant);groups.set(monster.base,entries);}
 assert.equal(groups.size,25);
 for(const [base,entries] of groups)assert.deepEqual(entries.sort(),variants,base);
});
