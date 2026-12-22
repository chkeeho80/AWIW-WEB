import {html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import type {Model,Remote} from '../../data/library-models.ts';
import {isBase,precision,size,small,title,version,tone,type Family} from './catalog.ts';
import {picture} from './arc.ts';

export function options(groups:Family[],current:Family|undefined,aux:number){
  const line=(act:string,text:string,n?:number,f?:Family)=>html`<button type="button" class=${'ld-show-line'+(f&&current===f?' is-now':'')}
    data-ld-show-do=${act} data-f=${f?.key??nothing}><span>${text}</span>${n===undefined?nothing:html`<em>${n.toLocaleString()}</em>`}</button>`;
    return html`<div class="ld-show-in">
      <header>
      <small>${L('라이브러리 · 모델', 'Library · Models')}</small>
      <h2>${L('무엇을 볼까요', 'What to show')}</h2>
      </header>
      <div class="ld-show-cols">
      <section>
      <h4>${L('모델 계열', 'Model family')}</h4>
      <div class="ld-show-scroll">${groups.length?groups.map(f=>line('fam',f.name,f.loras.length+f.bases.length,f)) : html`<p>${L('아직 모델이 없어요', 'No models yet')}</p>`}</div>
      </section>
      <section>
      <h4>${L('다이얼 밖', 'Off the dial')}</h4>${line('aux', L('보조 모델', 'Auxiliary models'), aux)}${line('folders', L('폴더 관리', 'Folders'))}
        <h4 class="is-next">${L('한꺼번에', 'Several at once')}</h4>${line('pick', L('로라 여러 개 고르기', 'Pick several LoRAs'))}</section>
      </div>
      </div>
      <button type="button" class="ld-show-close" data-ld-show-do="close" aria-label="${L('닫기', 'Close')}">✕</button>`;
}
export function tray(n:number,here:Model[],picked:Set<string>){
  const all=here.length>0&&here.every(m=>picked.has(m.id));
    return html`<b>${n ? L(`${n}개 골랐어요`, `${n} picked`) : L('고를 로라를 누르세요', 'Click the LoRAs to pick')}</b>
      <button type="button" data-ld-act="pick-all">${all ? L('이 계열 풀기', 'Unpick this family') : L(`이 계열 ${here.length}개 전부`, `All ${here.length} of this family`)}</button>
      <i>
      </i>
      <button type="button" data-ld-act="pick-move" ?disabled=${!n}>${L('옮기기', 'Move')}</button>
      <button type="button" data-ld-act="pick-delete" class="is-risky" ?disabled=${!n}>${L('지우기', 'Delete')}</button>
      <i>
      </i>
      <button type="button" data-ld-act="pick-end">${L('그만두기', 'Done')}</button>`;
}
export type Outside={version?:Remote;error?:string};
export function vacant(query:string,r?:Outside){
  if(!r){
    return html`<div class="ld-vacant-slot">
      </div>
      <div>
      <h3>${L(`“${(query)}”은(는) 아직 없어요`, `“${(query)}” is not here yet`)}</h3>
      <p>${L('내 라이브러리에는 없는 모델이에요.','This model is not in your library.')}<br>${L('Civitai에서 같은 이름을 찾아 받을 수 있어요.','You can look for the same name on Civitai and get it.')}</p>
      <button type="button" data-ld-act="civitai">${L('Civitai에서 찾아보기', 'Look on Civitai')}</button>
      </div>`;
  }
  const v=r.version;
  if(!v)return html`<div class="ld-vacant-slot"></div><div>${r.error?html`<h3>${L('이 모델을 알아보지 못했어요','This model could not be looked up')}</h3><p>${r.error}</p><div class="ld-vacant-acts"><button type="button" class="is-quiet" data-ld-act="remote-close">${L('닫기','Close')}</button></div>`:html`<h3>${L('Civitai에서 알아보는 중…','Asking Civitai…')}</h3>`}</div>`;
  const cover = (v.images || []).find(image => image.posterUrl || image.previewUrl?.startsWith('/api/civitai/media/')), src = cover?.posterUrl || cover?.previewUrl || '';
      return html`<div class="ld-vacant-slot" style=${src?"background:url("+JSON.stringify(src.startsWith("/api/civitai/media/")?src+"/thumbnail?size=320":src)+") center/cover":nothing}>
      </div>
      <div>
      <small>${L('아직 내 라이브러리에 없는 모델', 'Not in your library yet')}</small>
      <h3>${(v.modelName || v.name || '')}</h3>
      <p>${[v.name, v.baseModel, v.type].filter(Boolean).join(' · ')}</p>
      <div class="ld-vacant-acts">
      <button type="button" data-ld-act="remote-get">${L('내려받기', 'Download')}</button>${v.modelId ? html`<a href="https://civitai.com/models/${encodeURIComponent(v.modelId)}?modelVersionId=${encodeURIComponent(v.id)}" target="_blank" rel="noreferrer">${L('Civitai에서 보기 ↗', 'View on Civitai ↗')}</a>` : ''}<button type="button" class="is-quiet" data-ld-act="remote-close">${L('닫기', 'Close')}</button>
      </div>
      </div>`;
}
export function words(f?:Family,b?:Model,m?:Model){
  if(!f)return html`<small>${L('모델','Models')}</small><h1>${L('아직 모델이 없어요','No models yet')}</h1><p>${L('오른쪽 위 폴더 관리에서 모델이 든 폴더를 추가하면 여기에 놓여요','Add a folder of models in Folders, top right, and they will stand here')}</p>`;
  const item=m||b;
  return html`<small>${f.name} · ${m&&!isBase(m)?L('로라','LoRA'):L('베이스 모델','Base model')}</small>
    <h1>${item?title(item):L('이 계열의 베이스 모델은 없어요','No base model of this family')}</h1>
    <p>${m?version(m)||m.file:b?html`${[version(b),precision(b),size(b.sizeBytes)].filter(Boolean).join(' · ')} · <em>${L('눌러서 자세히','Click for details')}</em>`:L('로라만 있어요','LoRAs only')}</p>`;
}
export function back(f:Family,b:Model|undefined,m:Model){
  const base=isBase(m),home=base?undefined:b,src=home&&small(home);
  return html`${home?html`<span style=${'background-image:'+(src?'url('+JSON.stringify(src)+'),':'')+'url("/public/models/model-no-preview.svg")'}></span>`:nothing}
    <div><small>${base?L('이 계열','This family'):L('베이스','Base')}</small><b>${home?title(home):f.name}</b><em>${L(`← 로라 ${f.loras.length}개로 돌아가기`,`← Back to ${f.loras.length} LoRAs`)}</em></div>`;
}
export function strip(groups:Family[],current?:Family,base?:Model){
  return groups.map(f=>html`<div class=${'ld-sg'+(f===current?' is-on':'')} data-f=${f.key}><small>${f.name} · ${f.loras.length}</small>
    <div>${(f.bases.length?f.bases:[undefined]).map(b=>html`<button type="button" class=${'ld-sb'+(b?' is-model':'')+(current===f&&b===base?' is-on':'')}
      data-f=${f.key} data-id=${b?.id||''} style=${'--c:'+(b?tone(b):'var(--color-library-empty-strip)')} title=${b?title(b):f.name}>${b?picture(small(b),true):html`<i>${L('베이스 없음','No base')}</i>`}</button>`)}</div></div>`);
}
