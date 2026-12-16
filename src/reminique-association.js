import { currentWork } from './reminique-continuity.js';
import { associationPreview } from './reminique-connections.js';

// Use the active tab or an actual open Library detail, never the most recent
// work, a filename, draft fields, or an ID supplied by the address bar.
export function currentSubject(work=currentWork().work){
  if(work)return {work};
  const selector=({'#assets/images':'.library-table.is-focused.is-settled [data-lt-hero]',
    '#assets/videos':'.lr-big.is-on','#assets/music':'.ld-now'})[location.hash.split('?')[0]];
  if(!selector)return;
  const details=[...document.querySelectorAll(selector+'[data-reminique-asset], [data-asset-detail][data-asset-id]')]
    .filter(e=>e.getClientRects().length);
  if(details.length!==1)return;
  const asset=details[0].dataset.reminiqueAsset||details[0].dataset.assetId;
  if(asset&&/^[\w-]{1,160}$/.test(asset))return {asset};
}

const key=scope=>scope?.work?scope.work.kind+':'+scope.work.id:scope?.asset?'asset:'+scope.asset:'';
export function mountAssociation({shell,L,enabled,present,leave,cancelIdle}){
  const star=shell.querySelector('.rmc-star'),button=shell.querySelector('.rmc-association');
  let selected='',timer,task,following=false,lastRead=0;
  const scope=()=>enabled()&&!document.hidden?currentSubject():undefined;
  function display(item){
    star.classList.toggle('rmc-linked',!!item?.hint);
    if(item?.hint)star.setAttribute('aria-description',L('이 작품에서 떠오른 기억이 있어','A memory came to mind'));
    else star.removeAttribute('aria-description');
    button.hidden=!item;
    button.querySelector('small').textContent=L('문득 떠오른 기억','A memory came to mind');
    button.querySelector('strong').textContent=item?.title||'';
    button.title=item?.title||'';
  }
  function cancel(){
    clearTimeout(timer);
    task?.abort();task=null;
  }
  async function read(subject){
    if(!subject||key(subject)!==key(scope()))return;
    const request=task=new AbortController();
    try{
      const item=await associationPreview(subject,L,request.signal);
      if(task===request&&key(scope())===key(subject))display(item);
    }catch{if(task===request)display();}
    finally{if(task===request){task=null;lastRead=Date.now();}}
  }
  function update(subject,refresh,delay){
    const next=key(subject);
    if(next!==selected){
      selected=next;
      cancel();display();cancelIdle();
      if(following){following=false;leave();}
    }else if(!refresh)return;
    cancel();
    if(subject)timer=setTimeout(()=>void read(subject),delay);
  }
  function sync(work){
    update(enabled()&&!document.hidden?currentSubject(work):undefined,false,650);
  }
  function refresh(){
    update(scope(),true,0);
  }
  function open(proposal){
    const subject=scope();
    update(subject,false,0);
    following=true;
    present(subject||null,proposal);
  }
  function reset(){
    following=false;
    display();refresh();
  }
  button.onclick=()=>open();
  // The existing tab check also covers programmatic switches. Recheck after
  // edits settle, without polling the server or reading the contents of edits.
  function activity(event){
    if(shell.contains(event.target))return;
    const before=selected;
    requestAnimationFrame(()=>{
      sync();
      if(before&&selected===before&&Date.now()-lastRead>15000&&!task)
        update(scope(),true,1800);
    });
  }
  for(const name of ['click','change','keyup'])document.addEventListener(name,activity,{passive:true,capture:true});
  window.addEventListener('hashchange',()=>{cancel();display();selected='';if(following)leave();cancelIdle();sync();});
  window.addEventListener('focus',refresh);
  window.addEventListener('pagehide',()=>{following=false;cancel();display();selected='';});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){cancel();display();}else refresh();});
  return {open,sync,scope,refresh,reset,subject:()=>key(scope()),
    canSuggest:()=>!!selected&&selected===key(scope())&&star.classList.contains('rmc-linked')};
}
