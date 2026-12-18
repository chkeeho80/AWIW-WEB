import {t} from '../shared/i18n.js';
import {renderSavedWorkRow,workEscape as esc} from './composer-workbar.js';
import {renderComposerIconButton} from './composer-controls.js';
import {videoEditMediaUrl,videoEditRenderFingerprint,videoEditResultDimensionsMatch} from './edit-video-state.js';
import './locales/edit-video.js';

// The dialogs and result bookkeeping of Edit > Video. The screen itself is edit-video-stage.js.
export const editVideoText=(key,values)=>t('editVideo.'+key,values);
const tr=editVideoText;
const button=(action,label,{disabled=false,primary=false,extra=''}={})=>'<button type="button" class="button'+(primary?' primary':'')+'" data-ev-action="'+action+'"'+(disabled?' disabled':'')+' '+extra+'>'+esc(label)+'</button>';
const iconButton=(action,icon,label,disabled=false,extra='')=>renderComposerIconButton({icon,label,disabled,attributes:'data-ev-action="'+action+'" '+extra,className:'composer-control-bare'});

export function videoEditResultState(state){
  const result=state.job?.result;
  const current=videoEditRenderFingerprint({sourceId:state.work?.sourceId,settings:state.draft});
  const sourceUrl=result&&/^[A-Za-z0-9_-]{1,200}$/.test(state.job?.sourceId||'')?'/api/edit-video/sources/'+encodeURIComponent(state.job.sourceId)+'/file':videoEditMediaUrl(state.work?.source?.url);
  const beforeUrl=videoEditMediaUrl(result?.beforeUrl);
  return {result,url:videoEditMediaUrl(result?.url),stale:Boolean(state.jobSettings&&(current!==state.jobSettings||!videoEditResultDimensionsMatch(state))),sourceUrl,comparisonUrl:beforeUrl||sourceUrl,comparisonStart:beforeUrl?0:result?.sourceStart||0};
}

export function renderVideoEditDialogs(state){
  return '<dialog class="composer-work-dialog composer-saved-work-dialog" data-ev-picker><header><h2>'+esc(tr('saved'))+'</h2>'+iconButton('dismiss','x',tr('cancel'))+'</header><label class="composer-saved-work-search"><input type="search" data-ev-search placeholder="'+esc(tr('name'))+'" aria-label="'+esc(tr('name'))+'"></label><div class="composer-work-dialog-list" data-ev-work-list></div></dialog>'+
    '<dialog class="composer-work-dialog" data-ev-rename><form data-ev-rename-form><header><h2>'+esc(tr('rename'))+'</h2></header><label class="field"><span>'+esc(tr('name'))+'</span><input data-ev-name maxlength="160" required value="'+esc(state.work?.name||'')+'"></label><footer>'+button('dismiss',tr('cancel'))+'<button type="submit" class="button primary">'+esc(tr('confirm'))+'</button></footer></form></dialog>'+
    '<dialog class="composer-work-dialog" data-ev-delete><header><h2>'+esc(tr('deleteWork'))+'</h2></header><p>'+esc(tr('deleteWorkHelp'))+'</p><footer>'+button('dismiss',tr('cancel'))+button('confirm-delete',tr('deletePermanently'))+'</footer></dialog>';
}

export function renderVideoEditSavedRows(state,{query='',trash=false}={}){
  const entries=(trash?state.trash:state.works).filter(work=>String(work.name||'').toLowerCase().includes(query.toLowerCase()));
  return entries.map(work=>renderSavedWorkRow({id:work.id,title:work.name,date:new Date(work.updatedAt).toLocaleDateString(),
    openAttributes:'data-ev-action="open-work" data-ev-id="'+esc(work.id)+'"',openDisabled:trash,
    deleteAttributes:trash?'':'data-ev-action="trash-work" data-ev-id="'+esc(work.id)+'"',
    actionsHtml:trash?button('restore-work',tr('restore'),{extra:'data-ev-id="'+esc(work.id)+'"'})+button('delete-work',tr('deletePermanently'),{extra:'data-ev-id="'+esc(work.id)+'"'}):''})).join('')||'<p class="ev-help">'+esc(tr('noWorks'))+'</p>';
}
