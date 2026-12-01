export const HERO_COLORS = [
  {id:"classic",ja:"冒険者の青",en:"Explorer Blue",hue:0,swatch:"#75a4dd",mastery:0,requiresClear:false},
  {id:"moss",ja:"苔の緑",en:"Moss Green",hue:-94,swatch:"#7fba8b",mastery:5,requiresClear:false},
  {id:"amethyst",ja:"紫晶の紫",en:"Amethyst Violet",hue:58,swatch:"#b89fe8",mastery:15,requiresClear:false},
  {id:"crown",ja:"奈落王の金",en:"Abyss Gold",hue:173,swatch:"#e7bc69",mastery:0,requiresClear:true},
] as const;
export const FINAL_TITLE={ja:"奈落王を討つ者",en:"Abyss King Slayer"} as const;

export type HeroColor = typeof HERO_COLORS[number]["id"];
type Tone = typeof HERO_COLORS[number];
export function unlockedHeroColor(tone:Tone,mastery:number,cleared:boolean) {
  return tone.requiresClear?cleared:mastery>=tone.mastery;
}
export function heroColorFor(selection: unknown,mastery:number,cleared:boolean):Tone {
  const tone=HERO_COLORS.find(value=>value.id===selection);
  return tone&&unlockedHeroColor(tone,mastery,cleared)?tone:HERO_COLORS[0];
}
