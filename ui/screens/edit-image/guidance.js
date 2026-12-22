import {html,nothing} from 'lit';
import {t} from '../../../shared/i18n.js';

const label=key=>t('imageEditGuidance.'+key);

export function guidancePanel(w){
  const session=w.guidance,g=session.presentation();
  const choose=method=>{
    if(!session.chooseMethod(method))return;
    if(['add','remove','modify'].includes(method)){
      w.modify({operation:method,generationMode:'masked',...(method==='remove'?{guideEnabled:false,guide:null,reference:null}:{})});
    }else{
      const guided=w.catalog?.editing?.nativeGuidedGeneration?.available;
      w.modify({operation:'modify',engine:'native-inpaint',generationMode:guided?'guided':'masked',
        guideEnabled:!guided,guideMode:method,guide:null,steps:null,reference:null});
    }
  };
  return html`<details class="guidance"><summary>${label('title')}</summary>
    <p>${g.error||g.notice||label(g.busy?g.state:g.model?'intro':'noModel')}</p>
    <label>${label('model')}<select ?disabled=${g.busy} @change=${e=>session.chooseModel(e.target.value)}>
      ${(g.status?.models||[]).map(m=>html`<option value=${m.id} ?selected=${m.id===g.modelId} ?disabled=${!m.canAnalyze||!m.available}>${m.name||m.id}</option>`)}
    </select></label>
    <div class="line">
      <button ?disabled=${g.disabled} data-analysis @click=${()=>g.state==='analyzing'?session.cancel():session.analyze()}>${label(g.state==='analyzing'?'cancel':g.analysis?'reanalyze':'analyze')}</button>
      <button ?disabled=${g.refreshDisabled} @click=${()=>session.refresh()}>${label('refresh')}</button>
    </div>
    ${g.analysis?html`<p>${g.analysis.summary}</p>${g.analysis.recommendations.map(({method,reason})=>{
      const availability=g.methodReadiness(method);
      return html`<h4>${label(method+'Title')}</h4><p>${reason}</p>
        <button data-method=${method} ?disabled=${!g.available(method)} @click=${()=>choose(method)}>
        ${label(g.selected===method?'selected':'use')}</button>
        ${availability?html`<small>${label('readiness_'+availability)}</small>`:nothing}`;
    })}<p>${g.analysis.cautions}</p>`:nothing}</details>`;
}