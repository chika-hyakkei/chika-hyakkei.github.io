import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {runInNewContext} from "node:vm";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("server-renders the published game shell",async()=>{
 const url=new URL("../dist/server/index.js",import.meta.url);url.searchParams.set("test",process.pid+"-"+Date.now());
 const {default:worker}=await import(url.href),response=await worker.fetch(new Request("http://localhost/",{headers:{accept:"text/html"}}),{ASSETS:{fetch:async()=>new Response("Not found",{status:404})}},{waitUntil(){},passThroughOnException(){}});
 assert.equal(response.status,200);const html=await response.text();assert.match(html,/<html lang="ja">/);assert.match(html,/地下百景/);assert.match(html,/property="og:image" content="https:\/\/chika-hyakkei\.github\.io\/og-v2\.jpg"/);assert.doesNotMatch(html,/codex-preview|react-loading-skeleton|static\.cloudflareinsights\.com|webgame\.jp\/in\//);
});
test("UI calls the shared tested battle, reward, save and checkpoint rules",async()=>{
 const page=await read("app/page.tsx");
 for(const name of ["resolveBattleAction","resolveEnemyTurn","resolveSupply","stepDungeon","buyFromMerchant","createCheckpointRun","updateMetaAfterRun","prepareGraveRecovery"])assert.match(page,new RegExp(name+"\\("));
 assert.match(page,/RUN_QUARANTINE_KEY,normalizeRun/);assert.match(page,/META_QUARANTINE_KEY,normalizeMeta/);
 assert.doesNotMatch(page,/const enemyRetaliates=|const win=|const openChest=/);
 assert.match(page,/canBattleInput\(\)/);assert.match(page,/battleInputLocked/);
 assert.match(page,/ENEMY_IMPACT_DELAY_MS/);assert.match(page,/PLAYER_IMPACT_DELAY_MS/);
 assert.match(page,/finished\.route!=="normal"/);assert.match(page,/submitRankingReliably/);
});
test("descent has pointer steering, held keys, RAF, pause, a clear legend and a real explorer sprite",async()=>{
 const view=await read("app/descent-game.tsx"),css=await read("app/descent.css");
 for(const required of ["requestAnimationFrame","cancelAnimationFrame","setPointerCapture","keydown","keyup","visibilitychange","descent-legend","hero-front-a.png","DIVE!"])assert.ok(view.includes(required),required);
 assert.match(css,/touch-action:none/);assert.match(css,/max-height:96dvh/);assert.doesNotMatch(view,/moveDescentLane|descent-lane/);
});
test("retains title assets, compact gauges, archives, keyboard controls and guarded return",async()=>{
 const page=await read("app/page.tsx"),css=await read("app/grim.css");
 for(const required of ["site-logo-title","地下100階を目指す探索RPG","GemGauge","ItemList","Bestiary","UPDATE_NOTES","ALL-TIME TOP 3","test-mode-entry","danger-confirm","setConfirmReturn(true)"])assert.ok(page.includes(required),required);
 assert.ok(page.indexOf('className="primary continue-descent"')<page.indexOf('className="return-request"'));
 assert.match(await read("app/globals.css"),/title-adventure\.jpg/);
 assert.match(css,/\.chest-mark:before/);assert.doesNotMatch(css,/\.battle\.modal:before\{[^}]*transparent 49%/);
});
test("shows skills without opening the battle options disclosure, and preserves directional control",async()=>{
 const page=await read("app/page.tsx");
 const skills=page.indexOf('className="battle-actions secondary-actions battle-skills"');
 const options=page.indexOf('className="battle-options"');
 assert.ok(skills>0&&options>skills);
 assert.match(page.slice(skills,options),/skillCost\(run,which\)/);
 for(const label of ["上へ","下へ","左へ","右へ"])assert.match(page,new RegExp("aria-label=\\{pick\\(locale,\""+label+"\","));
 assert.match(page,/planTapStep\(run,tapDestination\)/);
 const css=await read("app/refresh.css");
 assert.match(css,/\.on-adventure footer\{position:static\}/);
 assert.match(css,/html\[lang="en"\] \.battle \.battle-actions button>small\{font-size:\.7rem\}/);
});
test("keeps the English route and analytics separate from offline game assets",async()=>{
 assert.match(await read("app/en/page.tsx"),/export \{ default \} from "\.\.\/page"/);
 const layout=await read("app/layout.tsx"),sw=await read("public/sw.js"),exporter=await read("scripts/build-github-pages.mjs");
 assert.doesNotMatch(layout,/static\.cloudflareinsights\.com/);assert.match(layout,/ranking-config\.js/);assert.match(layout,/manifest\.webmanifest/);
 assert.match(layout,/og-v2\.jpg/);
 assert.match(sw,/url\.pathname === "\/ranking-config\.js"/);assert.match(sw,/await cache\.put/);
 assert.match(exporter,/assetPaths/);assert.match(exporter,/createHash/);assert.match(exporter,/CORE_URLS/);
});
test("installed name and current header describe the 100-floor goal",async()=>{
 const manifest=JSON.parse(await read("public/manifest.webmanifest")),page=await read("app/page.tsx"),exporter=await read("scripts/build-github-pages.mjs");
 assert.match(manifest.name,/100階/);assert.doesNotMatch(manifest.name,/無限|endless/i);
 assert.doesNotMatch(page,/title-logo\.webp/);assert.match(exporter,/rm\(resolve\(outputDir, "assets\/title-logo\.webp"\)/);
});
test("only the canonical production site configures ranking and analytics",async()=>{
 const config=await read("public/ranking-config.js"),page=await read("app/page.tsx");
 const open=origin=>{
  const added=[],window={location:{origin}},document={
   createElement:tag=>({tag,setAttribute(name,value){this[name]=value;}}),head:{appendChild:node=>added.push(node)},
  };
  runInNewContext(config,{window,document});
  return {window,added};
 };
 for(const url of ["http://127.0.0.1:48732","https://preview.example","http://chika-hyakkei.github.io","https://chika-hyakkei.github.io.example"]){
  const preview=open(url);
  assert.equal(preview.window.__CHIKA_PUBLIC_SITE__,false);
  assert.equal(preview.window.__CHIKA_RANKING_API_URL__,"");
  assert.equal(preview.added.length,0);
 }
 const prod=open("https://chika-hyakkei.github.io");
 assert.equal(prod.window.__CHIKA_PUBLIC_SITE__,true);
 assert.equal(prod.window.__CHIKA_RANKING_API_URL__,"https://chika-hyakkei-ranking.chika-hyakkei.workers.dev");
 assert.equal(prod.added.length,1);
 assert.equal(prod.added[0].tag,"script");
 assert.equal(prod.added[0].type,"module");
 assert.equal(prod.added[0].src,"https://static.cloudflareinsights.com/beacon.min.js");
 assert.equal(typeof JSON.parse(prod.added[0]["data-cf-beacon"]).token,"string");
 assert.match(page,/publicSite&&<a className="webgame-vote"/);
});
test("publication checks the types and full regression suite before uploading",async()=>{
 const workflow=await read(".github/workflows/deploy-pages.yml");
 assert.match(workflow,/npm run typecheck/);assert.match(workflow,/npm test/);
 assert.ok(workflow.indexOf("npm test")<workflow.indexOf("upload-pages-artifact"));
});
test("shows an explicit play entry and requires action for result publication or forfeiting a saved run",async()=>{
 const page=await read("app/page.tsx");
 assert.ok(page.indexOf("すぐ遊ぶ")<page.indexOf("職業・依頼を変更"));
 assert.match(page,/保存してタイトルへ/);
 assert.match(page,/続きから/);
 assert.match(page,/confirmAbandon&&/);
 assert.match(page,/onClick=\{\(\)=>void sendRanking\(\)\}/);
 const finish=page.slice(page.indexOf("const finish="),page.indexOf("const openRanking="));
 assert.doesNotMatch(finish,/sendRanking\(|setShowRanking\(true\)/);
});
test("ending makes the key visible and does not promise permanent test-mode rewards",async()=>{
 const page=await read("app/page.tsx");
 assert.match(page,/run\.relics\.includes\("r10"\).*百景の鍵/);
 assert.match(page,/result\.testMode\?pick\(locale,"テストのため、称号・色・踏破記録は保存されません/);
 assert.match(page,/run\.testMode\?pick\(locale,"テストのため踏破報酬は保存されません/);
});
