export function createVideoReferenceRangePicker({getHost,tr,esc}) {
  let dialog=null,resolvePending=null,objectUrl='';
  function close(value=null){const done=resolvePending;resolvePending=null;const old=dialog;dialog=null;if(old){const media=old.querySelector('video,audio');media?.pause?.();if(media)media.removeAttribute('src');try{old.close();}catch{}old.remove();}if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl='';}done?.(value);}
  function open({kind,file,asset,maximum=15}={}) {
    close();const host=getHost();if(!host?.isConnected||maximum<2)return Promise.resolve(null);
    const doc=host.ownerDocument;dialog=doc.createElement('dialog');dialog.className='cv-reference-range-dialog';dialog.setAttribute('aria-labelledby','cv-reference-range-title');
    dialog.innerHTML=`<form><header><h2 id="cv-reference-range-title">${esc(tr('referenceChooseRange'))}</h2><p class="cv-muted cv-small">${esc(tr('referenceRangeHelp'))}</p></header><div data-cv-range-preview></div><div class="cv-two"><label class="field"><span>${esc(tr('trimStart'))}</span><input data-cv-range-start type="number" min="0" step="0.01" value="0" required></label><label class="field"><span>${esc(tr('trimEnd'))}</span><input data-cv-range-end type="number" min="2" step="0.01" value="${Math.min(15,maximum)}" required></label></div><p data-cv-range-info class="cv-muted cv-small" role="status"></p><p data-cv-range-error class="cv-error cv-small" role="alert" hidden></p><div class="cv-actions"><button type="button" data-cv-range-cancel class="button">${esc(tr('cancel'))}</button><button type="submit" class="button primary">${esc(tr('referenceUseRange'))}</button></div></form>`;
    const mine=dialog,media=doc.createElement(kind==='audio'?'audio':'video');media.controls=true;media.preload='metadata';if(kind==='video')media.playsInline=true;
    if(file){objectUrl=URL.createObjectURL(file);media.src=objectUrl;}
    else if(typeof asset?.id==='string'&&/^[A-Za-z0-9_-]+$/.test(asset.id))media.src='/api/gallery/images/'+encodeURIComponent(asset.id)+'/file';
    mine.querySelector('[data-cv-range-preview]').append(media);host.append(mine);
    let duration=Number(asset?.durationSeconds??asset?.duration??asset?.video?.duration??asset?.audio?.duration)||null;
    const start=mine.querySelector('[data-cv-range-start]'),end=mine.querySelector('[data-cv-range-end]'),info=mine.querySelector('[data-cv-range-info]'),error=mine.querySelector('[data-cv-range-error]');
    function update(){const a=Number(start.value),b=Number(end.value),limit=Math.min(15,maximum);info.textContent=tr('referenceRangeDuration',{seconds:Number.isFinite(b-a)?(b-a).toFixed(2):'0',max:limit.toFixed(2)});return Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&b-a>=2-1e-6&&b-a<=limit+1e-6&&(!duration||b<=duration+.01);}
    function metadata(){if(dialog!==mine)return;if(Number.isFinite(media.duration)&&media.duration>0)duration=media.duration;if(duration){start.max=String(Math.max(0,duration-2));end.max=String(duration);end.value=String(Math.floor(Math.min(duration,maximum,15)*100)/100);}update();}
    media.addEventListener('loadedmetadata',metadata);metadata();
    mine.addEventListener('input',()=>{error.hidden=true;update();});
    mine.addEventListener('cancel',event=>{event.preventDefault();close();});mine.querySelector('[data-cv-range-cancel]').addEventListener('click',()=>close());
    mine.querySelector('form').addEventListener('submit',event=>{event.preventDefault();if(!update()){error.textContent=tr('referenceRangeInvalid',{max:Math.min(15,maximum).toFixed(2)});error.hidden=false;return;}close({trimStart:Number(start.value),trimEnd:Number(end.value)});});
    const pending=new Promise(resolve=>{resolvePending=resolve;});try{mine.showModal();}catch{mine.setAttribute('open','');}return pending;
  }
  return {open,destroy:()=>close()};
}
