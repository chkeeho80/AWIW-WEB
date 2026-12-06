import { createHomeCosmos } from './home-cosmos.js';
import { createHomeFirstRun, readFirstRun } from './home-first-run.js';

// Home: a first visit gets the welcome conversation; afterwards Home is the
// sky where one sentence becomes one result.
export function createHomeWorkspace({fetcher=(...args)=>fetch(...args),openMedia}={}) {
 let firstRun=null,cosmos=null,mountToken=0;
 function render(){return '<div class="hc"></div>';}
 function mountCosmos(element){cosmos=createHomeCosmos({fetcher,openMedia});cosmos.mount(element);}
 function mount(element){
  unmount();const token=++mountToken;
  void readFirstRun(fetcher).then(first=>{
   if(token!==mountToken||!element.isConnected)return;
   if(!first){mountCosmos(element);return;}
   firstRun=createHomeFirstRun({fetcher,onDone:()=>{firstRun=null;if(token===mountToken&&element.isConnected)mountCosmos(element);}});firstRun.mount(element);
  });
 }
 function unmount(){mountToken++;firstRun?.close();firstRun=null;cosmos?.unmount();cosmos=null;}
 return {render,mount,unmount};
}
