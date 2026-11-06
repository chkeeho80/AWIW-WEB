// A visual comparison of two actual media files. The rendered player owns time
// and sound; the muted original follows its recorded source-range offset.
export function createVideoEditComparison({stage,media,sourceUrl,sourceStart=0,labels=key=>key}) {
  const doc=stage.ownerDocument,events=new doc.defaultView.AbortController(),signal=events.signal;
  const wrapper=doc.createElement('div');wrapper.className='ev-split-comparison';
  const original=doc.createElement('video');original.src=sourceUrl;original.muted=true;original.playsInline=true;original.preload='metadata';original.className='ev-comparison-original';original.setAttribute('aria-label',labels('original'));
  const handle=doc.createElement('input');handle.type='range';handle.min='0';handle.max='100';handle.step='1';handle.value='50';handle.className='ev-comparison-slider';handle.setAttribute('aria-label',labels('comparisonPosition'));
  const line=doc.createElement('span');line.className='ev-comparison-line';line.setAttribute('aria-hidden','true');
  const caption=doc.createElement('span');caption.className='ev-comparison-labels';caption.textContent=labels('original')+' / '+labels('processed');
  media.classList.add('ev-comparison-result');wrapper.append(media,original,line,handle,caption);stage.replaceChildren(wrapper);stage.classList.add('has-comparison');
  const position=()=>wrapper.style.setProperty('--ev-compare-position',handle.value+'%');
  const sync=()=>{const time=Math.max(0,(Number(media.currentTime)||0)+sourceStart);if(Math.abs((Number(original.currentTime)||0)-time)>.08)try{original.currentTime=time;}catch{}original.playbackRate=media.playbackRate||1;};
  for(const name of ['timeupdate','seeking','seeked','loadedmetadata','ratechange'])media.addEventListener(name,sync,{signal});
  original.addEventListener('loadedmetadata',sync,{signal});
  media.addEventListener('play',()=>{sync();try{void original.play()?.catch(()=>{});}catch{}},{signal});
  media.addEventListener('pause',()=>{try{original.pause();}catch{}},{signal});
  handle.addEventListener('input',position,{signal});position();sync();
  return {update:sync,finish(){},destroy(){events.abort();try{original.pause();}catch{}stage.classList.remove('has-comparison');}};
}
