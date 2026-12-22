import type {SkyEntry} from '../../data/home.ts';

/** Drawing helpers Home's canvases share. A colour is its three numbers, "r,g,b". */
export type Sprite=HTMLCanvasElement;
export type Kind=SkyEntry['kind'];
export const KINDS=['image','video','music','sfx','voice'] as const;
export const isSound=(kind:Kind)=>kind!=='image'&&kind!=='video';

export const ease=(x:number)=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;
export const clamp=(x:number,min=0,max=1)=>Math.max(min,Math.min(max,x));
export function gauss(){
  let u=0,v=0;
  while(!u)u=Math.random();
  while(!v)v=Math.random();
  return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);
}
/** The same numbers every time for the same seed, so a result keeps its place in the sky. */
export function seeded(seed:number){
  let s=seed%2147483646+1;
  return ()=>{s=s*16807%2147483647;return (s-1)/2147483646;};
}
export function hash(text:string){
  let h=7;
  for(const c of text)h=(h*31+c.charCodeAt(0))%2147483647;
  return h;
}
/** A soft point of light: white in the middle, then the colour, then nothing. */
export function tinted(colour:string,alpha:number):Sprite{
  const size=32,half=size/2,canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const g=canvas.getContext('2d')!,light=g.createRadialGradient(half,half,0,half,half,half);
  light.addColorStop(0,'rgba(255,255,255,1)');
  light.addColorStop(.18,`rgba(${colour},${alpha})`);
  light.addColorStop(.5,`rgba(${colour},.18)`);
  light.addColorStop(1,'rgba(0,0,0,0)');
  g.fillStyle=light;g.fillRect(0,0,size,size);
  return canvas;
}
/** Draws a sprite with its middle at x, y. */
export function glow(g:CanvasRenderingContext2D,sprite:Sprite,x:number,y:number,radius:number,height=radius){
  g.drawImage(sprite,x-radius,y-height,radius*2,height*2);
}

const STARLIGHT={core:['255,236,190',.95],lime:['212,242,90',.9],blue:['130,160,255',.85],white:['235,240,255',.9],
  orange:['255,178,110',.85],red:['255,112,92',.85]} as const;
export type Starlight=keyof typeof STARLIGHT;
export type Lights={star:Record<Starlight,Sprite>;kind:Record<Kind,{rgb:string;sprite:Sprite}>};
/** The colour of each kind is a design value (--home-light-…); the canvases read it from the screen. */
export function readLights(screen:Element):Lights{
  const style=getComputedStyle(screen);
  const star=Object.fromEntries(Object.entries(STARLIGHT).map(([name,[rgb,alpha]])=>[name,tinted(rgb,alpha)])) as Lights['star'];
  const kind=Object.fromEntries([...KINDS,'audio' as const].map(name=>{
    const rgb=style.getPropertyValue('--home-light-'+name).match(/\d+/g)!.join();
    return [name,{rgb,sprite:tinted(rgb,.8)}];
  })) as Lights['kind'];
  return {star,kind};
}
