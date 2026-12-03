import { supplyCount } from "./game-rules.ts";
import type { Run, SupplyId } from "./game-types.ts";

export type LostSupplyId = "c1" | "c3" | SupplyId;
export type LostSupply = { id: LostSupplyId };
const OTHER: readonly SupplyId[] = ["c2","c4","c5","c6","c7","c8","c9","c10"];
export const LOST_SUPPLY_IDS: readonly LostSupplyId[] = ["c1","c3",...OTHER];

/** One candidate per kind, regardless of how many were lost. */
export function lostSupplies(run:Pick<Run,"potions"|"bombs"|"supplies">):LostSupply[] {
  return LOST_SUPPLY_IDS.filter(id=>id==="c1"?run.potions>0:id==="c3"?run.bombs>0:(run.supplies[id]??0)>0).map(id=>({id}));
}
export function normalizeLostSupplies(value:unknown):LostSupply[] {
  if(!Array.isArray(value))return [];
  const found=new Set<LostSupplyId>();
  for(const candidate of value){
    if(!candidate||typeof candidate!=="object"||!("id" in candidate))continue;
    const id=candidate.id;
    if(typeof id==="string"&&LOST_SUPPLY_IDS.includes(id as LostSupplyId))found.add(id as LostSupplyId);
  }
  return LOST_SUPPLY_IDS.filter(id=>found.has(id)).map(id=>({id}));
}
export function recoverLostSupply(run:Run,id:LostSupplyId):Run {
  if(run.phase!=="recoveryChoice")return run;
  if(id==="c1")return run.potions>=3?run:{...run,potions:run.potions+1};
  if(id==="c3")return run.bombs>=2?run:{...run,bombs:run.bombs+1};
  if(!OTHER.includes(id)||supplyCount(run.supplies)>=5)return run;
  return {...run,supplies:{...run.supplies,[id]:(run.supplies[id]??0)+1}};
}
