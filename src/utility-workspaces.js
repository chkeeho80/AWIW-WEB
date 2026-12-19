import {createLazyWorkspace, loadWorkspaceStyles} from './lazy-workspace.js';

// Settings is one screen rebuilt in ui/ (ui/screens/settings/index.ts): mounted once when the person comes to
// #settings/*, told only show(leaf, params) while they move between its leaves and queries, unmounted when they leave.
// Tasks and History deliberately share one native Activity owner so its two view states and existing source/identity
// navigation remain intact.
export function createUtilityWorkspaces({toast,navigate,settingsContext,
  document=globalThis.document,styleLoader=loadWorkspaceStyles,text=key=>key,onError,onReady,onPhase=()=>{}}={}) {
  let active=null,settingsShown=false,screen=null;
  const report=phase=>{try{onPhase(phase);}catch{/* Optional local timing only. */}};
  const shared={document,text,onError,onReady,
    styleLoader:async(doc,paths)=>{await styleLoader(doc,paths);report('styles');}};
  const records=createLazyWorkspace({...shared,styles:['/src/records-day.css'],
    load:async()=>{const module=await import('./records-day.js');report('code');return module;},
    create:module=>{report('mount');const owner=module.createRecordsDay({toast,navigate});
      return {mount(target,...args){target.innerHTML=owner.render(...args);return owner.mount(target,...args);},unmount:()=>owner.unmount()};}});
  const settings=createLazyWorkspace({...shared,
    load:async()=>{const module=await import('../ui/screens/settings/index.ts');report('code');return module;},
    create:module=>{report('mount');screen=module;
      return {mount(target,leaf,params){module.mount(target,settingsContext,leaf,params);settingsShown=true;},unmount(){settingsShown=false;module.unmount();}};}});
  return {
    mount(target,category,leaf,params){
      active?.unmount();
      if(category==='tasks'||category==='activity'){
        active=records;return records.mount(target,category==='tasks'?'tasks':'history',params);
      }
      active=settings;return settings.mount(target,leaf,params);
    },
    /** Another settings leaf or query while settings is on screen; false when it is not (the shell mounts it then). */
    showSettings(leaf,params){return active===settings&&settingsShown&&screen.show(leaf,params);},
    unmount(){active?.unmount();active=null;},
  };
}
