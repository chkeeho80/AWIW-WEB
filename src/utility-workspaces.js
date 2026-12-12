import {createLazyWorkspace, loadWorkspaceStyles} from './lazy-workspace.js';

const settingsStyles=['/src/settings-workbench.css','/src/studio-settings.css'];
const frame=body=>`<div class="live-utilities settings-v2 settings-v3-shell"><div class="settings-v2-panel"><div data-settings-panel>${body}</div></div></div>`;

// Settings leaves share their frame, not their imports, reads, or pollers.
// Tasks and History deliberately share one native Activity owner so its two
// view states and existing source/identity navigation remain intact.
export function createUtilityWorkspaces({escapeHtml,toast,navigate,openModel,openMedia,componentPreferences,appUpdates,
  document=globalThis.document,styleLoader=loadWorkspaceStyles,text=key=>key,onError,onReady,onPhase=()=>{}}={}) {
  let active=null;
  const report=phase=>{try{onPhase(phase);}catch{/* Optional local timing only. */}};
  const ownerOptions={escapeHtml,toast,navigate,openModel,openMedia,componentPreferences,appUpdates};
  const shared={document,text,onError,onReady,
    styleLoader:async(doc,paths)=>{await styleLoader(doc,paths);report('styles');}};
  function workspace(load,create,styles,{settings=false}={}) {
    return createLazyWorkspace({...shared,styles,
      load:async()=>{const module=await load();report('code');return module;},
      create:module=>{
        report('mount');
        const owner=create(module);
        let generation=0;
        return {mount(target,...args){
          const own=++generation;
          target.innerHTML=settings?frame(owner.render(...args)):owner.render(...args);
          const pending=owner.mount(settings?target.querySelector('[data-settings-panel]'):target,...args);
          // Native Settings mount promises include their initial API reads.
          // As before, show their disabled/read-only controls immediately;
          // those owners retain their own errors and request-abort guards.
          if(settings){
            void Promise.resolve(pending).catch(()=>{if(own===generation)onError?.(text('workspaceLoadError'));});
            return;
          }
          return pending;
        },unmount:()=>{generation++;return owner.unmount();}};
      }});
  }
  const general=workspace(()=>import('./utilities.js'),module=>module.createUtilities(ownerOptions),[...settingsStyles,'/src/server-controls.css','/src/prompt-ai.css']);
  const updates=workspace(()=>appUpdates,owner=>owner||{render:()=>'',mount:()=>{},unmount:()=>{}},[...settingsStyles,'/src/settings-updates-v3.css'],{settings:true});
  const downloads=workspace(()=>import('./download-settings.js'),module=>module.createDownloadSettings(ownerOptions),[...settingsStyles,'/src/download-settings.css'],{settings:true});
  const connections=workspace(()=>import('./connection-settings.js'),module=>module.createConnectionSettings(ownerOptions),settingsStyles,{settings:true});
  const youtube=workspace(()=>import('./youtube-connection-settings.js'),module=>module.createYouTubeConnectionSettings(ownerOptions),[...settingsStyles,'/src/youtube-connection-settings.css'],{settings:true});
  const ai=workspace(()=>import('./ai-connection-settings.js'),module=>module.createAiConnectionSettings(ownerOptions),[...settingsStyles,'/src/settings-ai-v3.css'],{settings:true});
  const records=workspace(()=>import('./records-day.js'),module=>module.createRecordsDay(ownerOptions),['/src/records-day.css']);
  // Settings is the globe; the page a category opens is one of the settings pages above, mounted beside it.
  const settingPages={general,updates,downloads,'ai-connections':ai,civitai:connections,youtube};
  const globe=workspace(()=>import('./settings-globe.js'),module=>module.createSettingsGlobe({...ownerOptions,pages:{open(leaf,host,params){const page=settingPages[leaf]||general;void Promise.resolve(page.mount(host,params)).catch(()=>{});return()=>page.unmount();}}}),['/src/settings-globe.css']);
  return {
    mount(target,category,leaf,params){
      active?.unmount();
      if(category==='tasks'||category==='activity'){
        active=records;return records.mount(target,category==='tasks'?'tasks':'history',params);
      }
      active=globe;
      return globe.mount(target,settingPages[leaf]?leaf:'civitai',params);
    },
    unmount(){active?.unmount();active=null;},
  };
}
