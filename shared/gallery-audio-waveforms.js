// Paint only measured peaks returned by the registered-file waveform owner.
// The list reads visible rows in a small queue; nothing is inferred or generated.
// A waveform is drawn as thin flowing lines, not bars or a filled block: a
// line swings above and below the middle, and how far it swings at each point
// follows the measured loudness there. Two fainter lines trail it slightly out
// of step so the sound reads as a soft moving wave.
export function easedPeaks(peaks){return peaks.map((value,index)=>{const a=peaks[index-1]??value,b=peaks[index+1]??value;return Math.min(1,Math.max(0,(a+2*value+b)/4));});}
export function loudnessAt(eased,at){const n=eased.length;if(!n)return 0;const p=Math.max(0,Math.min(1,at))*(n-1),i=Math.floor(p),f=p-i,s=f*f*(3-2*f);return eased[i]*(1-s)+eased[Math.min(n-1,i+1)]*s;}
export const WAVE_STRANDS=[{scale:1,shift:0,rate:1,alpha:1},{scale:.7,shift:1.1,rate:1.17,alpha:.5},{scale:.45,shift:2.3,rate:.84,alpha:.3}];
// Points of each line, x from 0 to width. The spacing of the swings drifts
// gently along the sound and differs a little per line, so the lines weave.
export function waveformLines(peaks,width=1000,height=100,fill=.9,swings=0){
  const eased=easedPeaks(peaks),cycles=swings||Math.max(6,Math.round(10+eased.length*.09)),steps=Math.max(240,Math.round(width/3)),mid=height/2,half=height*fill/2;
  return WAVE_STRANDS.map(strand=>{const points=[];let phase=strand.shift;for(let k=0;k<=steps;k++){const at=k/steps;
    points.push([at*width,mid+Math.sin(phase)*loudnessAt(eased,at)*half*strand.scale]);
    phase+=cycles*Math.PI*2/steps*strand.rate*(.7+.6*(.5+.5*Math.sin(at*9.1+strand.shift*2)));}return {...strand,points};});
}
// SVG path data for the lines (used where the waveform is SVG).
export function waveformPaths(peaks,width=1000,height=100,fill=.9,swings=0){
  return waveformLines(peaks,width,height,fill,swings).map(line=>({...line,d:'M'+line.points.map(([x,y])=>x.toFixed(1)+' '+y.toFixed(1)).join('L')}));
}
// shownWidth: the CSS width it is seen at, so thin lines stay thin and the
// swings stay about 16 px apart however large the canvas is.
// spacing: about how many shown pixels one swing takes (wider = calmer).
export function traceWaveform(context,peaks,width,height,fill=.9,shownWidth=width,spacing=16){
  const colour=context.strokeStyle,pixel=width/Math.max(1,shownWidth),swings=Math.max(5,Math.round(shownWidth/Math.max(4,spacing)));context.save();context.lineJoin='round';context.lineCap='round';
  for(const line of waveformLines(peaks,width,height,fill,swings).reverse()){context.globalAlpha=line.alpha;context.lineWidth=pixel*(line.scale===1?1.3:.9);context.strokeStyle=colour;
    context.beginPath();line.points.forEach(([x,y],i)=>i?context.lineTo(x,y):context.moveTo(x,y));context.stroke();}
  context.restore();
}
export function createGalleryAudioWaveforms({getRoot,request,pathForId=id=>'/api/gallery/images/'+encodeURIComponent(id)+'/waveform?bins=192',unavailableText=()=> 'Waveform unavailable'}={}){
  const cache=new Map(),pending=new Set();let running=0,epoch=0;
  const key=node=>node.dataset.audioWaveformKey;
  function draw(node,value){
    const context=node.getContext('2d');if(!context)return;
    const width=node.width,height=node.height,peaks=value.peaks;
    context.clearRect(0,0,width,height);const color=getComputedStyle(node).color;context.strokeStyle=color;node.dataset.waveformColor=color;
    traceWaveform(context,peaks,width,height,.9,node.clientWidth||width,Number(node.dataset.waveformSpacing)||16);
    node.dataset.waveformState='ready';node.dataset.waveformDuration=String(value.duration);
    const help=node.parentElement?.querySelector('[data-audio-waveform-help]');if(help)help.hidden=true;
  }
  function sync(){
    const root=getRoot?.();
    if(!root||typeof root.ownerDocument?.defaultView?.CanvasRenderingContext2D!=='function')return;
    const scroll=root.querySelector('.asset-library-scroll'),bounds=scroll?.getBoundingClientRect();
    const nodes=[...root.querySelectorAll('canvas[data-audio-waveform]')].filter(node=>{
      if(node.closest('.gallery-quick,.gallery-audio-stage'))return true;
      const rect=node.getBoundingClientRect();return !bounds||rect.bottom>=bounds.top&&rect.top<=bounds.bottom;
    }).sort((a,b)=>Number(!!b.closest('.gallery-quick,.gallery-audio-stage'))-Number(!!a.closest('.gallery-quick,.gallery-audio-stage'))).slice(0,16);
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
