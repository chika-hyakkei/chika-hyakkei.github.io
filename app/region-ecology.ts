import { depthBandForFloor } from "./depth-themes.ts";

// One local encounter is drawn from these favorites. The wider pool still covers the whole archive.
const ecology=[
  {bodies:[0,1,2],weaponFamily:2},
  {bodies:[5,6,7],weaponFamily:4},
  {bodies:[10,11,14],weaponFamily:6},
  {bodies:[11,12,14],weaponFamily:1},
  {bodies:[8,12,16],weaponFamily:4},
  {bodies:[7,13,15],weaponFamily:3},
  {bodies:[11,17,19],weaponFamily:4},
  {bodies:[12,20,23],weaponFamily:5},
  {bodies:[9,21,22],weaponFamily:6},
  {bodies:[16,23,24],weaponFamily:2},
] as const;
export const regionalEcologyFor=(floor:number)=>ecology[depthBandForFloor(floor)-1];

export function regionalBodyFor(floor:number,roll:number,local:boolean) {
  if(local&&floor>=4){
    const bodies=regionalEcologyFor(floor).bodies;
    return bodies[Math.floor(roll*bodies.length)];
  }
  if(floor<=20)return Math.min(9,Math.floor((floor-1)/2)+Math.floor(roll*3));
  const [min,max]=floor<=40?[0,14]:floor<=60?[5,19]:floor<=80?[10,24]:[0,24];
  return min+Math.floor(roll*(max-min+1));
}
