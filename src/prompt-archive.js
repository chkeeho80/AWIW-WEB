// The prompt archive: every prompt the app used to make something is recorded
// automatically, so the archive reads as a record of what was made. The same
// words run again (a retry, a re-roll, an AI that keeps generating) are one
// prompt with its runs, the result is the face of each prompt, and edits of a
// selected area sit in their own scope.

export const ARCHIVE_SCOPES=['made','image','video','music','voice','edit'];

const KIND={image:['Image','이미지'],video:['Video','영상'],music:['Music','음악'],voice:['Voice','음성'],radio:['Radio','라디오']};
const SCOPE={made:['Everything made','만든 것 전체'],image:['Images','이미지'],video:['Videos','영상'],music:['Music','음악'],voice:['Voice','음성'],edit:['Edits','편집']};
const CHANNEL={prompt:['Prompt','프롬프트'],negativePrompt:['Negative prompt','네거티브 프롬프트'],style:['Style prompt','스타일 프롬프트'],lyrics:['Lyrics','가사'],text:['Spoken line','대사'],instruction:['Voice direction','연기 지시'],referenceText:['Voice sample line','견본 목소리 대사'],script:['Radio script','라디오 대본']};
const pick=(pair,ko)=>pair?pair[ko?1:0]:'';

export const isArchiveId=value=>/^generated_[a-f0-9]{64}$/.test(value||'');
const shortModel=value=>String(value||'').split(/[\\/]/).pop().replace(/\.(safetensors|ckpt|gguf|pt|pth|bin)$/i,'');
// "AWIW · Model" titles only repeat the model; other owners name where the
// prompt was written (Location tour, Character Studio, Canvas, an edit).
const sourceOf=(item,ko)=>{const title=String(item.title||'');if(title==='Modify selected area')return ko?'선택 영역 수정':'Modify selected area';return /^AWIW · /.test(title)||/ generation$/.test(title)?'':title;};
const clock=ms=>{if(!Number.isFinite(ms)||ms<=0)return'';const s=Math.round(ms/1000);return s<60?s+'s':Math.floor(s/60)+'m '+String(s%60).padStart(2,'0')+'s';};
const took=(run,ko)=>{const value=clock(Date.parse(run.createdAt)-Date.parse(run.submittedAt));return value&&ko?value.replace('m ','분 ').replace(/s$/,'초'):value;};
function when(value,ko){
  const date=new Date(value);if(!Number.isFinite(date.getTime()))return'';
  const days=Math.floor((Date.now()-date.getTime())/86400000),locale=ko?'ko-KR':'en-US';
  if(days<1)return date.toLocaleTimeString(locale,{hour:'numeric',minute:'2-digit'});
  if(days<7)return ko?days+'일 전':days+'d ago';
  return date.toLocaleDateString(locale,{month:'short',day:'numeric'});
}
const full=(value,ko)=>{const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString(ko?'ko-KR':'en-US',{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';};
const libraryHref=output=>'#assets/'+(output.mediaType==='audio'?'music':output.mediaType==='video'?'videos':'images')+'?asset='+encodeURIComponent(output.assetId);

// The face of a prompt is its result: the library thumbnail when the result
// was registered, the recorded output address for a picture or sound that
// was not, and a plain mark when no result can be shown.
// A combined record starts each part with its name ("Music style", "Lyrics",
// "Spoken words"); read one part back out of it.
function part(text,name){const value=String(text||'');let start;if(value.startsWith(name+'\n'))start=name.length+1;else{const at=value.indexOf('\n\n'+name+'\n');if(at<0)return '';start=at+name.length+3;}const end=value.indexOf('\n\n',start);return value.slice(start,end<0?undefined:end).trim();}
export const archiveWords=item=>{const value=String(item.positive||'');if(item.kind==='voice')return part(value,'Spoken words')||value;if(item.kind==='music')return part(value,'Music style')||value;return value;};
function face(item,{esc,icon,ko,large=false}){
  const output=(item.outputs||[])[0],kind=item.kind;
  // Without a result the words fill the face, so every prompt still has one.
  const missing=`<span class="parch-face-missing"><span class="parch-face-words">${esc(archiveWords(item).slice(0,420))}</span><small>${icon(kind==='video'?'video':kind==='image'?'image':'music')}${ko?'결과 파일 없음':'No result file'}</small></span>`;
  if(!output)return missing;
  if(output.mediaType==='audio'){
    let inner='';
    if(kind==='voice')inner=`<q>${esc(archiveWords(item).slice(0,160))}</q>`;
    else{const style=part(item.positive,'Music style')||String(item.positive||''),genre=style.split(/\s*,\s*/)[0]||'',lyric=(part(item.positive,'Lyrics').split('\n').find(line=>line.trim()&&!/^\[.*\]$/.test(line.trim()))||'').trim();inner=lyric?`<strong>${esc(genre.slice(0,60))}</strong><q>${esc(lyric.slice(0,80))}</q>`:`<q>${esc(style.slice(0,200))}</q>`;}
    return `<span class="parch-face-audio">${inner}</span><span class="parch-face-play" data-p-action="archive-play" data-p-value="${esc(output.url)}" role="button" tabindex="0" aria-label="${ko?'재생':'Play'}">${icon('play')}</span>`;
  }
  const src=output.assetId?`/api/gallery/images/${encodeURIComponent(output.assetId)}/thumbnail`:output.mediaType==='image'?output.url:'';
  if(!src)return missing;
  return `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" data-pa-face>${missing.replace('parch-face-missing','parch-face-missing is-fallback')}${output.mediaType==='video'&&!large?`<span class="parch-face-badge">${icon('video')}</span>`:''}`;
}

export function renderArchiveTabs({scope,counts,ko,esc}){
  return `<div class="parch-tabs" role="tablist" aria-label="${ko?'프롬프트 종류':'Prompt kind'}">${ARCHIVE_SCOPES.map(name=>`<button type="button" role="tab" class="parch-tab${name==='edit'?' is-edit':''}" data-scope="${name}" data-p-action="archive-scope" data-p-value="${name}" data-focus="archive-scope-${name}" aria-selected="${scope===name}"><span>${esc(pick(SCOPE[name],ko))}</span><small>${Number(counts?.[name]??0).toLocaleString()}</small></button>`).join('')}</div>`;
}

export function renderArchiveCard(item,{esc,icon,ko}){
  const source=sourceOf(item,ko),model=shortModel(item.model),output=(item.outputs||[])[0];
  return `<article class="parch-card" data-p-generated="${esc(item.id)}" data-kind="${esc(item.kind)}" data-scope="${esc(item.scope||item.kind)}" ${output&&(output.assetId||output.mediaType!=='video')?'':' data-no-face="true"'}>
   <div class="parch-face" data-p-action="archive-open" data-p-value="${esc(item.id)}">${face(item,{esc,icon,ko})}${item.runs>1?`<span class="parch-runs" title="${esc(ko?`같은 프롬프트로 ${item.runs}번 만들었어요`:`Made ${item.runs} times from these words`)}">×${item.runs}</span>`:''}</div>
   <button type="button" class="parch-text" data-p-action="archive-open" data-p-value="${esc(item.id)}" data-focus="archive-open-${esc(item.id)}">${esc(archiveWords(item).slice(0,320))}</button>
   <div class="parch-meta"><span class="parch-kind"><i aria-hidden="true"></i>${esc(pick(KIND[item.kind],ko))}</span>${source?`<span class="parch-source" title="${esc(item.title)}">${esc(source)}</span>`:''}${model?`<span class="parch-model" title="${esc(item.model)}">${esc(model)}</span>`:''}<time datetime="${esc(item.createdAt)}" title="${esc(full(item.createdAt,ko))}">${esc(when(item.createdAt,ko))}</time></div>
  </article>`;
}

function channelText(channel,esc){
  const value=String(channel.text||'');
  if(channel.name==='lyrics')return value.replace(/\r\n?/g,'\n').split('\n').map(line=>{const t=line.trim();if(!t)return '<span class="parch-gap"></span>';const section=t.match(/^\[(.{1,60})\]$/);return section?`<span class="parch-section">${esc(section[1])}</span>`:`<span class="parch-line">${esc(t)}</span>`;}).join('');
  if(channel.name==='script'){try{const script=JSON.parse(value),names=new Map((script.cast||[]).map(row=>[row.id,row.name]));return (script.lines||[]).map(line=>`<span class="parch-script"><b>${esc(names.get(line.castId)||'')}</b>${esc(line.text||'')}</span>`).join('');}catch{}}
  return esc(value);
}

// The stage of one prompt: its result large with every run beside it, and
// the words read in full with what made it.
export function renderArchiveStage({detail,selected,ko,esc,icon,busy=false,error=''}){
  if(!detail)return `<section class="parch-stage is-loading" aria-busy="true"><header class="parch-stage-top"><button type="button" class="parch-back" data-p-action="archive-close" aria-label="${ko?'목록으로':'Back to the list'}">${icon('chevron-left')}</button></header>${error?`<p class="p-notice" role="alert">${esc(error)}</p>`:''}</section>`;
  const item=detail.item,runs=detail.runs||[],run=runs.find(row=>row.id===selected)||runs[0]||item,output=(run.outputs||[])[0];
  const source=sourceOf(item,ko),model=shortModel(run.model||item.model);
  const mediaKey=output?JSON.stringify([run.id,output.url]):'';
  let media='';
  if(output?.mediaType==='video'&&(output.assetId||output.url))media=`<video controls playsinline preload="metadata" src="${esc(output.url)}"></video>`;
  else if(output?.mediaType==='image')media=`<img src="${esc(output.assetId?`/api/gallery/images/${encodeURIComponent(output.assetId)}/file`:output.url)}" alt="" data-pa-face>`;
  else if(output?.mediaType==='audio')media=`<div class="parch-stage-audio">${item.kind==='voice'?`<q>${esc(String(item.channels?.find(c=>c.name==='text')?.text||'').slice(0,400))}</q>`:icon('music')}<audio controls preload="metadata" src="${esc(output.url)}"></audio></div>`;
  const missing=`<span class="parch-face-missing${media?' is-fallback':''}">${icon(item.kind==='video'?'video':item.kind==='image'?'image':'music')}<small>${ko?'이 실행의 결과 파일이 남아 있지 않아요':'The result of this run is no longer available'}</small></span>`;
  const strip=runs.length>1?`<div class="parch-runs-strip" role="listbox" aria-label="${ko?'실행 기록':'Runs'}">${runs.map((row,index)=>{const out=(row.outputs||[])[0],thumb=out?.assetId&&out.mediaType!=='audio'?`/api/gallery/images/${encodeURIComponent(out.assetId)}/thumbnail`:out?.mediaType==='image'?out.url:'';return `<button type="button" role="option" class="parch-run" aria-selected="${row.id===run.id}" data-p-action="archive-run" data-p-value="${esc(row.id)}" title="${esc(full(row.createdAt,ko))}">${thumb?`<img src="${esc(thumb)}" alt="" loading="lazy" data-pa-face>`:''}<span class="parch-face-missing${thumb?' is-fallback':''}">${icon(out?.mediaType==='audio'?'music':'image')}</span><small>${runs.length-index}</small></button>`;}).join('')}</div>`:'';
  const facts=[[ko?'종류':'Kind',pick(KIND[item.kind],ko)],[ko?'모델':'Model',model],[ko?'만든 횟수':'Runs',(detail.total||runs.length)+(ko?'번':'')],[ko?'걸린 시간':'Took',took(run,ko)]].filter(([,value])=>value);
  const channels=(item.channels||[]).filter(channel=>String(channel.text||'').trim());
  const first=runs.length?runs[runs.length-1].createdAt:item.createdAt;
  return `<section class="parch-stage" data-kind="${esc(item.kind)}" aria-label="${ko?'프롬프트 상세':'Prompt details'}">
   <header class="parch-stage-top">
    <button type="button" class="parch-back" data-p-action="archive-close" data-focus="archive-close" aria-label="${ko?'목록으로':'Back to the list'}">${icon('chevron-left')}</button>
    <div class="parch-stage-heading"><h2>${esc(source||pick(KIND[item.kind],ko)+(model?' · '+model:''))}</h2><p>${esc([full(run.createdAt,ko),output?.filename].filter(Boolean).join(' · '))}</p></div>
    <div class="parch-stage-actions">
     <button type="button" class="button parch-ghost" data-p-action="generated-copy" data-p-value="${esc(item.id)}">${icon('copy')}${ko?'복사':'Copy'}</button>
     ${output?.assetId?`<a class="button parch-ghost" href="${esc(libraryHref(output))}">${icon('arrow-up-right')}${ko?'결과 열기':'Open result'}</a>`:''}
     ${item.kind==='image'?`<button type="button" class="button primary" data-p-action="generated-image" data-p-value="${esc(item.id)}">${icon('image')}${ko?'이 프롬프트로 이미지 만들기':'Make a picture with this'}</button>`:''}
     <button type="button" class="parch-round" data-p-action="${item.deletedAt?'generated-restore':'generated-trash'}" data-p-value="${esc(item.id)}" aria-label="${ko?(item.deletedAt?'되살리기':'휴지통으로'):(item.deletedAt?'Restore':'Move to Trash')}" title="${ko?(item.deletedAt?'되살리기':'휴지통으로'):(item.deletedAt?'Restore':'Move to Trash')}">${icon(item.deletedAt?'rotate-ccw':'trash-2')}</button>
    </div>
   </header>
   ${error?`<p class="p-notice" role="alert">${esc(error)}</p>`:''}
   <div class="parch-stage-body${busy?' is-busy':''}">
    <div class="parch-result">
     <div class="parch-result-media" data-pa-media="${esc(mediaKey)}">${media}${missing}</div>
     ${strip}
    </div>
    <div class="parch-reading" data-p-scroll="archive-reading">
     <dl class="parch-facts">${facts.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd title="${esc(value)}">${esc(value)}</dd></div>`).join('')}</dl>
     ${(detail.total||runs.length)>1?`<p class="parch-span">${esc(ko?`처음 ${full(first,ko)} · 마지막 ${full(item.createdAt,ko)}`:`First ${full(first,ko)} · last ${full(item.createdAt,ko)}`)}</p>`:''}
     ${channels.map(channel=>`<section class="parch-channel" data-channel="${esc(channel.name)}"><h3>${esc(pick(CHANNEL[channel.name],ko)||channel.name)}</h3><div class="parch-channel-text">${channelText(channel,esc)}</div></section>`).join('')}
    </div>
   </div>
  </section>`;
}
