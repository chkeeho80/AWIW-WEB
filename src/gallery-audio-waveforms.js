// Paint only measured peaks returned by the registered-file waveform owner.
// The list reads visible rows in a small queue; nothing is inferred or generated.
export function createGalleryAudioWaveforms({getRoot,request,pathForId=id=>'/api/gallery/images/'+encodeURIComponent(id)+'/waveform?bins=192',unavailableText=()=> 'Waveform unavailable'}={}){
  const cache=new Map(),pending=new Set();let running=0,epoch=0;
  const key=node=>node.dataset.audioWaveformKey;
  function draw(node,value){
    const context=node.getContext('2d');if(!context)return;
    const width=node.width,height=node.height,peaks=value.peaks;
    context.clearRect(0,0,width,height);const color=getComputedStyle(node).color;context.fillStyle=color;node.dataset.waveformColor=color;
    const step=width/peaks.length;
    for(let index=0;index<peaks.length;index++){
      const size=Math.max(1,Math.min(1,peaks[index])*height*.92);
      context.fillRect(index*step,(height-size)/2,Math.max(1,step*.6),size);
    }
    node.dataset.waveformState='ready';node.dataset.waveformDuration=String(value.duration);
    const help=node.parentElement?.querySelector('[data-audio-waveform-help]');if(help)help.hidden=true;
  }
  function sync(){
    const root=getRoot?.();
    if(!root||typeof root.ownerDocument?.defaultView?.CanvasRenderingContext2D!=='function')return;
    const scroll=root.querySelector('.asset-library-scroll'),bounds=scroll?.getBoundingClientRect();
    const nodes=[...root.querySelectorAll('canvas[data-audio-waveform]')].filter(node=>{
      if(node.closest('.gallery-quick'))return true;
      const rect=node.getBoundingClientRect();return !bounds||rect.bottom>=bounds.top&&rect.top<=bounds.bottom;
    }).sort((a,b)=>Number(!!b.closest('.gallery-quick'))-Number(!!a.closest('.gallery-quick'))).slice(0,16);
    for(const node of nodes){
      const id=key(node),value=cache.get(id);
      if(value){if(node.dataset.waveformState!=='ready'||node.dataset.waveformColor!==getComputedStyle(node).color)draw(node,value);continue;}
      if(pending.has(id)||node.dataset.waveformState==='unavailable'||running>=2)continue;
      pending.add(id);running++;const own=epoch;
      request(pathForId(node.dataset.audioWaveform))
        .then(value=>{
          if(!Array.isArray(value?.peaks)||!value.peaks.length||value.peaks.length>512||!value.peaks.every(p=>Number.isFinite(p)&&p>=0&&p<=1)||!Number.isFinite(value.duration)||value.duration<0)throw Error('Waveform unavailable');
          if(own!==epoch)return;if(cache.size>=160)cache.delete(cache.keys().next().value);cache.set(id,value);
          for(const current of getRoot()?.querySelectorAll('canvas[data-audio-waveform]')||[])if(key(current)===id)draw(current,value);
        }).catch(()=>{if(own!==epoch)return;for(const current of getRoot()?.querySelectorAll('canvas[data-audio-waveform]')||[])if(key(current)===id){current.dataset.waveformState='unavailable';const help=current.parentElement?.querySelector('[data-audio-waveform-help]');if(help){help.hidden=false;help.textContent=unavailableText();}}})
        .finally(()=>{if(own===epoch)pending.delete(id);running--;if(getRoot())sync();});
    }
  }
  return{sync,dispose(){epoch++;pending.clear();}};
}
