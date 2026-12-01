import { depthThemeForBand } from "./depth-themes.ts";
import type { Phase, Result } from "./game-types.ts";

export type GameTheme = "dungeon" | "battle" | "boss" | "shop" | "descent" | "death" | "victory";
export function soundtrackFor({phase,paused,boss,descending,result}:{phase?:Phase;paused:boolean;boss?:boolean;descending:boolean;result?:Result["reason"]}):GameTheme|null{
  if(descending)return "descent";
  if(phase&&!paused){
    if(phase==="ending")return "victory";
    if(phase==="battle")return boss?"boss":"battle";
    return phase==="shop"?"shop":"dungeon";
  }
  if(result==="dead")return "death";
  return result==="clear"?"victory":null;
}
export const SOUND_KEY="chika-hyakkei-sound-v1";
export type SoundSettings={music:number;effects:number};
export const defaultSound:SoundSettings={music:0,effects:0};
export function normalizeSound(value:unknown):SoundSettings {
  const settings=value&&typeof value==="object"?value as Partial<SoundSettings>:{};
  const volume=(level:unknown)=>typeof level==="number"&&Number.isFinite(level)?Math.min(1,Math.max(0,level)):0;
  return {music:volume(settings.music),effects:volume(settings.effects)};
}

type Track = { melody: number[]; bass: number[]; chords: number[][]; stepMs: number; lead: OscillatorType; heavy?: boolean; once?:boolean };

const hz=(midi:number)=>midi?440*2**((midi-69)/12):0;
function score(phrases:number[][],roots:number[],stepMs:number,lead:OscillatorType):Track {
  return {
    melody:phrases.flatMap(phrase=>phrase.map(hz)),
    bass:phrases.flatMap((phrase,i)=>phrase.map((_,step)=>step%4===0?hz(roots[i]):0)),
    chords:phrases.flatMap((phrase,i)=>Array.from({length:Math.ceil(phrase.length/2)},()=>[hz(roots[i]),hz(roots[i]+7)])),
    stepMs,lead,
  };
}

const openingMotif=[
  [57,0,60,0,62,0,60,0,57,0,55,0,52,0,0,0],
  [57,0,60,62,64,0,62,0,60,0,55,0,57,0,0,0],
];
const exploration=score([
  ...openingMotif,
  [53,0,57,0,60,0,57,0,53,0,55,0,57,0,0,0],
  [55,0,59,0,62,0,64,0,62,0,59,0,55,0,0,0],
  [64,0,67,0,69,0,67,0,64,0,62,0,60,0,0,0],
  [60,0,62,64,65,0,64,0,60,0,57,0,53,0,0,0],
  [62,0,64,0,67,0,65,0,64,0,62,0,55,0,0,0],
  [57,0,60,0,62,0,60,0,57,0,52,0,57,0,0,0],
], [45,45,41,43,48,41,43,45], 245, "triangle");
const firstBoss=score([
  [45,45,0,52,57,0,55,52,45,0,48,0,50,52,0,0],
  [43,43,0,50,55,0,57,53,50,0,48,0,47,43,0,0],
], [33,31], 140, "square");
const finalBoss=score([
  [57,0,60,0,62,62,60,57,64,0,63,0,60,55,0,0],
  [53,0,56,0,60,60,56,53,65,0,64,0,60,56,0,0],
  [55,0,59,0,62,62,59,55,67,0,65,0,62,59,0,0],
  [57,57,60,62,64,0,62,60,57,0,55,0,52,0,0,0],
], [33,29,31,33], 165, "sawtooth");

const tracks: Record<GameTheme, Track> = {
  dungeon: exploration,
  battle: score([
    [57,57,0,60,62,0,60,0,55,55,0,59,62,0,64,0],
    [57,0,60,0,65,65,64,62,53,53,0,57,60,0,59,0],
    [55,55,0,62,67,0,64,62,57,0,60,64,69,0,67,0],
    [65,0,64,0,62,60,0,57,55,0,52,0,57,57,0,0],
  ],[45,41,43,45],138,"square"),
  boss: {...score([
    [45,0,45,0,48,52,48,0,43,0,43,0,46,50,53,0],
    [41,0,55,0,53,48,0,41,43,43,46,0,47,50,0,0],
    [57,57,60,0,63,62,60,0,52,52,55,0,58,57,55,0],
    [53,0,57,55,53,48,0,50,52,0,55,52,45,45,0,0],
  ],[33,29,33,31],174,"sawtooth"),heavy:true},
  shop: score([
    [69,0,73,76,73,0,69,0,71,0,74,76,74,0,71,0],
    [66,0,69,73,69,0,66,0,64,0,68,71,68,0,64,0],
    [69,0,73,76,78,0,76,0,74,0,71,74,76,0,74,0],
    [73,0,71,0,69,0,66,0,64,0,68,0,69,0,0,0],
  ],[45,42,50,45],178,"triangle"),
  descent: score([
    [69,67,64,62,60,57,55,52,57,0,60,0,62,0,64,0],
    [67,65,62,60,57,55,53,50,55,0,57,0,60,0,62,0],
  ],[45,43],145,"square"),
  death: {...score([[57,0,55,0,53,0,52,0,48,0,45,0,0,0,0,0]],[33],255,"triangle"),once:true},
  victory: {...score([
    [57,0,60,0,64,0,69,0,67,0,64,0,62,0,60,0],
    [59,0,62,0,67,0,71,0,69,0,64,0,69,0,0,0],
  ],[45,43],225,"triangle"),once:true},
};

function createBus(context: AudioContext, level: number, echo = .16) {
  const master = context.createGain(), compressor = context.createDynamicsCompressor(), delay = context.createDelay(.4), feedback = context.createGain(), wet = context.createGain();
  master.gain.setValueAtTime(0,context.currentTime);
  master.gain.linearRampToValueAtTime(level,context.currentTime+.08);
  compressor.threshold.value = -22; compressor.knee.value = 14; compressor.ratio.value = 5; compressor.attack.value = .01; compressor.release.value = .18;
  delay.delayTime.value = .165; feedback.gain.value = .14 + echo * .18; wet.gain.value = echo;
  master.connect(compressor); master.connect(delay); delay.connect(feedback); feedback.connect(delay); delay.connect(wet); wet.connect(compressor); compressor.connect(context.destination);
  let disconnected=false;
  return { master, stop: () => {
    if(disconnected)return;disconnected=true;
    const disconnect=()=>{master.disconnect();delay.disconnect();feedback.disconnect();wet.disconnect();compressor.disconnect();};
    if(context.state!=="running"){disconnect();return;}
    const now=context.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value,now);
    master.gain.linearRampToValueAtTime(0,now+.1);
    window.setTimeout(disconnect,160);
  } };
}

function playTone(context: AudioContext, destination: AudioNode, frequency: number, duration: number, level: number, type: OscillatorType, when: number, detune = 0) {
  if (!frequency) return;
  const oscillator = context.createOscillator(), gain = context.createGain(); oscillator.type = type; oscillator.frequency.value = frequency; oscillator.detune.value = detune;
  gain.gain.setValueAtTime(.0001, when); gain.gain.exponentialRampToValueAtTime(level, when + .014); gain.gain.exponentialRampToValueAtTime(.0001, when + duration);
  oscillator.connect(gain); gain.connect(destination); oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
  oscillator.start(when); oscillator.stop(when + duration + .03);
}

function lowPulse(context: AudioContext, destination: AudioNode, when: number, level: number) {
  const oscillator = context.createOscillator(), gain = context.createGain(); oscillator.type = "sine"; oscillator.frequency.setValueAtTime(82, when); oscillator.frequency.exponentialRampToValueAtTime(39, when + .13);
  gain.gain.setValueAtTime(level, when); gain.gain.exponentialRampToValueAtTime(.0001, when + .15); oscillator.connect(gain); gain.connect(destination);
  oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
  oscillator.start(when); oscillator.stop(when + .16);
}

const shifted = (frequency: number, semitones: number) => frequency ? frequency * Math.pow(2, semitones / 12) : 0;

function scheduleTrack(context:AudioContext,stepMs:number,play:(when:number)=>boolean,stopBus:()=>void){
  let next=context.currentTime+.03,timer=0,stopped=false;
  const stop=()=>{if(stopped)return;stopped=true;window.clearTimeout(timer);stopBus();};
  function tick(){
    if(stopped)return;
    const now=context.currentTime;
    if(next<now+.012)next=now+.03;
    while(next<=now+.095){
      const when=next;next+=stepMs/1000;
      if(!play(when)){timer=window.setTimeout(stop,750);return;}
    }
    timer=window.setTimeout(tick,40);
  }
  tick();
  return stop;
}

export function startGameTheme(context: AudioContext, theme: GameTheme, depthBand = 1, volume=1, cursor={step:0}) {
  const track = theme==="boss"&&depthBand===1?firstBoss:theme==="boss"&&depthBand===10?finalBoss:tracks[theme];
  if(!(volume>0)||track.once&&cursor.step>=track.melody.length)return ()=>{};
  const depth = depthThemeForBand(depthBand), profile = depth.music;
  const transpose = theme === "shop" ? Math.round(profile.transpose / 2) : profile.transpose;
  const density = theme === "shop" ? Math.min(2, profile.density) : profile.density;
  const balance = [1, .96, .9, .84][density - 1];
  const masterLevel = theme === "boss" ? .18 : theme === "battle" ? .155 : theme === "shop" ? .145 : .15;
  const bus = createBus(context, masterLevel*volume, .12 + density * .018);
  let step=cursor.step;
  return scheduleTrack(context,track.stepMs,when=>{
    const i=step%track.melody.length,beat=i%4,rawNote=track.melody[i],note=shifted(rawNote,transpose),bass=shifted(track.bass[i],transpose);
    const depthInterval=profile.counter[i%profile.counter.length],counter=rawNote&&depthInterval!==null?shifted(rawNote,transpose+depthInterval):0;
    const chord=track.chords[Math.floor(i/2)%track.chords.length].map(frequency=>shifted(frequency,transpose)),lap=Math.floor(step/track.melody.length)%4;
    // 主旋律は保ち、階層帯ごとの音域・音色・対旋律だけを変える。層が増えるほど各音を抑え、総音量を揃える。
    playTone(context,bus.master,note,track.stepMs/1000*.78,.061*balance,theme==="dungeon"?profile.voice:track.lead,when);
    if(density>=2&&note) playTone(context,bus.master,note,track.stepMs/1000*.72,.014*balance,"square",when,depthBand%2?7:-7);
    playTone(context,bus.master,bass,track.stepMs/1000*.92,(theme === "shop" ? .028 : .043)*balance,"triangle",when);
    if(density>=2&&counter) playTone(context,bus.master,counter,track.stepMs/1000*(density>=4?1.55:1.2),.017*balance,density>=3?"triangle":"sine",when+.03);
    if(beat===0) chord.forEach((frequency,index)=>playTone(context,bus.master,frequency,track.stepMs/1000*3.45,(.011-index*.0015)*balance,"sine",when+.012));
    if(density>=3&&lap>=1&&note) playTone(context,bus.master,note/2,track.stepMs/1000*.64,.016*balance,"sine",when+.042);
    if(density>=4&&lap>=2&&note) playTone(context,bus.master,note*2,track.stepMs/1000*.34,.011*balance,"triangle",when+.02);
    if(theme === "shop" && beat===2) playTone(context,bus.master,note*1.5,.075,.021*balance,"sine",when+.06);
    if(profile.pulse&&beat===0&&(theme==="dungeon"||theme==="battle"||theme==="boss")) lowPulse(context,bus.master,when,profile.pulse*balance);
    if(track.heavy && (beat===0 || lap>=2&&beat===2)) lowPulse(context,bus.master,when,(lap>=2 ? .058 : .041)*balance);
    step++;cursor.step=step;
    return !track.once||step<track.melody.length;
  },bus.stop);
}

export function startOpeningTheme(context: AudioContext,volume=1) {
  if(!(volume>0))return ()=>{};
  const bus = createBus(context,.18*volume), melody=openingMotif.flat().map(hz), roots=[110,110,98,98,110,110,98,110], thirds=[131,131,123,123,131,131,123,131];
  let step=0;
  return scheduleTrack(context,165,when=>{
    const i=step%melody.length,note=melody[i],root=roots[Math.floor(i/4)%roots.length],third=thirds[Math.floor(i/4)%thirds.length];
    playTone(context,bus.master,note,.13,.057,"triangle",when);
    if(i%4===0){playTone(context,bus.master,root,.56,.053,"sine",when);playTone(context,bus.master,third,.56,.024,"sine",when);playTone(context,bus.master,root*1.5,.56,.018,"triangle",when);}
    if(note)playTone(context,bus.master,note/2,.17,.023,"triangle",when+.03);
    step=(step+1)%melody.length;return true;
  },bus.stop);
}
