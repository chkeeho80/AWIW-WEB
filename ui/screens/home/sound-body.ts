import {clamp} from './light.ts';
import type {Point} from './points.ts';

export type Rgb=readonly [number,number,number];
/** Where a body stands: its middle and how large it is; 1 is its size among the results at 1080p. `unit` is the stage's height over 1080. */
export type Spot={x:number;y:number;scale:number;unit:number};
/** The sound as it plays: seconds, how far along it is (0 to 1) and how loud it is now (0 to 1). */
export type Playing={at:number;part:number;loud:number};
/** What a sound looks like. Built once from its own loudness and drawn every frame. */
export interface SoundBody {
  draw(g:CanvasRenderingContext2D,spot:Spot,light:number,time:number,playing?:Playing):void;
  /** Dots in the shape it has at `time`, for the galaxy of a finished result to fall into. */
  points(spot:Spot,time:number):Point[];
  /** Its place when it is opened; `under` when the sentence it was made from stands above it. */
  place(width:number,height:number,under:boolean):Spot;
  /** Which part of the sound is at a point of the opened body. */
  partAt?(x:number,y:number,spot:Spot,time:number):number|undefined;
}
export type Shape={peaks:number[];seconds:number;seed:number};

export const mix=(a:Rgb,b:Rgb,t:number):Rgb=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
export const paint=(colour:Rgb)=>`rgb(${colour.map(Math.round)})`;
export const plain=(colour:Rgb)=>colour.map(Math.round).join();
/** Loudness at a part of the sound, between the measured places. */
export function loudAt(peaks:readonly number[],part:number){
  const place=clamp(part)*(peaks.length-1),n=Math.floor(place),here=peaks[n]??0;
  return here+((peaks[n+1]??here)-here)*(place-n);
}
export const smooth=(peaks:readonly number[],reach:number)=>peaks.map((_,i)=>{
  const near=peaks.slice(Math.max(0,i-reach),i+reach+1);
  return near.reduce((sum,value)=>sum+value,0)/near.length;
});
/** A bell-shaped spread from the body's own random numbers. */
export const spread=(random:()=>number)=>Math.sqrt(-2*Math.log(random()+1e-9))*Math.cos(2*Math.PI*random());
/** The width of one grain: it grows a little with the body, and with the stage. */
export const grain=({scale,unit}:Spot)=>{const px=Math.max(1,unit*.95);return clamp(.55+scale/px*.33,.8,1.9)*px};
