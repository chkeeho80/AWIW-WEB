import {getLocale} from './i18n.js';
import {workEscape as esc} from './composer-workbar.js';
import {composerRecentMediaUrl} from './composer-recent.js';
import {readableTakeLabel} from './director-take-label.js';
import {renderComposerIconButton} from './composer-controls.js';

const tr=(en,ko)=>getLocale()==='ko'?ko:en;
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const text=value=>typeof value==='string'?value:'';
const time=value=>{const n=Math.max(0,Number(value)||0);return `${Math.floor(n/60)}:${String(Math.floor(n%60)).padStart(2,'0')}`;};
const list=value=>Array.isArray(value)?value:[];
const asset=idValue=>id(idValue)?`/api/gallery/images/${encodeURIComponent(idValue)}/file`:'';
const thumbnail=idValue=>id(idValue)?`/api/gallery/images/${encodeURIComponent(idValue)}/thumbnail`:'';
const button=(action,label,index,extra='')=>`<button class="button" type="button" data-dp-action="${action}"${Number.isSafeInteger(index)?` data-dp-index="${index}"`:''} ${extra}>${esc(label)}</button>`;
const section=(title,body)=>`<section class="dsv-section"><h2>${esc(title)}</h2>${body}</section>`;
const preserved=()=>`<span class="dsv-experimental">${esc(tr('Experimental · saved work only','실험적 기능 · 저장 작업 보기'))}</span>`;
const workbenchActions=blank=>renderComposerIconButton({icon:'plus',label:tr('New work','새 작업'),className:'composer-control-bare',attributes:`data-dp-action="${blank?'new':'back'}"`})+renderComposerIconButton({icon:'folder-open',label:tr('Open saved work','저장된 작업 열기'),className:'composer-control-bare',attributes:'data-dp-action="list"'});
export function savedDirectorScenes(work){return list(work?.plan?.scenes);}
export function savedDirectorSceneTake(work,scene){
  const execution=list(work?.execution?.scenes).find(row=>row.id===scene?.id||row.sceneId===scene?.id),takes=list(execution?.candidates||execution?.takes);
  const selected=takes.find(row=>[row.id,row.promptId].includes(execution?.selectedCandidateId)||row.id===execution?.selectedTakeId)||execution?.selected;
  const file=list(selected?.files).find(row=>row.mimeType?.startsWith('video/')||/\.(?:mp4|webm|mov)$/i.test(row.filename||''));
  return {execution,takes,selected,url:composerRecentMediaUrl(selected?.url||selected?.file?.url||file?.url),assetId:selected?.assetId};
}
function mediaMarkup(media,label){
  const url=composerRecentMediaUrl(media?.url||media?.src);
  return url?media.type==='audio'?`<audio controls preload="metadata" src="${esc(url)}" aria-label="${esc(label)}"></audio>`:`<video controls playsinline preload="metadata" src="${esc(url)}"${id(media.assetId)?` poster="${thumbnail(media.assetId)}"`:''} aria-label="${esc(label)}"></video>`:`<p class="dsv-empty">${esc(tr('No saved preview is available.','저장된 미리보기가 없어요.'))}</p>`;
}
function resultMarkup(media){
  const url=composerRecentMediaUrl(media?.url||media?.src);
  return `<section class="dsv-result"><header><h2>${esc(tr('Saved result','저장한 결과'))}</h2><div>${id(media?.assetId)?`<button type="button" class="button" data-dp-action="asset" data-dp-asset="${esc(media.assetId)}" data-dp-media="${esc(media.type)}">${esc(tr('Open in Assets','자산에서 열기'))}</button>`:''}${url?`<a class="button" href="${esc(url)}" download>${esc(tr('Download','다운로드'))}</a>`:''}</div></header><div class="dsv-result-media">${mediaMarkup(media,tr('Saved result','저장한 결과'))}</div></section>`;
}
export function renderSavedDirectorScenePreview(work,index){
  const row=savedDirectorScenes(work)[index],clip=savedDirectorSceneTake(work,row);
  return mediaMarkup(clip.url?{url:clip.url,assetId:clip.assetId,type:'video'}:null,tr('Scene preview','장면 미리보기'))+(clip.url?`<p>${esc(tr('This retained scene preview does not include the source song.','저장된 장면 미리보기에는 원곡이 포함되지 않아요.'))}</p>`:'');
}
function sceneInspector(work,index){
  const row=savedDirectorScenes(work)[index];if(!row)return `<p class="dsv-empty">${esc(tr('No scene plan was saved.','저장된 장면 계획이 없어요.'))}</p>`;
  const {takes,selected,execution}=savedDirectorSceneTake(work,row);
  return `<h2>${esc(row.title||tr(`Scene ${index+1}`,`장면 ${index+1}`))}</h2>${section(tr('Recorded timing','저장된 구간'),`<p>${time(row.start)}–${time(row.end)}</p>`)}${section(tr('Video prompt','영상 프롬프트'),`<p class="dsv-preserve">${esc(row.prompt||'')}</p>`)}${section(tr('Takes','테이크'),takes.length?`<ul class="dsv-takes">${takes.map((take,i)=>`<li>${esc(readableTakeLabel(take.label||take.name,tr(`Take ${i+1}`,`테이크 ${i+1}`)))}${take===selected?`<span>${esc(tr('Adopted','채택됨'))}</span>`:''}</li>`).join('')}</ul>`:`<p>${esc(execution?.status||tr('No retained take','저장된 테이크 없음'))}</p>`)}<p class="dsv-view-note">${esc(tr('Read-only saved work. Generating and changing the adopted take remain unavailable.','저장된 작업을 읽고 있어요. 생성이나 채택 테이크 변경은 아직 열려 있지 않아요.'))}</p>`;
}
function radioInspector(work,index){
  const draft=work.snapshot?.draft||{},line=list(draft.lines)[index],cast=list(draft.cast).find(row=>row.id===line?.castId);
  if(!line)return `<p class="dsv-empty">${esc(tr('Select a saved dialogue line.','저장된 대사를 선택하세요.'))}</p>`;
  return `<h2>${esc(tr(`Dialogue ${index+1}`,`대사 ${index+1}`))}</h2>${section(tr('Cast','배역'),`<p>${esc(cast?.name||'')}</p><small>${esc(cast?.speaker||'')}</small>`)}${section(tr('Dialogue','대사 내용'),`<p class="dsv-preserve">${esc(line.text||'')}</p>`)}${section(tr('Performance direction','이 대사의 연기 지시'),`<p>${esc(line.instruct||cast?.instruct||tr('Not recorded','기록 없음'))}</p>`)}${section(tr('Pause after dialogue','대사 뒤 쉬는 시간'),`<p>${esc(Number.isFinite(line.pause)?line.pause:0)} ${esc(tr('seconds','초'))}</p>`)}${line.note?section(tr('Scene note · not read aloud','장면 메모 · 읽지 않음'),`<p class="dsv-preserve">${esc(line.note)}</p>`):''}<p class="dsv-view-note">${esc(tr('Saved script and voices are preserved. Production remains paused.','저장된 대본과 목소리는 유지해요. 새 제작 기능은 준비 중이에요.'))}</p>`;
}
export function renderSavedDirectorInspector({kind,work,index=0}){return kind==='radio'?radioInspector(work,index):sceneInspector(work,index);}
export function renderBlankDirectorWorkbench({kind}){
  const radio=kind==='radio',title=radio?tr('Radio Drama','라디오 드라마'):tr('Music Video','뮤직비디오');
  const empty=message=>`<p class="dsv-empty">${esc(message)}</p>`;
  const context=radio
    ?section(tr('Story','이야기'),empty(tr('No story yet.','아직 작성한 이야기가 없어요.')))+section(tr('Cast and voices','배역과 목소리'),empty(tr('No cast selected.','선택한 배역이 없어요.')))
    :section(tr('Source song','원곡'),empty(tr('No song selected.','선택한 곡이 없어요.')))+section(tr('Lyrics','가사'),empty(tr('No lyrics yet.','입력한 가사가 없어요.')))+section(tr('Direction','영상 방향'),empty(tr('No direction set.','설정한 영상 방향이 없어요.')));
  const center=radio
    ?`<section class="dsv-script"><header><h2>${esc(tr('Script','대본'))}</h2><span>${esc(tr('0 lines · 0 voices','대사 0개 · 배역 0명'))}</span></header><div class="dsv-lines">${empty(tr('No dialogue yet.','아직 작성한 대사가 없어요.'))}</div></section>`
    :`<section class="dsv-timeline"><header><h2>${esc(tr('Song and scenes','곡 흐름과 장면'))}</h2><span>${esc(tr('0 scenes','장면 0개'))}</span></header></section><section class="dsv-scene-preview">${empty(tr('No scene selected.','선택한 장면이 없어요.'))}</section>`;
  return `<section class="director-saved-workspace dsv-workspace" data-dp-workbench data-dp-blank="true" data-saved-director-kind="${esc(kind)}"><header class="dsv-header"><div><h1>${esc(title)}</h1></div><nav>${workbenchActions(true)}</nav></header><div class="dsv-columns"><aside class="dsv-context">${context}</aside><main class="dsv-center">${center}<section class="dsv-result"><header><h2>${esc(tr('Result','결과'))}</h2></header><div class="dsv-result-media">${empty(tr(radio?'No audio result yet.':'No video result yet.',radio?'아직 생성된 오디오가 없어요.':'아직 생성된 영상이 없어요.'))}</div></section></main><aside class="dsv-inspector" data-dp-inspector>${section(tr('Settings','설정'),empty(tr('No settings selected.','선택한 설정이 없어요.')))}</aside></div><footer class="dsv-footer"><span>${esc(tr('Production paused','새 제작 기능 준비 중'))}</span><small>${esc(tr('Saved works remain available from the toolbar.','상단에서 기존 저장 작업을 열 수 있어요.'))}</small></footer></section>`;
}
export function renderSavedDirectorView({kind,work,index=0,media}){
  const title=text(work.name||work.title)||tr('Untitled work','제목 없는 작업');
  let left,center;
  if(kind==='radio'){
    const snapshot=work.snapshot||{},draft=snapshot.draft||{},cast=list(draft.cast),lines=list(draft.lines),byId=new Map(cast.map((row,i)=>[row.id,{...row,tone:i%4}]));
    left=section(tr('Story','이야기'),`<p class="dsv-preserve">${esc(snapshot.premise||'')}</p>`)+section(tr('Cast and voices','배역과 목소리'),`<div class="dsv-cast-list">${cast.map((row,i)=>`<article class="dsv-cast" data-tone="${i%4}"><strong>${esc(row.name||tr('Unnamed cast','이름 없는 배역'))}</strong><span>${esc(row.speaker||'')}</span>${row.instruct?`<p>${esc(row.instruct)}</p>`:''}</article>`).join('')}</div>`);
    center=`<section class="dsv-script"><header><h2>${esc(tr('Script','대본'))}</h2><span>${esc(tr(`${lines.length} lines · ${cast.length} voices`,`대사 ${lines.length}개 · 배역 ${cast.length}명`))}</span></header><div class="dsv-lines">${lines.length?lines.map((line,i)=>{const character=byId.get(line.castId);return `${line.note?`<p class="dsv-scene-note">${esc(line.note)} · ${esc(tr('not read aloud','읽지 않음'))}</p>`:''}<button type="button" class="dsv-line" data-dp-action="select-line" data-dp-index="${i}" aria-pressed="${i===index}" data-tone="${character?.tone||0}"><strong>${esc(character?.name||tr('Cast','배역'))}</strong><span><span>${esc(line.text||'')}</span><small>${esc([line.instruct,Number.isFinite(line.pause)?tr(`Pause ${line.pause}s`,`쉬는 시간 ${line.pause}초`):''].filter(Boolean).join(' · '))}</small></span></button>`;}).join(''):`<p class="dsv-empty">${esc(tr('No script was saved.','저장된 대본이 없어요.'))}</p>`}</div></section>${resultMarkup(media)}`;
  }else{
    const source=work.source||{},scenes=savedDirectorScenes(work),sourceUrl=asset(source.assetId),selected=scenes[index],clip=savedDirectorSceneTake(work,selected),duration=Number(source.duration);
    left=section(tr('Source song','원곡'),`<strong>${esc(source.name||source.filename||'')}</strong>${sourceUrl?`<audio controls preload="none" src="${sourceUrl}" aria-label="${esc(tr('Source song','원곡'))}"></audio>`:''}${Number.isFinite(duration)?`<p>${time(duration)}</p>`:''}`)+section(tr('Recorded lyrics','녹음된 가사'),`<pre class="dsv-lyrics">${esc(source.lyrics||tr('No recorded lyrics','녹음된 가사 없음'))}</pre>`)+section(tr('Direction','영상 방향'),`<p class="dsv-preserve">${esc([work.concept,work.plan?.synopsis].filter(Boolean).join('\n\n'))}</p>`);
    const timed=scenes.every(row=>Number.isFinite(row.start)&&Number.isFinite(row.end)&&row.end>row.start);
    center=`<section class="dsv-timeline"><header><h2>${esc(tr('Song and scenes','곡 흐름과 장면'))}</h2><span>${esc(tr(`${scenes.length} scenes`,`장면 ${scenes.length}개`))}${Number.isFinite(duration)?' · '+time(duration):''}</span></header>${timed&&scenes.length?`<div class="dsv-scene-track" aria-label="${esc(tr('Recorded scene timing','저장된 장면 시간축'))}">${scenes.map((row,i)=>`<button type="button" data-dp-action="select-scene" data-dp-index="${i}" aria-pressed="${i===index}" style="flex-grow:${row.end-row.start}" title="${esc(row.title||'')} · ${time(row.start)}–${time(row.end)}">${i+1}</button>`).join('')}</div><div class="dsv-time-ruler"><span>0:00</span><span>${time(scenes.at(-1).end)}</span></div>`:''}</section><div class="dsv-scene-stage"><nav class="dsv-scenes" aria-label="${esc(tr('Saved scenes','저장된 장면'))}">${scenes.map((row,i)=>`<button type="button" data-dp-action="select-scene" data-dp-index="${i}" aria-pressed="${i===index}"><strong>${esc(tr(`${i+1} · `,`${i+1} · `)+(row.title||tr('Scene','장면')))}</strong><small>${time(row.start)}–${time(row.end)}</small></button>`).join('')}</nav><section class="dsv-scene-preview">${mediaMarkup(clip.url?{url:clip.url,assetId:clip.assetId,type:'video'}:null,tr('Scene preview','장면 미리보기'))}${clip.url?`<p>${esc(tr('This retained scene preview does not include the source song.','저장된 장면 미리보기에는 원곡이 포함되지 않아요.'))}</p>`:''}</section></div>${resultMarkup(media)}`;
  }
  return `<section class="director-saved-workspace dsv-workspace" data-dp-workbench data-dp-blank="false" data-saved-director-kind="${esc(kind)}"><header class="dsv-header"><div><h1>${esc(title)}</h1>${preserved()}</div><nav>${workbenchActions(false)}</nav></header><div class="dsv-columns"><aside class="dsv-context">${left}</aside><main class="dsv-center">${center}</main><aside class="dsv-inspector" data-dp-inspector>${renderSavedDirectorInspector({kind,work,index})}</aside></div><footer class="dsv-footer"><span>${esc(tr('Saved work · production is paused','저장된 작업 · 새 제작 기능 준비 중'))}</span><small>${esc(tr('Browsing does not change the saved work or its original media.','열람해도 저장된 작업과 원본 미디어는 바뀌지 않아요.'))}</small></footer></section>`;
}
