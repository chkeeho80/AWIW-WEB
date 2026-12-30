import {startInPcLanguage} from '../../data/app-language.ts';
import {firstRun} from '../../data/first-run.ts';
import type {HomeContext} from './context.ts';
import {FirstRun} from './first-run.ts';
import {HomeSky} from './sky-screen.ts';

// A first visit gets the welcome, which lands on Home; afterwards Home is the sky where one sentence becomes one result.
let visit=0,place:HTMLElement|undefined,welcome:FirstRun|undefined;
export async function mount(host:HTMLElement,context:HomeContext){
  const mine=++visit,{firstRun:first,step}=await firstRun();
  // Another language draws the page again.
  if(first)await startInPcLanguage();
  if(mine!==visit)return;
  place=host;
  const sky=(welcomed=false)=>Object.assign(new HomeSky(),{context,welcomed});
  if(!first){host.replaceChildren(sky());return;}
  welcome=Object.assign(new FirstRun(),{context,step,home(){
    const home=sky(true);
    host.prepend(home);
    welcome=undefined;
    return home;
  }});
  host.replaceChildren(welcome);
}
/** Another language: the welcome says the same step in it. Home itself is drawn again. */
export function reword(){
  welcome?.requestUpdate();
  return !!welcome;
}
export function unmount(){
  visit++;welcome=undefined;
  place?.replaceChildren();
  place=undefined;
}
