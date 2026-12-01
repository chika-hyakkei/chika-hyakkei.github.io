import { depthBandForFloor } from "./depth-themes.ts";
import type { Point, Tile } from "./game-types.ts";

// Dot = carved floor, @ = the landmark, hash = unchanged terrain.
export const REGIONAL_LAYOUTS = [
  {name:"苔の広場",en:"Moss Court",mask:["...","...","@.."]},
  {name:"錆びた軌道",en:"Rust Rail",mask:[".....","##@##","....."]},
  {name:"水の横断路",en:"Flood Crossing",mask:["##.##","..@..","##.##"]},
  {name:"紫晶の段",en:"Amethyst Steps",mask:["...##","..@..","##..."]},
  {name:"墓標の間",en:"Grave Alcove",mask:["....#","@####","....#"]},
  {name:"炉の広間",en:"Furnace Hall",mask:["#...#","..@..","#...#"]},
  {name:"凍て橋",en:"Frozen Bridge",mask:[".###.","..@..",".###."]},
  {name:"祭壇の脇廊",en:"Altar Aisles",mask:["..#..",".###.","..@.."]},
  {name:"星無しの折れ道",en:"Starless Bend",mask:["...##","##@##","##..."]},
  {name:"王座前の間",en:"Throne Antechamber",mask:["..@..",".###.","....."]},
] as const;

export const regionalLayoutForFloor=(floor:number)=>REGIONAL_LAYOUTS[depthBandForFloor(floor)-1];

export function carveRegionalLandmark(map:Tile[][],floor:number,seed:number,reserved:readonly Point[]):Point|undefined {
  const {mask}=regionalLayoutForFloor(floor);
  const anchorY=mask.findIndex(row=>row.includes("@"));
  const anchorX=mask[anchorY].indexOf("@");
  const offsets=mask.flatMap((row,y)=>[...row].flatMap((cell,x)=>cell==="#"?[]:[{x:x-anchorX,y:y-anchorY}]));
  const width=map[0].length,height=map.length;
  const occupied=new Set(reserved.map(({x,y})=>y*width+x));
  let best:{point:Point;walls:number;tie:number}|undefined;
  for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
    if(map[y][x]!=="."||occupied.has(y*width+x))continue;
    let walls=0,valid=true;
    for(const offset of offsets){
      const tx=x+offset.x,ty=y+offset.y;
      if(tx<1||tx>=width-1||ty<1||ty>=height-1){valid=false;break;}
      if(map[ty][tx]==="#")walls++;
    }
    if(!valid)continue;
    // Prefer a recognizably reshaped junction without altering the random rolls.
    const tie=Math.imul(seed^(y*width+x),0x45d9f3b)>>>0;
    if(!best||walls>best.walls||walls===best.walls&&tie>best.tie)best={point:{x,y},walls,tie};
  }
  if(!best)return undefined;
  for(const offset of offsets){
    const x=best.point.x+offset.x,y=best.point.y+offset.y;
    if(map[y][x]==="#")map[y][x]=".";
  }
  return best.point;
}
