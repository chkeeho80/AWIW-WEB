import { patchAssetCards } from './asset-dom.js';

// Synchronous timeline editing. The composer retains autosave, source loading
// and playback epochs; this controller always reads its current host/state.
export function createVideoTimeline({ state, getHost, esc, tr, button, icon, busyProject, noticeBlocked, emptyWorkspace, recipe, sourceKey, sourceName, sourceJob, videoFile, mediaDurations, mediaDurationKey, thumb, previewSource, setWorkspaceView, persist, paintResults, paintToolbar, soundtrack, findJob, sourceForJob, onExplicitChoice }) {
  const clone = value => JSON.parse(JSON.stringify(value));
  const timelineClip = () => state.project?.timeline?.find(item => item.id === state.clipId);
  function clipDuration(item){
    const job=sourceJob(item?.source,item?.sourceInfo),file=videoFile(job);
    for(const value of [item?.sourceInfo?.duration,item?.sourceInfo?.durationSeconds,file?.durationSeconds,file?.duration,mediaDurations.get(mediaDurationKey(file)),job?.durationSeconds]){const seconds=Number(value);if(Number.isFinite(seconds)&&seconds>0)return seconds;}
    return null;
  }
  function trimView(){const item=timelineClip(),seconds=clipDuration(item);if(!item||!state.previewSource||sourceKey(item.source)!==sourceKey(state.previewSource))return '';return `<div class="cv-trim"><strong>${tr('trim')}</strong><label class="field"><span>${tr('timelineClipName')}</span><input data-cv-clip-name maxlength="160" value="${esc(sourceName(item.source,item.name))}"${busyProject()?' disabled':''}></label><div class="cv-two"><label class="field"><span>${tr('trimStart')}</span><input data-cv-trim="trimStart" type="number" min="0" max="${seconds||0}" step="any" value="${item.trimStart||0}"${!seconds||busyProject()?' disabled':''}></label><label class="field"><span>${tr('trimEnd')}</span><input data-cv-trim="trimEnd" type="number" min="0" max="${seconds||0}" step="any" value="${item.trimEnd??seconds??''}"${!seconds||busyProject()?' disabled':''}></label></div><small class="cv-muted">${seconds?tr('sourceDuration',{seconds:seconds.toFixed(2)}):tr('durationLoading')}</small></div>`;}
  function paintTimeline(){
    const host = getHost();
    const slot=host?.querySelector('[data-cv-timeline]');if(!slot)return;if(noticeBlocked()||emptyWorkspace()){slot.replaceChildren();return;}if(state.dragging){paintDropPosition();return;}const disabled=busyProject(),items=state.project?.timeline||[];let time=0;
    const next=document.createElement('div');next.className='cv-timeline-clips';
    next.innerHTML=items.map((item,index)=>{const name=sourceName(item.source,item.name),seconds=clipDuration(item),length=seconds?(item.trimEnd??seconds)-(item.trimStart||0):null,at=time;time+=length||0;
      return `<div class="cv-clip${item.id===state.clipId?' is-selected':''}" data-clip-id="${esc(item.id)}" draggable="${!disabled}" style="--cv-clip-width:${Math.max(140,Math.min(260,(length||0)*35||140))}px"><span class="cv-clip-time">${at.toFixed(1)} s</span><button type="button" data-cv-action="timeline-clip" data-value="${esc(item.id)}" aria-pressed="${item.id===state.clipId}">${thumb(sourceJob(item.source,item.sourceInfo))}<small>${String(index+1).padStart(2,'0')}</small><strong>${esc(name)}</strong><span>${length!==null?length.toFixed(1)+' s':tr('durationLoading')}</span></button><div class="cv-clip-order">${button('move-left','←',{value:item.id,disabled:disabled||index===0,accessibleLabel:tr('moveEarlier',{scene:name})})}${button('move-right','→',{value:item.id,disabled:disabled||index===items.length-1,accessibleLabel:tr('moveLater',{scene:name})})}</div></div>`;
    }).join('')||`<div class="cv-timeline-empty">${icon('video')}<strong>${tr('emptyTimeline')}</strong><span>${tr('emptyTimelineHelp')}</span></div>`;
    patchAssetCards(slot,next,'data-clip-id');host.querySelector('[data-cv-scene-count]').textContent=tr('sceneCount',{count:items.length})+' · '+time.toFixed(1)+' s';
    for(const action of ['duplicate-clip','remove-clip','continue-scene']){const control=host.querySelector(`[data-cv-action="${action}"]`);if(control)control.disabled=disabled||!timelineClip()||state.conflict||action==='continue-scene'&&!recipe()?.modes?.includes('image');}
    paintDropPosition();
    soundtrack.paint();
  }
  function selectClip(id,{explicit=false}={}){const item=state.project?.timeline.find(item=>item.id===id);if(!item)return;if(explicit)onExplicitChoice();state.clipId=id;previewSource(item.source,item.sourceInfo);setWorkspaceView('assemble');persist();paintResults();paintTimeline();}
  function appendClip(source,info,name,index=state.project?.timeline.length||0){if(!state.project||busyProject()||state.conflict)return;if(state.project.timeline.length>=96)throw new Error(tr('clipLimit'));const item={id:'clip-'+globalThis.crypto.randomUUID(),name:sourceName(source,name||info?.filename),source:clone(source),sourceInfo:info?clone(info):undefined,trimStart:0,trimEnd:null};state.project.timeline.splice(index,0,item);state.playing=false;state.clipId=item.id;previewSource(source,info);setWorkspaceView('assemble');persist();paintTimeline();paintResults();paintToolbar();}
  function updateTrim(field,{report=true}={}){const current=timelineClip(),seconds=clipDuration(current);if(!current||!seconds||busyProject())return;const start=field.dataset.cvTrim==='trimStart'?field.valueAsNumber:current.trimStart||0,end=field.dataset.cvTrim==='trimEnd'?field.valueAsNumber:current.trimEnd??seconds;const valid=Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end<=seconds+.01&&end>start;field.setCustomValidity(valid?'':tr('invalidTrim'));if(!valid){if(report)field.reportValidity();return;}field.setCustomValidity('');current.trimStart=start;current.trimEnd=Math.min(seconds,end);persist();paintTimeline();}
  function clearDrop(){
    const host = getHost();const wasDragging=Boolean(state.dragging);state.dragging=null;state.dropPosition=null;paintDropPosition();if(wasDragging&&host){paintResults();paintTimeline();}}
  function paintDropPosition(){
    const host = getHost();if(!host)return;for(const item of host.querySelectorAll('[data-clip-id]'))delete item.dataset.drop;const slot=host.querySelector('[data-cv-timeline]');if(!slot)return;slot.classList.toggle('is-drop-end',Boolean(state.dragging&&state.dropPosition?.atEnd));if(state.dropPosition?.id){const item=[...slot.querySelectorAll('[data-clip-id]')].find(item=>item.dataset.clipId===state.dropPosition.id);if(item)item.dataset.drop=state.dropPosition.after?'after':'before';}}
  function dropAt(index){const drag=state.dragging;if(!drag||busyProject()||!state.project)return;
    if(drag.kind==='timeline'){const items=state.project.timeline,from=items.findIndex(item=>item.id===drag.id);if(from<0)return;const [item]=items.splice(from,1);items.splice(Math.max(0,index-(from<index?1:0)),0,item);persist();paintTimeline();}
    else if(drag.kind==='bin-job'){const job=findJob(drag.id),source=sourceForJob(job);if(source)appendClip(source,videoFile(job),job.name,index);}
    else if(drag.kind==='bin-import'){const item=state.project.clips.find(item=>item.id===drag.id);if(item)appendClip(item.source,item.sourceInfo,item.name,index);}
  }
  return { timelineClip, clipDuration, trimView, paintTimeline, selectClip, appendClip, updateTrim, clearDrop, paintDropPosition, dropAt };
}
