import type {SkyEntry} from '../../data/home.ts';
import {waveform} from '../../data/library-tracks.ts';
import {Burst} from './burst.ts';
import {FACES} from './faces.ts';
import {clamp,hash,seeded,type Lights} from './light.ts';
import {SongGalaxy} from './song-galaxy.ts';
import type {Rgb,SoundBody} from './sound-body.ts';
import {Speaker} from './speaker.ts';

/** How loud a sound is along its length, the loudest point being 1. */
export type Loudness={peaks:number[];seconds:number};
type Sound=Pick<SkyEntry,'assetId'|'kind'|'by'|'seconds'>;

/** A sound whose loudness cannot be read gets a calm made-up one. */
function calm({assetId,seconds=8}:Sound):Loudness{
  const seed=hash(assetId)%97,random=seeded(seed);
  return {seconds,peaks:Array.from({length:160},(_,i)=>.18+.5*Math.abs(Math.sin(i*.12+seed))*(.6+.4*random()))};
}
export async function loudnessOf(sound:Sound,signal:AbortSignal):Promise<Loudness>{
  try{
    // Twenty places a second follow speech; finer than that leaves holes between the decoder's own steps.
    const {peaks,duration}=await waveform(sound.assetId,signal,clamp(Math.round((sound.seconds||12)*20),64,512)),top=Math.max(...peaks);
    if(top>0&&duration>0)return {seconds:duration,peaks:peaks.map(value=>value/top)};
  }catch{/* The calm shape stands in. */}
  return calm(sound);
}
/** The first word that tells who speaks decides; a voice nobody described is a man's. */
const WHO=/(여성|여자|소녀|\b(?:woman|female|girl|sohee|vivian|serena|ono_anna)\b)|남성|남자|소년|\b(?:man|male|boy|ryan|aiden|dylan|eric)\b/i;
export function bodyOf({assetId,kind,by=''}:Sound,{peaks,seconds}:Loudness,lights:Lights):SoundBody{
  const shape={peaks,seconds,seed:hash(assetId)};
  if(kind==='music')return new SongGalaxy(shape);
  if(kind==='voice')return new Speaker(shape,FACES[WHO.exec(by)?.[1]?'woman':'man']);
  return new Burst(shape,lights.kind[kind].rgb.split(',').map(Number) as unknown as Rgb);
}
