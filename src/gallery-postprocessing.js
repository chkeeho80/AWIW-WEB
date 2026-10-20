import { t } from './i18n.js';
import './locales/gallery-postprocessing.js';

const plain=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
const clean=value=>typeof value==='string'?value.slice(0,1024):'';
const asset=value=>typeof value==='string'&&/^image_[A-Za-z0-9_-]{1,128}$/.test(value)?value:'';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const positive=value=>typeof value==='number'&&Number.isFinite(value)&&value>0?value:null;

// Finishing is a separate provenance layer. It must never stand in for a
// diffusion prompt, model, seed or the original embedded generation record.
export function renderGalleryPostprocessing(detail,{escapeHtml=escape}={}){
  const record=detail?.postprocessing;
  if(!plain(record)||['video','audio'].includes(detail?.mediaType))return'';
  const esc=escapeHtml,tr=(key,values)=>t('galleryPostprocessing.'+key,values),rows=[];
  const add=(label,value)=>{if(value!==''&&value!==null&&value!==undefined)rows.push(`<div><dt>${esc(tr(label))}</dt><dd>${esc(value)}</dd></div>`);};
  const width=positive(detail.width)||positive(record.width),height=positive(detail.height)||positive(record.height);
  if(width&&height)add('dimensions',width+' × '+height);
  add('tools',clean(record.engine));
  const lut=plain(record.lut)?record.lut:null;
  if(lut){add('lut',clean(lut.title)||clean(lut.name));if(typeof lut.strength==='number'&&Number.isFinite(lut.strength)&&lut.strength>=0&&lut.strength<=1)add('strength',Math.round(lut.strength*100)+'%');}
  const hdr=record.type==='hdr'||record.operation==='sdr-to-hdr'||record.operation==='hdr-export';
  if(hdr){
    add('hdr',clean(record.colorSpace)||'HDR');
    if(Number.isInteger(record.bitDepth)&&record.bitDepth>=8&&record.bitDepth<=32)add('bitDepth',tr('bitDepthValue',{bits:record.bitDepth}));
    add('format',clean(record.format||detail.format).toUpperCase());
    const nits=positive(record.targetNits)||positive(record.targetLuminance);
    if(nits&&nits<=10000)add('targetNits',tr('targetNitsValue',{nits}));
  }
  const source=asset(record.sourceAssetId)||asset(record.originalAssetId),original=asset(record.originalAssetId);
  const link=(label,id,caption)=>`<div><dt>${esc(tr(label))}</dt><dd><a href="#assets/images?asset=${encodeURIComponent(id)}">${esc(tr(caption))}</a></dd></div>`;
  if(source&&source!==detail.id)rows.push(link('source',source,'openSource'));
  if(original&&original!==source&&original!==detail.id)rows.push(link('original',original,'openOriginal'));
  if(!rows.length)return'';
  return `<details class="gallery-disclosure gallery-postprocessing" data-g-expansion="postprocessing" open><summary>${esc(tr('title'))}</summary><p class="gallery-section-note">${esc(tr('preserved'))}</p><dl class="gallery-facts">${rows.join('')}</dl>${hdr?`<p class="gallery-section-note">${esc(tr('hdrPreview'))}</p>`:''}</details>`;
}
