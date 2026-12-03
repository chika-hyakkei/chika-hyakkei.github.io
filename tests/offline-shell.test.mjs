import assert from "node:assert/strict";
import test from "node:test";
import {execFileSync} from "node:child_process";
import {readFileSync,existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import vm from "node:vm";
test("the first completed installation has the HTML, JS and CSS needed while offline",async()=>{
 const root=fileURLToPath(new URL("../",import.meta.url));
 execFileSync(process.execPath,["scripts/build-github-pages.mjs"],{cwd:root,stdio:"pipe"});
 const sw=readFileSync(new URL("../site/sw.js",import.meta.url),"utf8"),urls=JSON.parse(sw.match(/const CORE_URLS = (.*);/)[1]);
 assert.ok(urls.some(url=>/\/assets\/page-.*\.js/.test(url)));assert.ok(urls.some(url=>url.endsWith(".css")));
 assert.ok(!urls.includes("/og.png"),"The social preview is not downloaded during first play");
 assert.ok(existsSync(root+"site/og.png"),"Social preview stays available when shared");
 assert.ok(!urls.includes("/og-v2.jpg"),"The new social preview is not downloaded during first play");
 assert.ok(existsSync(root+"site/og-v2.jpg"),"The updated social preview is published");
 for(const url of urls)assert.ok(existsSync(root+"site"+(url==="/" ? "/index.html":url==="/en/"?"/en/index.html":url)),url);
 const cache=new Map(),handlers={},pending=[];
 const caches={open:async()=>({addAll:async urls=>{for(const url of urls)cache.set(url,new Response(url));},put:async(request,response)=>cache.set(new URL(request.url).pathname,response)}),keys:async()=>[],delete:async()=>true,match:async request=>cache.get(typeof request==="string"?request:new URL(request.url).pathname)?.clone()};
 const self={location:{origin:"https://game.test"},addEventListener:(name,handler)=>handlers[name]=handler,skipWaiting:async()=>{},clients:{claim:async()=>{}}};
 vm.runInNewContext(sw,{self,caches,fetch:async()=>{throw new Error("offline");},URL,Response});
 handlers.install({waitUntil:promise=>pending.push(promise)});await Promise.all(pending);
 const js=urls.find(url=>/\/assets\/page-.*\.js/.test(url));
 let response;
 handlers.fetch({request:{method:"GET",url:"https://game.test"+js},respondWith:promise=>response=promise});
 assert.equal((await response).status,200);assert.equal(await(await response).text(),js);
 handlers.fetch({request:{method:"GET",url:"https://game.test/",mode:"navigate"},respondWith:promise=>response=promise});
 assert.equal((await response).status,200);
 let intercepted=false;handlers.fetch({request:{method:"GET",url:"https://game.test/ranking-config.js"},respondWith:()=>intercepted=true});assert.equal(intercepted,false);
});

test("updates keep unrelated caches, refresh the page online, and reopen it offline",async()=>{
 const sw=readFileSync(new URL("../site/sw.js",import.meta.url),"utf8");
 const current=sw.match(/const CACHE_VERSION = "([^"]+)";/)[1];
 const stores=new Map([["chika-hyakkei-shell-old",new Map()],["other-app",new Map()]]),handlers={};
 const key=request=>typeof request==="string"?request:new URL(request.url).pathname;
 const caches={
  async open(name){
   if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name);
   return {async addAll(urls){for(const url of urls)store.set(url,new Response(`installed:${url}`));},async put(request,response){store.set(key(request),response);}};
  },
  async keys(){return [...stores.keys()];},async delete(name){return stores.delete(name);},
  async match(request){for(const store of stores.values()){const found=store.get(key(request));if(found)return found.clone();}return undefined;},
 };
 let skipped=0,claimed=0,online=true;
 const self={location:{origin:"https://game.test"},addEventListener:(name,handler)=>handlers[name]=handler,skipWaiting:async()=>{skipped++;},clients:{claim:async()=>{claimed++;}}};
 vm.runInNewContext(sw,{self,caches,URL,Response,fetch:async()=>{if(!online)throw Error("offline");return new Response("updated page");}});
 let pending;handlers.install({waitUntil:promise=>pending=promise});await pending;
 assert.equal(skipped,1);assert.ok(stores.has(current));
 handlers.activate({waitUntil:promise=>pending=promise});await pending;
 assert.equal(claimed,1);assert.equal(stores.has("chika-hyakkei-shell-old"),false);assert.equal(stores.has("other-app"),true);
 const request={method:"GET",url:"https://game.test/",mode:"navigate"};let response;
 handlers.fetch({request,respondWith:promise=>response=promise});assert.equal(await(await response).text(),"updated page");
 online=false;handlers.fetch({request,respondWith:promise=>response=promise});assert.equal(await(await response).text(),"updated page");
 for(const excluded of ["https://game.test/ranking-config.js","https://elsewhere.test/asset.js"]){
  let intercepted=false;handlers.fetch({request:{method:"GET",url:excluded},respondWith:()=>intercepted=true});assert.equal(intercepted,false);
 }
 let intercepted=false;handlers.fetch({request:{method:"POST",url:"https://game.test/"},respondWith:()=>intercepted=true});assert.equal(intercepted,false);
});

test("an incomplete installation does not replace the working version",async()=>{
 const sw=readFileSync(new URL("../site/sw.js",import.meta.url),"utf8"),handlers={};let skipped=false,pending;
 const self={location:{origin:"https://game.test"},addEventListener:(name,handler)=>handlers[name]=handler,skipWaiting:async()=>{skipped=true;},clients:{claim:async()=>{}}};
 const caches={open:async()=>({addAll:async()=>{throw Error("network failure");}})};
 vm.runInNewContext(sw,{self,caches,URL,Response,fetch:async()=>{throw Error("offline");}});
 handlers.install({waitUntil:promise=>pending=promise});await assert.rejects(pending,/network failure/);assert.equal(skipped,false);
});
