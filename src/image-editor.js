import { t } from './i18n.js';
import './locales/image-editor.js';

const tr = (key, values) => t('imageEditor.' + key, values);
const running = job => ['queued', 'running'].includes(job?.status);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = value => typeof value === 'string' && value.startsWith('/api/comfy/') && !/[\x00-\x20\\]/.test(value) ? value : '';

/** Convert coordinates on the displayed image, not on its outer letterbox. */
export function imageEditorPoint(event, rect, source) {
  if (!rect || ![event?.clientX,event?.clientY,rect.left,rect.top,rect.width,rect.height,source?.width,source?.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0 || source.width <= 0 || source.height <= 0) return null;
  const x = event.clientX - rect.left, y = event.clientY - rect.top;
  if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
  return { x: Math.min(source.width - 1, Math.floor(x * source.width / rect.width)), y: Math.min(source.height - 1, Math.floor(y * source.height / rect.height)) };
}

function bitmap(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(tr('imageError')));
    image.src = url;
  });
}

// The editor owns a stable canvas, independent of generation-result rerenders.
// All requests and decoded masks belong to one source/environment revision.
export function createImageEditor({ fetcher = (...args) => fetch(...args), escapeHtml = escape, onBack = () => {}, navigate = () => {}, pollMs = 1200, loadBitmap = bitmap } = {}) {
  const esc = escapeHtml;
  let host, controller, epoch = 0, timer, maskRevision = 0, drawing = null, maskCanvas;
  let environmentId = '', source = null, catalog = null, candidate = null, accepted = [], points = [], history = [], maskId = '', hasMask = false;
  let operation = 'remove', replacementPrompt = '', tool = 'include', brushSize = 32, compare = false, busy = '', error = '', job = null, jobKind = '', uncertain = false, checking = false;
  let selectionBefore = null, jobPoints = [];
  const base = () => `/api/comfy/environments/${encodeURIComponent(environmentId)}`;
  const isCurrent = own => Boolean(host && own === epoch && !controller?.signal.aborted);
  async function request(suffix, body, global = false) {
    const own = epoch;
    const response = await fetcher(base() + (global ? suffix : '/image/edit' + suffix), { signal: controller?.signal, method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    if (!isCurrent(own)) throw new DOMException('Image editor changed.', 'AbortError');
    if (!response.ok) throw Object.assign(new Error(data.error?.message || tr('requestError')), { statusCode: response.status });
    return data;
  }
  const button = (action, label, disabled = false, extra = '') => `<button type="button" class="button${action==='apply'?' primary':''}" data-ie-action="${action}" ${disabled ? 'disabled' : ''} ${extra}>${esc(tr(label))}</button>`;
  const disabled = () => Boolean(busy || uncertain || candidate || job);
  const canGenerate = () => source && hasMask && catalog?.editing?.available && !disabled() && (operation !== 'replace' || replacementPrompt.trim());
  function controls() {
    const block = disabled(), selection = catalog?.selection;
    return `<section class="ie-control-section"><h3>${tr('selection')}</h3><p class="muted small">${tr('selectionHelp')}</p>
      <div class="ie-tools" role="group" aria-label="${tr('selection')}">${['include','exclude','paint','erase'].map(name => button('tool', name, block || !source || (['include','exclude'].includes(name) && !selection?.available), `data-value="${name}" aria-pressed="${tool === name}"`)).join('')}</div>
      ${selection && !selection.available ? `<p class="ie-help">${esc(selection.reason || tr('selectionMissing'))} ${source?tr('brushAvailable'):''}</p><div class="ie-control-actions">${button(catalog?.action==='openLauncher'?'launcher':'hub',catalog?.action==='openLauncher'?'launcher':'setup')}${button('refresh','refresh',Boolean(busy||job||!environmentId))}</div>` : ''}
      <label class="field ie-brush"><span>${tr('brushSize')} <output data-ie-brush-value>${brushSize}</output></span><input type="range" data-ie-field="brushSize" min="4" max="240" step="2" value="${brushSize}" ${block?'disabled':''}></label>
      <div class="ie-control-actions">${button('undo-selection','undoSelection', block || !history.length)}${button('clear','clear', block || !hasMask && !points.length)}</div>
      <p class="ie-mask-summary" role="status">${tr(hasMask ? 'selectionReady' : 'selectionEmpty')}</p></section>
      <section class="ie-control-section"><h3>${tr('change')}</h3><div class="ie-operation" role="group" aria-label="${tr('change')}">${['remove','replace'].map(name => button('operation',name,block,`data-value="${name}" aria-pressed="${operation === name}"`)).join('')}</div>
      ${operation === 'replace' ? `<label class="field"><span>${tr('replacement')}</span><textarea data-ie-field="replacementPrompt" maxlength="4000" placeholder="${tr('replacementPlaceholder')}" ${block?'disabled':''}>${esc(replacementPrompt)}</textarea></label>` : `<p class="muted small">${tr('removeHelp')}</p>`}
      ${catalog?.editing && !catalog.editing.available ? `<p class="ie-help">${esc(catalog.editing.reason || tr('editingMissing'))}</p>${button(catalog?.action==='openLauncher'?'launcher':'hub',catalog?.action==='openLauncher'?'launcher':'setup')}${selection?.available?button('refresh','refresh',Boolean(busy||job)):''}` : ''}
      <button type="button" class="button primary ie-generate" data-ie-action="generate" ${canGenerate()?'':'disabled'}>${tr('generate')}</button><p class="muted small">${tr('saveHelp')}</p></section>
      ${candidate ? `<section class="ie-control-section ie-review"><h3>${tr('review')}</h3><div class="ie-control-actions">${button('compare',compare?'showResult':'showOriginal',false,`aria-pressed="${compare}"`)}${button('apply','apply')}</div><div class="ie-control-actions">${button('retry','retry')}${button('discard','discard')}<a class="button" href="${esc(safeUrl(candidate.downloadUrl)||safeUrl(candidate.url))}" download="${esc(candidate.name || 'Edited.png')}">${tr('download')}</a></div></section>` : ''}
      ${accepted.length ? `<section class="ie-control-section">${button('undo-accepted','undoAccepted',Boolean(busy || uncertain || job))}<p class="muted small">${tr('undoAcceptedHelp')}</p></section>` : ''}`;
  }
  function paintControls() { const slot = host?.querySelector('[data-ie-controls]'); if (slot) slot.innerHTML = controls(); paintStatus(); }
  function paintStatus() {
    if (!host) return;
    const slot = host.querySelector('[data-ie-status]'), progress = job?.progress?.node, percent = Number.isFinite(job?.progress?.percent) ? Math.min(100, Math.max(0, job.progress.percent)) : null;
    slot.innerHTML = `${busy ? `<span role="status">${esc(tr(busy === 'loading' ? 'loading' : busy === 'segmenting' ? 'selecting' : 'generating'))}${progress?.max > 0 ? ` · ${progress.value} / ${progress.max}` : ''}</span><progress ${percent === null ? '' : `value="${percent}" max="100"`} aria-label="${tr('progress')}"></progress>` : ''}${job?.promptId ? button('cancel','cancel',checking) : ''}${error ? `<p class="ie-error" role="alert">${esc(error)}</p>${job?.promptId && !busy ? button('check-job','checkJob') : ''}` : ''}${uncertain ? `<p class="ie-error">${tr('uncertain')}</p>${button('workspace','checkComfy')}${button('resume','resume')}` : ''}`;
    const badge = host.querySelector('[data-ie-view-label]'); if (badge) badge.textContent = candidate && !compare ? tr('result') : tr('original');
    const title = host.querySelector('[data-ie-source-name]'); if (title) title.textContent = source ? `${source.name || tr('image')} · ${source.width} × ${source.height}` : tr('loading');
  }
  function shell() {
    return `<section class="ie-workspace"><header class="ie-header"><div><h2>${tr('title')}</h2><p data-ie-source-name class="muted small"></p></div>${button('back','back')}</header><div class="ie-layout"><section class="ie-canvas-panel"><div class="ie-canvas-heading"><span data-ie-view-label>${tr('original')}</span><small>${tr('canvasHelp')}</small></div><div class="ie-viewport"><div class="ie-stage" data-ie-stage hidden><img data-ie-image alt="${tr('image')}"><canvas data-ie-canvas aria-label="${tr('canvasLabel')}" tabindex="0"></canvas><div class="ie-points" data-ie-points></div></div><p data-ie-empty class="muted">${tr('loading')}</p></div><div class="ie-status" data-ie-status></div></section><aside class="ie-controls" data-ie-controls></aside></div></section>`;
  }
  function ensureCanvas() {
    if (!host || !source) return;
    const canvas = host.querySelector('[data-ie-canvas]');
    if (!maskCanvas) maskCanvas = document.createElement('canvas');
    const resized = canvas.width !== source.width || canvas.height !== source.height;
    if (resized) { canvas.width = source.width; canvas.height = source.height; }
    if (maskCanvas.width !== source.width || maskCanvas.height !== source.height) { maskCanvas.width = source.width; maskCanvas.height = source.height; clearMask(); }
    else if (resized && hasMask) drawOverlay();
  }
  function drawOverlay() {
    const pixels=maskCanvas.getContext('2d').getImageData(0,0,source.width,source.height),overlay=host.querySelector('[data-ie-canvas]').getContext('2d');
    let selected=false;
    for(let i=0;i<pixels.data.length;i+=4){const alpha=pixels.data[i];if(alpha>0)selected=true;pixels.data[i]=63;pixels.data[i+1]=214;pixels.data[i+2]=188;pixels.data[i+3]=Math.round(alpha*.46);}
    overlay.putImageData(pixels,0,0);return selected;
  }
  function clearMask() {
    const ctx = maskCanvas?.getContext('2d');
    if (ctx) { ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, maskCanvas.width, maskCanvas.height); }
    const canvas = host?.querySelector('[data-ie-canvas]'); canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    maskRevision++; hasMask = false; maskId = ''; points = [];
  }
  function paintPoints() {
    const slot = host?.querySelector('[data-ie-points]');
    if (slot) slot.innerHTML = source && !candidate ? points.map(point => `<span class="ie-point ${point.label ? 'include' : 'exclude'}" style="left:${point.x / source.width * 100}%;top:${point.y / source.height * 100}%" aria-hidden="true">${point.label ? '+' : '−'}</span>`).join('') : '';
  }
  function paintSource() {
    if (!host) return;
    const stage = host.querySelector('[data-ie-stage]'), empty = host.querySelector('[data-ie-empty]');
    stage.hidden = !source; empty.hidden = Boolean(source);
    if (source) {
      stage.style.setProperty('--ie-ratio', source.width / source.height);
      const image = host.querySelector('[data-ie-image]'), url = candidate && !compare ? candidate.url : source.url;
      if (image.getAttribute('src') !== url) image.src = url;
      ensureCanvas(); host.querySelector('[data-ie-canvas]').hidden = Boolean(candidate);
    }
    paintPoints(); paintStatus();
  }
  function rememberMask() {
    history.push({ data: maskCanvas?.toDataURL('image/png'), points: points.map(p => ({...p})), maskId, hasMask });
    if (history.length > 12) history.shift();
  }
  async function setMask(url, nextId = '', restore = null) {
    const own = epoch, revision = ++maskRevision, sourceId = source?.id;
    const image = await loadBitmap(url);
    if (!isCurrent(own) || revision !== maskRevision || source?.id !== sourceId) return false;
    ensureCanvas();
    const ctx = maskCanvas.getContext('2d'); ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000'; ctx.fillRect(0,0,source.width,source.height); ctx.drawImage(image,0,0,source.width,source.height);
    const selected=drawOverlay();hasMask = restore ? restore.hasMask : selected; maskId = nextId;
    if (restore) points = restore.points;
    paintPoints(); paintControls(); return true;
  }
  function changeSource(next) {
    if (!next?.id || !safeUrl(next.url) || !Number.isInteger(next.width) || !Number.isInteger(next.height) || next.width <= 0 || next.height <= 0) throw new Error(tr('sourceError'));
    source = { ...next, url: safeUrl(next.url) }; candidate = null; compare = false; history = []; points = []; maskId = ''; maskRevision++; hasMask = false;
    selectionBefore=null;jobPoints=[];
    maskCanvas = null; paintSource(); clearMask(); paintControls();
  }
  async function pollJob() {
    if (checking || !host || !job?.promptId) return;
    const own = epoch, id = job.promptId; checking = true;
    try {
      const response = await request('/jobs/' + encodeURIComponent(id));
      if (!isCurrent(own) || job?.promptId !== id) return;
      job = response.job || response;
      if (!job.promptId) job.promptId = id;
      if (running(job) || job.status === 'complete' && job.outputsFinalized === false) { paintStatus(); timer = setTimeout(() => { void pollJob(); }, pollMs); timer.unref?.(); }
      else if (job.status === 'complete' || job.status === 'completed') {
        if (jobKind === 'segment') {
          if (!job.mask?.id || !safeUrl(job.mask.url) || job.mask.width !== source.width || job.mask.height !== source.height) throw new Error(tr('maskError'));
          if(!await setMask(job.mask.url, job.mask.id) || !isCurrent(own) || job?.promptId !== id)return;
          points=jobPoints;selectionBefore=null;paintPoints();
        } else {
          if (!job.result?.id || !safeUrl(job.result.url) || job.result.width !== source.width || job.result.height !== source.height) throw new Error(tr('sourceError'));
          candidate = job.result; compare = false;
        }
        if (!isCurrent(own) || job?.promptId !== id) return;
        busy = ''; error = ''; job = null; paintSource(); paintControls();
      } else { busy = ''; error = job.error || tr(job.status === 'canceled' ? 'canceled' : 'failed'); if(selectionBefore&&history.at(-1)===selectionBefore)history.pop();selectionBefore=null;job = null; paintControls(); }
    } catch (issue) { if (isCurrent(own) && issue.name !== 'AbortError') { busy = ''; error = issue.message; paintControls(); } }
    finally { if (isCurrent(own)) {checking = false;paintStatus();} }
  }
  async function submitJob(kind, body) {
    if (busy || uncertain) return;
    const own = epoch; busy = kind === 'segment' ? 'segmenting' : 'generating'; error = ''; candidate = null; compare = false; jobKind = kind;if(kind==='segment')jobPoints=body.points;paintSource(); paintControls();
    try {
      const data = await request(kind === 'segment' ? '/segment' : '/generate', body);
      const id = data.promptId || data.prompt_id || data.job?.promptId;
      if (!id) throw new Error(tr('requestError'));
      job = { ...(data.job || {}), promptId: id, status: 'queued' }; await pollJob();
    } catch (issue) { if (isCurrent(own) && issue.name !== 'AbortError') { busy = ''; error = issue.message; uncertain = !issue.statusCode || issue.statusCode >= 500;if(selectionBefore&&history.at(-1)===selectionBefore)history.pop();selectionBefore=null;paintControls(); } }
  }
  async function generate() {
    if (!canGenerate()) return;
    const body = { sourceId: source.id, operation, replacementPrompt: operation === 'replace' ? replacementPrompt.trim() : '' };
    if (maskId) body.maskId = maskId; else body.maskDataUrl = maskCanvas.toDataURL('image/png');
    await submitJob('edit', body);
  }
  function brush(point, from = point) {
    const raw = maskCanvas.getContext('2d'), canvas = host.querySelector('[data-ie-canvas]'), overlay = canvas.getContext('2d');
    for (const [ctx, rawMask] of [[raw,true],[overlay,false]]) {
      ctx.globalCompositeOperation = !rawMask && tool === 'erase' ? 'destination-out' : 'source-over';
      ctx.strokeStyle = rawMask ? tool === 'erase' ? '#000' : '#fff' : 'rgba(63,214,188,.46)'; ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = brushSize; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(from.x,from.y);ctx.lineTo(point.x,point.y);ctx.stroke();
      ctx.beginPath();ctx.arc(point.x,point.y,brushSize/2,0,Math.PI*2);ctx.fill();
    }
    maskRevision++; maskId=''; points=[]; if (tool === 'paint') hasMask=true; paintPoints();
  }
  function pointerDown(event) {
    if (event.button !== undefined && event.button !== 0 || disabled() || !source) return;
    const canvas=host.querySelector('[data-ie-canvas]'), point=imageEditorPoint(event,canvas.getBoundingClientRect(),source); if(!point)return;
    event.preventDefault();
    if (tool === 'include' || tool === 'exclude') {
      if(!catalog?.selection?.available)return;
      if(tool==='exclude'&&!points.some(p=>p.label===1)){error=tr('includeFirst');paintStatus();return;}
      if(points.length>=64){error=tr('pointLimit');paintStatus();return;}
      rememberMask();selectionBefore=history.at(-1);
      void submitJob('segment',{sourceId:source.id,points:[...points.map(p=>({...p})),{...point,label:tool==='include'?1:0}]});
    } else {
      rememberMask(); drawing={id:event.pointerId,point};canvas.setPointerCapture?.(event.pointerId);brush(point);
    }
  }
  function pointerMove(event) {
    if(!drawing||drawing.id!==event.pointerId||disabled())return;
    const canvas=host.querySelector('[data-ie-canvas]'),point=imageEditorPoint(event,canvas.getBoundingClientRect(),source);if(!point)return;
    brush(point,drawing.point);drawing.point=point;
  }
  function pointerUp(event) {
    if(!drawing||drawing.id!==event.pointerId)return;
    host.querySelector('[data-ie-canvas]').releasePointerCapture?.(event.pointerId);drawing=null;
    // Brush strokes can overlap while drawing. Rebuild the display from the
    // opaque selection once per stroke so its tint never obscures the image.
    hasMask=drawOverlay();
    paintControls();
  }
  async function refreshCatalog() {
    const own=epoch;
    try { catalog=await request('/catalog');if(!isCurrent(own))return;if(!catalog.selection?.available&&['include','exclude'].includes(tool))tool='paint';error='';paintControls(); }
    catch(issue){if(isCurrent(own)&&issue.name!=='AbortError'){error=issue.message;paintControls();}}
  }
  async function action(name,value) {
    if(name==='back'){onBack();return;}
    if(name==='hub'){navigate('comfy','model-hub');return;}
    if(name==='launcher'){navigate('comfy','launcher');return;}
    if(name==='workspace'){navigate('comfy','workspace');return;}
    if(name==='resume'&&uncertain){uncertain=false;busy='';error='';paintControls();return;}
    if(name==='refresh'){await refreshCatalog();return;}
    if(name==='check-job'){error='';busy=jobKind==='segment'?'segmenting':'generating';await pollJob();return;}
    if(name==='cancel'&&job?.promptId){await request('/cancel',{promptId:job.promptId},true);clearTimeout(timer);await pollJob();return;}
    if(busy||uncertain||job)return;
    if(name==='compare'){compare=!compare;paintSource();paintControls();return;}
    if(name==='apply'&&candidate){accepted.push(source);if(accepted.length>20)accepted.shift();changeSource(candidate);return;}
    if(name==='discard'){candidate=null;compare=false;paintSource();paintControls();return;}
    if(name==='retry'){candidate=null;compare=false;paintSource();await generate();return;}
    if(name==='undo-accepted'&&accepted.length){changeSource(accepted.pop());return;}
    if(candidate)return;
    if(name==='tool'&&['include','exclude','paint','erase'].includes(value)){tool=value;paintControls();return;}
    if(name==='operation'&&['remove','replace'].includes(value)){operation=value;paintControls();return;}
    if(name==='clear'){rememberMask();clearMask();paintPoints();paintControls();return;}
    if(name==='undo-selection'&&history.length){const previous=history.pop();if(previous.data)await setMask(previous.data,previous.maskId,previous);return;}
    if(name==='generate')await generate();
  }
  function unmount() { if(['generating','segmenting'].includes(busy)&&!job){uncertain=true;busy='';}epoch++;controller?.abort();clearTimeout(timer);drawing=null;checking=false;host=null; }
  function mount(element) {
    unmount();host=element;controller=new AbortController();host.innerHTML=shell();const signal=controller.signal;
    host.addEventListener('click',event=>{const control=event.target.closest('[data-ie-action]');if(!control||control.disabled)return;const own=epoch;void action(control.dataset.ieAction,control.dataset.value).catch(issue=>{if(issue.name!=='AbortError'&&isCurrent(own)){error=issue.message;paintControls();}});},{signal});
    host.addEventListener('input',event=>{if(event.target.dataset.ieField==='replacementPrompt'){replacementPrompt=event.target.value;host.querySelector('[data-ie-action=generate]').disabled=!canGenerate();}if(event.target.dataset.ieField==='brushSize'){brushSize=Number(event.target.value);host.querySelector('[data-ie-brush-value]').textContent=brushSize;}},{signal});
    const image=host.querySelector('[data-ie-image]');
    image.addEventListener('error',()=>{error=tr('sourceLoadError');paintStatus();},{signal});
    image.addEventListener('load',()=>{if(error===tr('sourceLoadError')){error='';paintStatus();}},{signal});
    const canvas=host.querySelector('[data-ie-canvas]');canvas.addEventListener('pointerdown',pointerDown,{signal});canvas.addEventListener('pointermove',pointerMove,{signal});canvas.addEventListener('pointerup',pointerUp,{signal});canvas.addEventListener('pointercancel',pointerUp,{signal});
    paintSource();paintControls();
    if(job?.promptId){busy=jobKind==='segment'?'segmenting':'generating';void pollJob();}
  }
  async function open({environmentId: nextEnvironment, request: selection}={}) {
    if(!host)return false;
    epoch++;controller?.abort();clearTimeout(timer);controller=new AbortController();
    // Rebind listeners to the new source revision as well as aborting I/O.
    const element=host;environmentId=nextEnvironment||'';source=null;catalog=null;candidate=null;accepted=[];history=[];points=[];maskCanvas=null;maskId='';hasMask=false;job=null;busy='loading';error='';uncertain=false;checking=false;compare=false;
    mount(element);const own=epoch;
    if(!environmentId){busy='';error=tr('environmentMissing');catalog={selection:{available:false,reason:error},editing:{available:false,reason:error},action:'openLauncher'};paintControls();return false;}
    try {
      const [capabilities,image]=await Promise.all([request('/catalog'),request('/sources',selection)]);
      if(!isCurrent(own))return false;catalog=capabilities;tool=catalog.selection?.available?'include':'paint';busy='';changeSource(image.source||image);return true;
    } catch(issue){if(isCurrent(own)&&issue.name!=='AbortError'){busy='';error=issue.message;paintControls();}return false;}
  }
  return {mount,unmount,open};
}
