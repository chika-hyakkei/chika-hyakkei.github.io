import assert from "node:assert/strict";
import test from "node:test";
import {wrappedTabIndex} from "../app/dialog-focus.ts";

test("Tab enters and wraps inside a dialog without trapping ordinary movement",()=>{
 assert.equal(wrappedTabIndex(-1,4,false),0);
 assert.equal(wrappedTabIndex(-1,4,true),3);
 assert.equal(wrappedTabIndex(3,4,false),0);
 assert.equal(wrappedTabIndex(0,4,true),3);
 assert.equal(wrappedTabIndex(1,4,false),null);
 assert.equal(wrappedTabIndex(1,4,true),null);
 assert.equal(wrappedTabIndex(-1,0,false),null);
});
