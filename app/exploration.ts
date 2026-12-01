import { depthThemeForFloor } from "./depth-themes.ts";
import { regionalLayoutForFloor } from "./regional-layout.ts";
import { atIntroExit, enemyFor, generateFloor, H, INTENTS, openChest, reveal, stats, W } from "./game-rules.ts";
import type { BattleEnemy, DungeonEnemy, Grave, Point, Run } from "./game-types.ts";

const key = ({x,y}: Point) => y*W+x;
const directions = [{x:0,y:-1},{x:-1,y:0},{x:0,y:1},{x:1,y:0}];
export const stepsApart=(a:Point,b:Point)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
const guardsTreasure=(run:Pick<Run,"intro">,enemy:DungeonEnemy)=>Boolean(run.intro&&!enemy.graveEater);

/** Danger from enemies the player can see; never exposes an unrevealed enemy. */
export function visibleBattleRisk(run:Pick<Run,"map"|"seen"|"enemies"|"intro">,target:Point) {
  const tile=run.map[target.y]?.[target.x];
  if(!tile||tile==="#"||!run.seen[target.y]?.[target.x])return false;
  return run.enemies.some(enemy=>{
    if(!run.seen[enemy.y]?.[enemy.x])return false;
    const distance=stepsApart(enemy,target);
    return distance===0||distance===1&&!enemy.boss&&!guardsTreasure(run,enemy)&&tile!=="S"&&tile!==">";
  });
}

type TapRoute = {step:Point}|{stop:"reached"|"unsafe"|"unreachable"};
/** Only plan through revealed safe tiles. The final tile may be a shop, chest or exit. */
export function planTapStep(run:Run,goal:Point):TapRoute {
  const start=run.player, destination=key(goal);
  if(stepsApart(start,goal)===0)return {stop:"reached"};
  if(!run.seen[goal.y]?.[goal.x]||run.map[goal.y]?.[goal.x]==="#")return {stop:"unreachable"};
  const search=(safe:boolean)=>{
    const queue=[{point:start,step:null as Point|null}],visited=new Set([key(start)]);
    for(const {point,step} of queue)for(const delta of directions){
      const next={x:point.x+delta.x,y:point.y+delta.y},id=key(next),tile=run.map[next.y]?.[next.x];
      if(visited.has(id)||!tile||tile==="#"||!run.seen[next.y]?.[next.x])continue;
      if(id!==destination&&(tile==="S"||tile===">"||tile==="$"&&!run.opened.includes(id)))continue;
      const risk=visibleBattleRisk(run,next);
      if(safe&&risk)continue;
      const first=step??next;
      if(id===destination)return first;
      visited.add(id);queue.push({point:next,step:first});
    }
    return null;
  };
  const step=search(true);
  if(step)return {step};
  // If only a dangerous path remains, advance to its last safe tile, not into combat.
  const near=search(false);
  return near?(visibleBattleRisk(run,near)?{stop:"unsafe"}:{step:near}):{stop:"unreachable"};
}

/** Crop empty margins of the fully revealed starter rooms, without touching their save coordinates. */
export function mapFrame(run:Pick<Run,"map"|"intro">) {
  const full={left:0,top:0,width:W,height:H};
  if(!run.intro)return full;
  let left=W,top=H,right=-1,bottom=-1;
  run.map.forEach((row,y)=>row.forEach((tile,x)=>{
    if(tile==="#")return;
    left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
  }));
  if(right<left||bottom<top)return full;
  left=Math.max(0,left-1);top=Math.max(0,top-1);
  right=Math.min(W-1,right+1);bottom=Math.min(H-1,bottom+1);
  return {left,top,width:right-left+1,height:bottom-top+1};
}

export function encounter(run: Run, enemy: DungeonEnemy): Run {
  const base=enemyFor(enemy,run.floor);
  const battle:BattleEnemy=run.intro&&run.floor===1&&!enemy.graveEater?{...base,intent:"heavy",turn:2}:base;
  return {...run,notice:undefined,phase:"battle",battle,guard:0,
    message:`${enemy.boss?"階層主":"魔物"}「${battle.name}」が立ちはだかった！ 次は${INTENTS[battle.intent].label}。`};
}

export function descendTo(run: Run, floor: number, grave?: Grave|null): Run {
  if(floor<1||floor>100)return run;
  const dungeon=generateFloor(floor,run.seed,run.intro);
  const graveSpawn=!run.testMode&&grave?.floor===floor&&dungeon.enemies[0]
    ?{...dungeon.enemies[0],id:777,graveEater:true}:null;
  const {maxHp,maxMp}=stats(run),region=depthThemeForFloor(floor);
  const hpRate=run.relics.includes("r3")?.26:.18;
  const mpGain=run.relics.includes("r8")?5:3;
  return {...run,...dungeon,phase:"explore",notice:undefined,floor,intro:run.intro===true&&floor<=3,
    enemies:graveSpawn?[graveSpawn,...dungeon.enemies.slice(1)]:dungeon.enemies,
    shopPotionAvailable:true,battle:null,pendingEnemyTurn:null,
    statuses:run.statuses.filter(status=>status.kind==="curse").map(status=>({...status,turns:Math.max(1,status.turns-1)})),
    hp:Math.min(run.hp+Math.ceil(maxHp*hpRate),maxHp),mp:Math.min(run.mp+mpGain,maxMp),
    message:graveSpawn?`地下${floor}階。遺品喰らいが墓をあさっている。`
      :floor>1&&(floor-1)%10===0?`${region.mark} 「${region.name}」へ踏み入れた。${region.subtitle}。`
      :`地下${floor}階。${region.name}をさらに進む。`};
}

export function stepDungeon(run: Run, dx: number, dy: number, grave?: Grave|null): Run {
  if(run.phase!=="explore"||atIntroExit(run)||Math.abs(dx)+Math.abs(dy)!==1||!Number.isInteger(dx)||!Number.isInteger(dy))return run;
  const target={x:run.player.x+dx,y:run.player.y+dy},tile=run.map[target.y]?.[target.x];
  if(!tile||tile==="#")return {...run,message:"岩壁に道を阻まれた。"};
  const hit=run.enemies.find(enemy=>enemy.x===target.x&&enemy.y===target.y);
  if(hit)return encounter(run,hit);
  let next:Run={...run,notice:undefined,player:target,seen:run.seen.map(row=>row.slice())};
  reveal(next.seen,target);
  if(tile==="$")next=openChest(next,target.x,target.y);
  if(tile==="S")return {...next,phase:"shop",message:"坑道商人がランタンを掲げた。"};
  if(tile===">"){
    if(atIntroExit(next))return next;
    if(next.enemies.some(enemy=>enemy.boss))return {...next,message:"階層主の気配が階段を封じている。"};
    if(next.floor%10===0)return {...next,phase:"bossChoice",message:"帰還の碑が淡く光っている。"};
    return descendTo(next,next.floor+1,grave);
  }
  if(next.landmark?.x===target.x&&next.landmark.y===target.y){
    const landmark=regionalLayoutForFloor(next.floor);
    next={...next,message:`「${landmark.name}」を通り抜けた。`,notice:{type:"message",en:`You passed through ${landmark.en}.`}};
  }
  const occupied=new Set(next.enemies.map(key)), moved:DungeonEnemy[]=[];
  for(const enemy of next.enemies){
    if(enemy.boss||guardsTreasure(next,enemy)){moved.push(enemy);continue;}
    occupied.delete(key(enemy));
    const x=target.x-enemy.x,y=target.y-enemy.y;
    const candidates=Math.abs(x)+Math.abs(y)<=5
      ?[{x:enemy.x+Math.sign(x),y:enemy.y},{x:enemy.x,y:enemy.y+Math.sign(y)}]
      :[];
    const point=candidates.find(p=>{
      const ground=next.map[p.y]?.[p.x];
      return p.x>=0&&p.x<W&&p.y>=0&&p.y<H&&Boolean(ground)&&ground!=="#"&&key(p)!==key(enemy)&&!occupied.has(key(p));
    });
    const advanced=point?{...enemy,...point}:enemy;
    if(key(advanced)===key(target))return encounter({...next,enemies:[...moved,advanced,...next.enemies.slice(moved.length+1)]},advanced);
    occupied.add(key(advanced));
    moved.push(advanced);
  }
  return {...next,enemies:moved};
}
