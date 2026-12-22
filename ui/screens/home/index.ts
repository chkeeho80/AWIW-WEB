import {firstRun} from '../../data/first-run.ts';
import type {HomeContext} from './context.ts';
import {FirstRun} from './first-run.ts';
import {HomeSky} from './sky-screen.ts';

// A first visit gets the welcome; afterwards Home is the sky where one sentence becomes one result.
let visit=0,current:HTMLElement|undefined;
export async function mount(host:HTMLElement,context:HomeContext){
  const mine=++visit,{firstRun:first,step}=await firstRun();
  const show=(screen:HTMLElement)=>{
    if(mine!==visit)return;
    current=screen;
    host.replaceChildren(screen);
  };
  const sky=()=>show(Object.assign(new HomeSky(),{context}));
  if(first)show(Object.assign(new FirstRun(),{context,step,done:sky}));
  else sky();
}
export function unmount(){
  visit++;
  current?.remove();
  current=undefined;
}
