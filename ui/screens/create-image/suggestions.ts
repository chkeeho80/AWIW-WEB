import {css,html,nothing} from 'lit';
import {koEn} from '../../../shared/i18n.js';
import {modelStem,normalizeName} from '../../../shared/composer-lora-assets.js';
import type {Suggestion} from '../../data/image-assistance.ts';
import {stageIcon} from '../../parts/create/stage.ts';

const label=(path:string)=>modelStem(path).replace(/_+/g,' ').trim()||path;

// Restore version details only where shortening would hide a difference between two files.
function names(paths:string[],format:(path:string)=>string){
  const compact=paths.map(format),stems=paths.map(label);
  return paths.map((path,i)=>{
    const distinct=(list:string[])=>!paths.some((other,j)=>other!==path&&list[j]===list[i]);
    const title=distinct(compact)?compact[i]:distinct(stems)?stems[i]:path;
    return html`<span class="pair-short" title=${path}>${title}</span><span class="pair-full">${path}</span>`;
  });
}

// In the composer's shadow root Chrome otherwise drops focus on the document after using the switch.
function closeOnEscape(event:KeyboardEvent){
  if(event.key!=='Escape'||event.isComposing)return;
  event.preventDefault();event.stopPropagation();
  const menu=event.currentTarget as HTMLElement;
  menu.hidePopover();
  menu.parentElement?.querySelector<HTMLButtonElement>('.pair-toggle')?.focus();
}

function evidence(item:Suggestion){
  const used=item.count?koEn(`함께 사용 ${item.count}회`,`Used together ${item.count}×`):koEn('함께 쓴 기록 없음','No shared history');
  const signals=[...(item.terms?.slice(0,2)??[]),item.examples?.length&&koEn('비슷한 이미지','Visual match'),
    item.byPictureChoice&&koEn('이전 선택 참고','Past picks'),used];
  const c=item.creator;
  const confirmed:string[]=[],mentioned:string[]=[];
  if(c?.trigger)confirmed.push(koEn('트리거 일치','Trigger matched'));
  if(c?.weight)(typeof c.weight==='number'?confirmed:mentioned).push(`LoRA ${c.weight}`);
  if(c?.steps)(typeof c.steps==='number'?confirmed:mentioned).push(koEn(`${c.steps}스텝`,`${c.steps} steps`));
  if(c?.cfg)(typeof c.cfg==='number'?confirmed:mentioned).push(`CFG ${c.cfg}`);
  if(c?.caution)mentioned.push(koEn('주의사항 있음','Usage notes'));
  return html`<span>${signals.filter(Boolean).join(' · ')}</span>
    ${confirmed.length?html`<span>${koEn('제작자 안내','Creator guidance')} · ${confirmed.join(' · ')}</span>`:nothing}
    ${mentioned.length?html`<span>${koEn('설명에 표기(참고용)','Description only')} · ${mentioned.join(' · ')}</span>`:nothing}`;
}

export function suggestionView(items:Suggestion[],currentModel:string,modelLabel:string,checking:boolean,
    choose:(item:Suggestion)=>void,approve:(()=>void)|undefined,dismiss:()=>void){
  const n=items.length,first=items[0];
  const common=items.every(item=>item.base===first.base);
  const current=normalizeName(currentModel);
  const bases=names(items.map(item=>item.base),path=>{
    const file=normalizeName(path);
    return current===file||current.endsWith('/'+file)?modelLabel:label(path);
  });
  const loras=names(items.map(item=>item.file),path=>label(path).replace(/ epoch \d+$/i,''));
  return html`<aside class="pair-picker" aria-label=${koEn('레미니크 추천','Reminique suggestions')}>
    <button class="pair-toggle" popovertarget="pair-options">
      <span class="ci-rm-head"><i class="rm-pair-star" aria-hidden="true"></i>${koEn('레미니크','Reminique')}</span>
      <span role="status">${koEn(`추천 조합 ${n}개`,`${n} suggested pair${n===1?'':'s'}`)}</span>
      ${stageIcon('chevron-up')}
    </button>
    <div class="pair-menu" id="pair-options" popover="auto" @keydown=${closeOnEscape}
      aria-busy=${checking} role="group" aria-label=${koEn('모델과 LoRA 조합','Model and LoRA pairs')}>
      <div class="pair-caption">
        <strong>${common?html`${bases[0]} <span>+&nbsp;LoRA</span>`:koEn('모델 + LoRA','Model + LoRA')}</strong>
        <label class="switch">${koEn('파일명','File names')}<input type="checkbox" role="switch"></label>
      </div>
      ${items.map((item,i)=>{
        return html`<button class="pair-row" ?disabled=${checking} @click=${()=>choose(item)}>
          <span class="pair-copy">
            <strong>${loras[i]}</strong>
            ${common?nothing:html`<span>${bases[i]}</span>`}
            ${evidence(item)}
          </span>
          <span class="pair-action">${koEn('새 작업','New draft')}${stageIcon('arrow-up-right')}</span>
        </button>`;
      })}
      ${approve?html`<button class="pair-delegate" ?disabled=${checking} @click=${approve}>
        ${stageIcon('sparkles')}${koEn('레미에게 한 장 맡기기','Let Reminique create one')}
        <span>${koEn('생성 전 확인','Review first')}</span>${stageIcon('chevron-right')}
      </button>`:nothing}
    </div>
    <button class="pair-dismiss" aria-label=${koEn('이번 추천 닫기','Dismiss these suggestions')} @click=${dismiss}>${stageIcon('x')}</button>
  </aside>`;
}

export const suggestionStyles=css`
  .pair-picker {
    position:absolute;bottom:calc(100% + 10px);left:0;max-width:100%;display:flex;align-items:center;
    color:var(--syn-color-e1ebfc);font-size:var(--font-size-13);line-height:1.45;
    background:linear-gradient(110deg,var(--syn-color-183b46),var(--syn-color-131828f7) 76%);
    border:1px solid var(--syn-color-91e3ed40);border-radius:var(--radius-pill);box-shadow:var(--syn-shadow-depth-11);
  }
  .pair-toggle,.ci-rm-head,.pair-action,.pair-delegate {display:flex;align-items:center;gap:9px}
  .pair-toggle {min-height:40px;padding-left:14px;anchor-name:--pair-trigger;border-radius:var(--radius-pill)}
  .ci-rm-head {font-weight:var(--weight-bold);color:var(--syn-color-9df5e4)}
  .pair-toggle .stage-icon {transition:rotate var(--duration-base) var(--ease-motion)}
  .pair-picker:has(:popover-open) .pair-toggle .stage-icon {rotate:180deg}
  .pair-dismiss {display:grid;place-items:center;min-width:36px;height:36px;margin-right:2px;color:var(--syn-color-9cacc2);border-radius:var(--radius-pill)}
  .pair-toggle::after {content:"";height:14px;width:1px;background:var(--create-line);margin-left:3px}
  .pair-menu {
    position:fixed;position-anchor:--pair-trigger;inset:auto auto calc(anchor(top) + 9px) anchor(left);margin:0;
    width:min(432px,calc(100cqw - 2px));max-height:max(100px,calc(var(--stage-height) - 130px));color:inherit;
    padding:6px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;border-radius:var(--radius-18);
    background:radial-gradient(ellipse at top left,var(--syn-color-183b46),transparent 68%),var(--syn-color-131828f7);
    border:1px solid var(--syn-color-91e3ed40);box-shadow:var(--shadow-create-dock);
  }
  .pair-caption,.pair-row {display:flex;align-items:center;justify-content:space-between;gap:12px;text-align:left;padding:10px 12px;overflow-wrap:anywhere}
  .pair-caption strong {display:flex;align-items:center;gap:5px;font-size:var(--font-size-13);font-weight:var(--weight-medium);color:var(--syn-color-9df5e4)}
  .pair-caption label {white-space:nowrap}
  .pair-full {font-size:var(--font-size-12);font-weight:var(--weight-regular)}
  .pair-caption,.pair-copy,.pair-delegate span {font-size:var(--font-size-12);color:var(--syn-color-9cacc2)}
  .pair-menu:has(input:checked) .pair-short,.pair-menu:not(:has(input:checked)) .pair-full {display:none}
  .pair-row {position:relative;width:100%;border-radius:var(--radius-12);transition:background var(--duration-fast)}
  .pair-row::before {content:"";flex:none;align-self:flex-start;margin-top:7px;width:6px;height:6px;border-radius:var(--radius-pill);background:var(--syn-color-9deaff);box-shadow:var(--syn-shadow-depth-12);transition:scale var(--duration-fast)}
  .pair-row:has(+ .pair-row)::after {content:"";position:absolute;top:28px;left:15px;height:calc(100% - 16px);width:1px;background:linear-gradient(transparent,var(--syn-color-91e3ed40),transparent)}
  .pair-row:is(:hover,:focus-visible):enabled::before {scale:1.5}
  .pair-copy {flex:1;display:grid;gap:3px;min-width:0;text-wrap:pretty}
  .pair-short {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .pair-copy strong {color:var(--syn-color-e8f3ff);font-size:var(--font-size-14);font-weight:var(--weight-medium)}
  .pair-action {gap:4px;font-size:var(--font-size-12);color:var(--syn-color-9df5e4);white-space:nowrap}
  .pair-delegate {width:100%;margin-top:6px;padding:12px;border-radius:var(--radius-12);background:linear-gradient(110deg,color-mix(in srgb,var(--create-iris) 30%,transparent),var(--create-line));font-weight:var(--weight-medium)}
  .pair-delegate span {margin-left:auto;font-weight:var(--weight-regular);color:var(--syn-color-e1ebfc)}
  .pair-toggle:hover,.pair-dismiss:hover,.pair-row:hover:enabled {background:var(--create-line)}
  .pair-delegate:hover:enabled {color:var(--syn-color-9df5e4)}
  @container style(--motion:full) {
    .pair-picker {animation:pair-arrive var(--duration-slow) var(--ease-motion)}
    .pair-menu:popover-open {animation:pair-arrive var(--duration-base) var(--ease-motion)}
  }
  @keyframes pair-arrive {from {opacity:0;translate:0 6px}}
  @container (max-width:350px) {
    .pair-toggle {gap:5px;padding-left:10px;font-size:var(--font-size-12)}
    .pair-row {gap:9px;padding-right:8px}
    .pair-action {gap:1px}
    .pair-delegate {display:grid;grid-template-columns:auto 1fr auto;text-align:left;gap:3px 8px}
    .pair-delegate span {grid-row:2;grid-column:2;margin-left:0}
  }
`;
