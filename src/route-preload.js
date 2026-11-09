// Speculative reads only: this async head script never evaluates a workspace,
// creates an owner, applies route CSS, or requests settings. Fixed current-route
// paths overlap the shell's import graph without trusting values from the hash.
(() => {
  const common=['/src/settings-workbench.css','/src/studio-settings.css'];
  const routes={
    general:{modules:['/src/utilities.js','/src/theme-settings.js','/src/component-settings.js','/src/server-controls.js'],styles:[...common,'/src/server-controls.css']},
    updates:{modules:[],styles:[...common,'/src/settings-updates-v3.css']},
    downloads:{modules:['/src/download-settings.js','/src/download-categories.js'],styles:[...common,'/src/download-settings.css']},
    civitai:{modules:['/src/connection-settings.js','/src/civitai-settings-view.js'],styles:common},
    'ai-connections':{modules:['/src/ai-connection-settings.js','/src/remote-ai-connection-settings.js','/src/settings-layout-v2.js','/src/ai-capability-options.js'],styles:[...common,'/src/settings-ai-v3.css']},
  };
  try {
    const match=/^#\/?settings\/([^/?#]+)(?:[/?#]|$)/.exec(location.hash);
    if(!match||!Object.hasOwn(routes,match[1]))return;
    const selected=routes[match[1]];
    for(const [kind,paths]of[['modulepreload',selected.modules],['preload',selected.styles]]){
      for(const path of paths){
        if(document.head.querySelector('link[href="'+path+'"]'))continue;
        const link=document.createElement('link');link.rel=kind;link.href=path;
        if(kind==='modulepreload')link.crossOrigin='anonymous';else link.setAttribute('as','style');
        document.head.append(link);
      }
    }
  }catch{/* Preload support or an early head failure must not affect app startup. */}
})();
