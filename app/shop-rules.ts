import { localizedItem } from "./content-localization.ts";
import { forgeGear, gear, stats } from "./game-rules.ts";
import { itemById } from "./items.ts";
import { regionalEcologyFor } from "./region-ecology.ts";
import type { Gear, GearKind, Run } from "./game-types.ts";

const DEEP_FORGE_NAMES: Record<GearKind, string[]> = {
  weapon: ["鬼火の短剣","断層の剣","冥府の杖","黒曜の斧","星断ちの細剣","地獄鎚","熾天の杖","虚無の剣","月蝕の刃","竜滅の斧","天蓋の杖","終焉の大剣"],
  armor: ["炭衣","瘴気の革鎧","深潭の鎖帷子","黒曜の胸当て","夜織の衣","地殻の鎧","紅蓮の外套","冥鉄の鎧","月蝕の法衣","竜禍の鎧","天蓋の衣","終焉の鎧"],
  accessory: ["骨環","刃の指輪","墓守石","深命の首飾り","灼魂の輪","疾影の鈴","亡王の印","虚空の瞳"],
};

export function merchantOffers(floor:number):Gear[] {
  const tier=Math.min(5,Math.max(1,Math.ceil(floor/20))), forge=Math.floor(floor/20);
  return (["weapon","armor","accessory"] as const).map((kind,index)=>{
    const stock=gear.filter(item=>item.kind===kind&&Math.abs(item.tier-tier)<=1);
    const rotating=stock[(Math.floor(floor/3)+index*7)%stock.length];
    const family=regionalEcologyFor(floor).weaponFamily;
    const base=kind==="weapon"?stock.find(item=>item.id===`w${family}-${rotating.tier}`)??rotating:rotating;
    const suffixes=DEEP_FORGE_NAMES[kind];
    const name=floor>=30?`${base.name.replace(/^[⚔▣◉]\s/,"")}・${suffixes[(Math.floor(floor/10)+index)%suffixes.length]}`:base.name;
    return {...forgeGear(base,forge),name:`${name}${forge?`＋${forge}`:""}`};
  });
}

export const potionCost=(floor:number)=>Math.min(48,12+Math.floor((floor-1)/30)*12);
export const inventoryBlocksGear=(run:Run,item:Gear)=>Boolean(run.equipment[item.kind]&&!run.equipment[item.kind]?.loaned&&run.inventory.length>=8);

function gearNameEn(item:Gear){
  const [id,forge]=item.id.split("-f"), record=itemById(id);
  return record?`${localizedItem("en",record).name}${Number(forge)?` +${forge}`:""}`:item.name;
}

function limitVitals(run:Run):Run {
  const {maxHp,maxMp}=stats(run);
  return {...run,hp:Math.min(run.hp,maxHp),mp:Math.min(run.mp,maxMp)};
}

export function equipFromBag(run:Run,uid:number):Run {
  if(run.phase==="battle")return run;
  const item=run.inventory.find(item=>item.uid===uid);
  if(!item)return run;
  const old=run.equipment[item.kind];
  return limitVitals({...run,inventory:[...run.inventory.filter(item=>item.uid!==uid),...(old&&!old.loaned?[old]:[])],
    equipment:{...run.equipment,[item.kind]:item},message:`${item.name}を装備した。`,
    notice:{type:"message",en:`Equipped ${gearNameEn(item)}.`}});
}

export function sellToMerchant(run:Run,uid:number):Run {
  if(run.phase!=="shop")return run;
  const item=run.inventory.find(item=>item.uid===uid);
  if(!item||item.loaned)return run;
  const value=Math.floor(item.price/2);
  return {...run,inventory:run.inventory.filter(item=>item.uid!==uid),gold:run.gold+value,totalGold:run.totalGold+value,
    message:`${item.name}を${value}Gで売った。`,notice:{type:"message",en:`Sold ${gearNameEn(item)} for ${value} G.`}};
}

export function buyFromMerchant(run:Run,item:Gear|"potion") {
  if(run.phase!=="shop")return {run,bought:false};
  const reject=(message:string,en:string)=>({run:{...run,message,notice:{type:"message" as const,en}},bought:false});
  const price=item==="potion"?potionCost(run.floor):item.price;
  if(run.gold<price)return reject("金貨が足りない。","Not enough gold.");
  if(item==="potion"){
    if(!run.shopPotionAvailable)return reject("この店の回復薬は売り切れだ。","This shop has sold its only Potion.");
    if(run.potions>=3)return reject("回復薬は3個までしか持てない。","You can carry only 3 Potions.");
    return {bought:true,run:{...run,gold:run.gold-price,potions:run.potions+1,shopPotionAvailable:false,
      notice:{type:"message" as const,en:"Purchased a Potion."},message:"回復薬を買った。"}};
  }
  if(inventoryBlocksGear(run,item))return reject("持ち物がいっぱいだ。先に売るか捨てよう。","Inventory full. Sell or discard an item before buying.");
  const old=run.equipment[item.kind];
  return {bought:true,run:limitVitals({...run,gold:run.gold-price,nextUid:run.nextUid+1,
    inventory:old&&!old.loaned?[...run.inventory,old]:run.inventory,
    equipment:{...run.equipment,[item.kind]:{...item,uid:run.nextUid}},
    notice:{type:"message",en:`Purchased and equipped ${gearNameEn(item)}.`},message:`${item.name}を買って装備した。`})};
}
