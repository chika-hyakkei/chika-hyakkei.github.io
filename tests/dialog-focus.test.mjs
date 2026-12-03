import assert from "node:assert/strict";
import test from "node:test";
import {containDialogFocus,wrappedTabIndex} from "../app/dialog-focus.ts";

test("Tab enters and wraps inside a dialog without trapping ordinary movement",()=>{
 assert.equal(wrappedTabIndex(-1,4,false),0);
 assert.equal(wrappedTabIndex(-1,4,true),3);
 assert.equal(wrappedTabIndex(3,4,false),0);
 assert.equal(wrappedTabIndex(0,4,true),3);
 assert.equal(wrappedTabIndex(1,4,false),null);
 assert.equal(wrappedTabIndex(1,4,true),null);
 assert.equal(wrappedTabIndex(-1,0,false),null);
});

test("closing a dialog restores a usable control without stealing focus from another overlay",t=>{
 const originalDocument=Object.getOwnPropertyDescriptor(globalThis,"document"),originalWindow=Object.getOwnPropertyDescriptor(globalThis,"window");
 t.after(()=>{if(originalDocument)Object.defineProperty(globalThis,"document",originalDocument);else delete globalThis.document;if(originalWindow)Object.defineProperty(globalThis,"window",originalWindow);else delete globalThis.window;});
 const body={},timers=[],fallback={focus(){doc.activeElement=this;}},button={tagName:"BUTTON",tabIndex:0,isConnected:true,getClientRects:()=>[1],closest:()=>null,focus(){doc.activeElement=this;}};
 let overlay=false,listener=null;
 const doc={body,activeElement:body,addEventListener(_name,fn){listener=fn;},removeEventListener(_name,fn){if(listener===fn)listener=null;},querySelector(selector){return selector===".overlay"?(overlay?{}:null):fallback;}};
 Object.defineProperty(globalThis,"document",{value:doc,configurable:true});Object.defineProperty(globalThis,"window",{value:{setTimeout(fn){timers.push(fn);}},configurable:true});
 const dialog={isConnected:true,querySelectorAll:()=>[button],contains:element=>element===button};
 let close=containDialogFocus(dialog);assert.equal(doc.activeElement,button);assert.ok(listener);
 dialog.isConnected=false;doc.activeElement=body;close();timers.shift()();assert.equal(doc.activeElement,fallback);assert.equal(listener,null);
 doc.activeElement=body;dialog.isConnected=true;close=containDialogFocus(dialog);
 dialog.isConnected=false;doc.activeElement=body;overlay=true;close();timers.shift()();assert.equal(doc.activeElement,body);
});
