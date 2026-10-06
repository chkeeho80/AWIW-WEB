import { renderComposerExecution, paintComposerExecution } from './composer-execution.js';

export function videoMediaLayout({ ratio, width, height } = {}) {
  const measured = Number(ratio), w = Number(width), h = Number(height);
  const value = Number.isFinite(measured) && measured > 0 ? measured : Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0 ? w / h : 16 / 9;
  return { ratio: value, orientation: value < .95 ? 'portrait' : value > 1.05 ? 'landscape' : 'square' };
}

// Presentation only: generation, project ownership and persistence stay in the composer.
export function videoExecutionDock({ tr, button }) {
  return renderComposerExecution({
    label:tr('execution'), className:'cv-execution', attributes:'data-cv-execution', titleAttributes:'data-cv-execution-title',
    detailAttributes:'data-cv-execution-detail', markerAttributes:'data-cv-execution-icon',
    elapsedAttributes:'data-cv-elapsed', progressAttributes:'data-cv-progress',
    actions:`${button('launcher',tr('launcher')).replace('<button ','<button hidden ')}${button('stop-project',tr('stopSequence'))}<button type="button" class="button" data-cv-action="stop" hidden>${tr('stop')}</button><div class="cv-actions" data-cv-sequence-actions hidden><button type="button" class="button" data-cv-action="export" data-project-mutation>${tr('exportSequence')}</button>${button('upscale-sequence',tr('aiUpscale'))}</div><div class="cv-submit"><button type="submit" form="cv-form" class="button primary" aria-describedby="cv-generation-reason" disabled>${tr('generateScene')}</button><small id="cv-generation-reason" class="sr-only" data-cv-generation-reason role="status" hidden></small></div>`
  });
}
const text = (host, selector, value) => { const node = host.querySelector(selector); if (node && node.textContent !== value) node.textContent = value; };

export function paintVideoSettingsSummary(host, draft, tr) {
  text(host, '[data-cv-config-summary]', `${draft.width} × ${draft.height} · ${draft.fps} fps · ${draft.steps} ${tr('steps')} · ${draft.output.format.toUpperCase()}`);
  text(host, '[data-cv-summary=loras]', String(draft.loras.length));
  text(host, '[data-cv-summary=negative]', tr(draft.negativePrompt.trim() ? 'configured' : 'notSet'));
  text(host, '[data-cv-summary=sampling]', `${draft.steps} ${tr('steps')} · ${draft.cfg} ${tr('cfg')}`);
  text(host, '[data-cv-summary=output]', draft.output.format.toUpperCase());
}

export function paintVideoExecutionDock(host, {execution:view,external=false,draft,tr,canceling=false,reason='',workspaceView='generate',timelineCount=0,timelineSummary=''}) {
  const dock=host.querySelector('[data-cv-execution]'); if(!dock)return;
  const title=external ? tr('environmentActivity')+' · '+tr(view.state==='canceling'?'execution_canceling':'stage_'+view.stage) : ['running','queued'].includes(view.state)?tr('stage_'+view.stage):tr('execution_'+view.state);
  const specification=`${draft.width} × ${draft.height} · ${Number((draft.frames/draft.fps).toFixed(2))} ${tr('secondsShort')} · ${draft.fps} fps`;
  const detail=view.active&&view.stage==='preparing-sampling' ? [view.detail,tr('samplingPreparingHelp')].filter(Boolean).join(' · ') : (!view.active&&reason)||view.detail||(view.active?tr('background'):specification);
  const assembling=workspaceView==='assemble'&&!external&&!view.active&&['ready','blocked','complete','canceled'].includes(view.state);
  const blockedSetup=workspaceView==='generate'&&!external&&!view.active&&view.state!=='disconnected'&&Boolean(reason);
  const idle=assembling ? {state:timelineCount?'ready':'blocked',title:tr('arrangeVideo'),detail:[timelineSummary || tr('sceneCount',{count:timelineCount}),tr(timelineCount?'exportHelp':'emptyTimelineHelp')].join(' · '),elapsedMs:null}
    : blockedSetup ? {state:'blocked',title:tr('execution_blocked'),detail:reason,elapsedMs:null} : {};
  paintComposerExecution(dock,{...view,title,detail,...idle,progressLabel:tr('progress'),elapsedLabel:tr('elapsed')});
  const stop=dock.querySelector('[data-cv-action=stop]');
  stop.hidden=!view.active || !dock.querySelector('[data-cv-action=stop-project]').hidden;
  stop.dataset.value=view.job?.promptId || ''; stop.textContent=tr('stop'); stop.disabled=!view.job?.promptId || canceling || view.state==='canceling';
}
