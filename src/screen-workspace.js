import {createLazyWorkspace} from './lazy-workspace.js';
import {readAssetRoute} from './asset-navigation.js';

const context=()=>import('./screen-context.js');

/**
 * A Create or Edit screen in ui/. Every visit gets a new view; what another page hands over ("edit this picture")
 * opens the screen first and reaches the view that visit made. Going elsewhere in between drops it.
 */
export function createWorkScreen({route,load,contextFor,navigate,...lazy}) {
  let view=null,arrive=null,stage;
  const drop=()=>{arrive?.(null);arrive=null;};
  const hand=method=>async value=>{
    let target=view;
    if(!target){
      drop();
      const arrived=new Promise(resolve=>{arrive=resolve;});
      navigate(...route.split('/'));
      target=await arrived;
    }
    return target?target[method](value):false;
  };
  const screen=createLazyWorkspace({...lazy,load:()=>Promise.all([load(),context()]),create:([module,contexts])=>({
    async mount(host,options){
      stage=host;
      const ctx=contextFor(contexts);
      view=module.mount(host,ctx,options);
      arrive?.(view);arrive=null;
      if(route.startsWith('composer/'))contexts.carryLight(host.firstElementChild);
      await view.ready;
      ctx.workControls.ready();
    },
    unmount(){contexts.leaveLight(stage.firstElementChild);view?.unmount();view=null;},
    ...Object.fromEntries(['openAsset','openWork','openImage','openSettings','openPrompt','openPhoto','openRecommendedPair','receiveEditedAsset','receiveVideo'].map(name=>[name,hand(name)]))
  })});
  return {...screen,unmount(){
    if(readAssetRoute(location.hash).base!==route)drop();
    screen.unmount();
  }};
}

/** A Library screen in ui/: one view per visit, and it only sends. */
export function createLibraryScreen({load,contextFor,...lazy}) {
  return createLazyWorkspace({...lazy,load:()=>Promise.all([load(),context()]),create:([module,contexts])=>({
    mount:host=>module.mount(host,contextFor(contexts)),unmount:()=>module.unmount()})});
}
