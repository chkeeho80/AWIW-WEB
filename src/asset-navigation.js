// Asset history is part of the URL, so browser Back and reload share the same
// behavior as the workspace controls. No data or DOM state is stored here.
export function readAssetRoute(hash){
  const [path,search='']=String(hash||'').replace(/^#/,'').split('?');
  const base=path||'assets/models',id=new URLSearchParams(search).get('asset');
  const type=base==='assets/models'?'model':base==='assets/images'?'image':base==='assets/videos'?'video':base==='assets/music'?'audio':null;
  return {base,target:type&&id?{type,id}:null};
}
export function createAssetNavigation({location,history,apply,capture=value=>value}){
  let seen='',closeDestination='';
  const url=target=>'#assets/'+(target.type==='model'?'models':target.type==='video'?'videos':target.type==='audio'?'music':'images')+'?'+new URLSearchParams({asset:target.id});
  function write(target){
    const hash=url(target);if(location.hash===hash)return false;
    const route=readAssetRoute(location.hash),previous=route.target?history.state?.awiwAsset:null;
    const entry={depth:(previous?.depth||0)+1,root:previous?.root||(route.target?'#'+route.base:location.hash||'#'+route.base)};
    history.pushState({...history.state,awiwAsset:entry},'',hash);seen=location.hash;return true;
  }
  function show(target,options={}){const origin=capture(options.origin);if(options.replace){history.replaceState(history.state,'',url(target));seen=location.hash;}else write(target);apply(readAssetRoute(location.hash),{...options,origin});}
  function changed(target,options={}){
    if(target){write(target);return;}
    if(options.replace){const route=readAssetRoute(location.hash);closeDestination='';history.replaceState({...history.state,awiwAsset:null},'','#'+route.base);seen=location.hash;apply(readAssetRoute(location.hash));return;}
    close();
  }
  function close(){
    const route=readAssetRoute(location.hash);if(!route.target)return;
    const entry=history.state?.awiwAsset;
    if(entry?.depth>0){closeDestination=entry.root;history.go(-entry.depth);return;}
    history.replaceState({...history.state,awiwAsset:null},'','#'+route.base);seen=location.hash;apply(readAssetRoute(location.hash));
  }
  function back(){if(history.state?.awiwAsset?.depth>0)history.back();else close();}
  function sync(options={}){
    if(closeDestination){const destination=closeDestination;closeDestination='';if(location.hash!==destination)history.replaceState({...history.state,awiwAsset:null},'',destination);}
    if(seen===location.hash&&!options.force)return;seen=location.hash;apply(readAssetRoute(location.hash),{restoring:true,...options});
  }
  return {show,changed,close,back,sync};
}
