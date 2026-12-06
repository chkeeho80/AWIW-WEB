// The detail of a song, voice clip or radio episode, drawn as one stage: a wide
// flowing waveform that is also the playback bar, and under it the words (lyrics,
// spoken line or script) beside the settings it was made with. No boxes and no
// panels to fold; the file, collections and cast sit in quiet folds.
// The waveform shows only measured peaks from the registered-file waveform
// endpoint (drawn by gallery-audio-waveforms.js); nothing is inferred here.

const clock=value=>{const s=Number.isFinite(value)&&value>0?value:0;return Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');};

// Lyrics keep their own lines, grouped in stanzas: a [Verse] or [Chorus] line
// opens a captioned stanza, a blank line opens the next one. Each stanza knows
// its part of the song so the song form and the colours come from the words.
const PARTS=[['pre-chorus',/pre[-\s]?chorus|프리\s?코러스/i],['chorus',/chorus|hook|refrain|후렴|코러스/i],['verse',/verse|벌스|\d+\s?절/i],['bridge',/bridge|브릿지/i],['intro',/intro|인트로/i],['outro',/outro|ending|coda|아웃트로|엔딩/i],['break',/inst|break|solo|drop|interlude|간주/i]];
const partOf=label=>(PARTS.find(([,pattern])=>pattern.test(label))||['other'])[0];
export function audioStageStanzas(text){
  const stanzas=[];let current=null,part='other';
  for(const raw of String(text||'').replace(/\r\n?/g,'\n').split('\n')){
    const line=raw.trim();
    if(!line){if(current?.lines.length)current=null;continue;}
    const section=line.match(/^\[(.{1,60})\]$/);
    if(section){part=partOf(section[1]);current={label:section[1].trim(),part,lines:[]};stanzas.push(current);continue;}
    if(!current){current={label:'',part,lines:[]};stanzas.push(current);}
    current.lines.push(line);
  }
  return stanzas.filter(stanza=>stanza.label||stanza.lines.length);
}
export function audioStageLines(text,esc){
  let section=0;
  return audioStageStanzas(text).map(stanza=>`<div class="gas-stanza" data-part="${stanza.part}"${stanza.label?` data-gas-section="${section++}"`:''}>${stanza.label?`<span class="gas-section">${esc(stanza.label)}</span>`:''}${stanza.lines.map(line=>`<span class="gas-line">${esc(line)}</span>`).join('')}</div>`).join('');
}
// The song form: the captioned stanzas in order, each a button that brings
// its stanza into view.
function songForm(text,esc,ko){
  const parts=audioStageStanzas(text).filter(stanza=>stanza.label);
  if(parts.length<2)return'';
  return `<ol class="gas-form" aria-label="${ko?'곡 구성':'Song form'}">${parts.map((stanza,index)=>`<li><button type="button" data-gas-jump="${index}" data-part="${stanza.part}" title="${esc((ko?'가사로 이동: ':'Go to lyrics: ')+stanza.label)}">${esc(stanza.label)}</button></li>`).join('')}</ol>`;
}
const languageName=(code,ko)=>{const value=String(code||'').trim();if(!value)return'';if(!/^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(value))return value;try{return new Intl.DisplayNames([ko?'ko':'en'],{type:'language'}).of(value)||value;}catch{return value;}};

function rows(list,esc){
  const shown=list.filter(([,value])=>value!==undefined&&value!==null&&String(value).trim()!=='');
  return shown.length?`<dl class="gas-rows">${shown.map(([label,value,mono])=>`<div><dt>${esc(label)}</dt><dd${mono?' class="is-mono"':''}>${esc(value)}</dd></div>`).join('')}</dl>`:'';
}
function fold(key,label,hint,body,esc){
  return `<details class="gas-fold" data-g-expansion="stage-${key}"><summary><span>${esc(label)}</span>${hint?`<small>${esc(hint)}</small>`:''}</summary><div class="gas-fold-body">${body}</div></details>`;
}

/**
 * item: the list row or full detail; detail: the full detail once read (or null).
 * kind: music | voice | radio | other. tools: { send, file, favorite, nav } markup.
 */
export function renderAudioStage({item,detail,kind,id,ko,esc,icon,bytes,date,tools={},collections='',loading=false,error='',title='',subtitle=''}){
  const d=detail,metadata=d?.metadata||item?.metadata||{},audio=metadata.audio||item?.audio||item?.summary?.audio||{};
  const music=metadata.music?.settings,voice=metadata.voice?.settings,radio=metadata.radio?.settings;
  const available=item?.availability==='available',url=item?.audioUrl||item?.previewUrl||'';
  const waveKey=JSON.stringify([item?.id,item?.modified,item?.size]);
  const mediaKey=JSON.stringify(['audio-stage',url,item?.modified,item?.size]);
  const duration=Number(audio.duration)||0;
  const L=(en,k)=>ko?k:en;
  const repaintStart=Number(music?.repaintingStart),repaintEnd=Number(music?.repaintingEnd);
  const repainted=duration>0&&Number.isFinite(repaintStart)&&Number.isFinite(repaintEnd)&&repaintEnd>repaintStart;
  const repaintBand=repainted?`<span class="gas-repaint" style="left:${(Math.max(0,repaintStart)/duration*100).toFixed(3)}%;width:${((Math.min(duration,repaintEnd)-Math.max(0,repaintStart))/duration*100).toFixed(3)}%" title="${esc(L('Re-made section','다시 만든 구간')+' '+clock(repaintStart)+'–'+clock(repaintEnd))}"><span>${esc(L('Re-made','다시 만든 구간'))}</span></span>`:'';

  const player=`<div class="gas-player" data-asset-media-key="${esc(mediaKey)}" data-audio-kind="${esc(kind)}" data-playing="false" style="--p:0">
   <div class="gas-wave" data-g-stage-seek role="slider" tabindex="0" aria-label="${L('Playback position','재생 위치')}" aria-valuemin="0" aria-valuemax="${Math.round(duration)}" aria-valuenow="0" aria-valuetext="0:00">
    ${available?`<canvas width="2400" height="300" data-audio-waveform="${esc(item.id)}" data-audio-waveform-key="${esc(waveKey)}" data-waveform-state="pending" data-waveform-spacing="30" aria-hidden="true"></canvas>`:''}
    ${repaintBand}<span class="gas-head" aria-hidden="true"></span>
    <span class="gas-wave-note" data-audio-waveform-help>${available?L('Preparing waveform','파형 준비 중'):L('The file is missing','파일 없음')}</span>
   </div>
   <div class="gas-transport">
    <button type="button" class="gas-play" data-g-action="stage-play" aria-label="${L('Play','재생')}" ${available?'':'disabled'}><span class="gas-icon-play">${icon('play')}</span><span class="gas-icon-pause">${icon('pause')}</span></button>
    <span class="gas-time"><span data-g-stage-now>0:00</span><span class="gas-time-total"> / ${clock(duration)}</span></span>
    <span class="gas-hint">${L('Click or drag the waveform to move','파형을 누르거나 끌어서 이동')}</span>
   </div>
   ${available?`<audio preload="metadata" src="${esc(url)}" aria-label="${esc(item.file||'')}"></audio>`:''}
   <small class="gas-error" data-audio-error hidden role="status">${L('This audio could not be played.','이 오디오를 재생할 수 없습니다.')}</small>
  </div>`;

  // The words: lyrics, the spoken line, or the episode's script.
  let wordsLabel='',words='';
  if(music?.lyrics){wordsLabel=L('Lyrics','가사');words=audioStageLines(music.lyrics,esc);}
  else if(voice?.text){wordsLabel=L('Spoken line','대사');words=`<p class="gas-spoken">${esc(voice.text)}</p>`;}
  else if(radio&&Array.isArray(radio.lines)&&radio.lines.length){
   const cast=Array.isArray(radio.cast)?radio.cast:[],order=new Map(cast.map((character,index)=>[character.id,index])),names=new Map(cast.map(character=>[character.id,character.name||character.id]));
   wordsLabel=L('Script','대본');
   words=radio.lines.map(line=>`<span class="gas-script" data-cast="${(order.get(line.castId)??0)%6}"><b>${esc(names.get(line.castId)||line.castId||L('Character','배역'))}</b><span>${esc(line.text||'')}${Number(line.pause)>0?`<small class="gas-pause">${esc(L(`${line.pause}s pause`,`${line.pause}초 쉼`))}</small>`:''}</span></span>`).join('');
  }

  // The sheet: what the piece is, in the same place for every file.
  const sampleRate=audio.sampleRate?Math.round(audio.sampleRate/100)/10+' kHz':'';
  const big=list=>{const shown=list.filter(([,value])=>value!==undefined&&value!==null&&String(value).trim()!=='');return shown.length?`<dl class="gas-big">${shown.map(([label,value,unit])=>`<div><dt>${esc(label)}</dt><dd title="${esc(value)}">${esc(value)}${unit?`<small>${esc(unit)}</small>`:''}</dd></div>`).join('')}</dl>`:'';};
  const caption=text=>`<div class="gas-caption">${esc(text)}</div>`;
  // A style prompt mixes short descriptors, longer descriptions and things to
  // avoid: short ones read as tags, long ones as lines, "no …" ones apart, so
  // an instruction not to do something never looks like part of the style.
  const styleSheet=text=>{
   const parts=String(text||'').split(/\s*[,;\n]\s*/).map(part=>part.trim()).filter(Boolean);
   if(!parts.length)return'';
   const avoid=[],short=[],long=[];
   for(const [index,part] of parts.entries()){
    if(index===0&&part.length<=60&&!/^(no|without|avoid|not|never)\b/i.test(part)){short.push(part);continue;}
    if(/^(no|without|avoid|not|never)\b/i.test(part))avoid.push(part.replace(/^(no|without|avoid|not|never)\s+/i,''));
    else if(part.split(/\s+/).length<=4&&part.length<=34)short.push(part);
    else long.push(part);
   }
   return caption(L('Style prompt','스타일 프롬프트'))
    +(short.length?`<ul class="gas-tags">${short.map(tag=>`<li>${esc(tag)}</li>`).join('')}</ul>`:'')
    +(long.length?`<ul class="gas-style-notes">${long.map(line=>`<li>${esc(line)}</li>`).join('')}</ul>`:'')
    +(avoid.length?`<div class="gas-avoid"><span>${esc(L('Avoid','피할 것'))}</span><ul>${avoid.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></div>`:'');
  };
  let sheet='';
  if(music){
   const beat=String(music.timesignature||'').trim(),beatShown=/^\d+$/.test(beat)?beat+'/4':beat;
   const facts=[[L('Tempo','템포'),music.bpm,music.bpm?'BPM':''],[L('Key','조'),music.keyscale],[L('Beat','박자'),beatShown],[L('Length','길이'),duration?clock(duration):'']];
   if(facts.filter(([,value])=>value).length<3)facts.push([L('Seed','시드'),music.seed]);
   const form=songForm(music.lyrics,esc,ko);
   sheet=big(facts)
    +(form?caption(L('Song form','곡 구성'))+form:'')
    +styleSheet(music.style)
    +caption(L('Made with','만든 설정'))
    +rows([[L('Model','모델'),music.recipeId||music.model],[L('Checkpoint','체크포인트'),music.checkpoint,true],[L('Seed','시드'),music.seed],[L('Steps','스텝'),music.steps],[L('Planning','구성 계획'),music.planning],[L('Language','언어'),languageName(music.language,ko)],[L('Task','작업'),music.taskType],[L('Re-made section','다시 만든 구간'),repainted?clock(repaintStart)+' – '+clock(repaintEnd):''],[L('Sample rate','샘플레이트'),sampleRate]],esc);
  }else if(voice){
   const reference=metadata.voice?.referenceSource||metadata.voice?.source,voiceName=voice.speaker||voice.voice||'';
   sheet=big([voiceName?[L('Voice','목소리'),voiceName]:[L('Model','모델'),voice.modelId||voice.model],[L('Language','언어'),languageName(voice.language,ko)],[L('Length','길이'),duration?clock(duration):'']]);
   if(reference||voice.referenceText)sheet+=caption(L('Voice sample','견본 목소리'))+`<figure class="gas-sample">${voice.referenceText?`<blockquote>${esc(voice.referenceText)}</blockquote>`:''}${reference?.name?`<figcaption>${esc(reference.name)}</figcaption>`:''}</figure>`;
   if(voice.instruct||voice.instruction)sheet+=caption(L('Direction','연기 지시'))+`<p class="gas-style">${esc(voice.instruct||voice.instruction)}</p>`;
   sheet+=caption(L('Made with','만든 설정'))+rows([[L('Model','모델'),voice.modelId||voice.model],[L('Seed','시드'),voice.seed],[L('Sample rate','샘플레이트'),sampleRate]],esc);
  }else if(radio){
   const cast=Array.isArray(radio.cast)?radio.cast:[];
   sheet=big([[L('Cast','배역'),cast.length||''],[L('Lines','대사'),Array.isArray(radio.lines)?radio.lines.length:''],[L('Length','길이'),duration?clock(duration):'']]);
   if(cast.length)sheet+=caption(L('Cast','배역'))+`<ul class="gas-cast-list">${cast.map((character,index)=>`<li data-cast="${index%6}"><b>${esc(character.name||character.id)}</b><span>${esc([character.speaker,character.instruct].filter(Boolean).join(' · '))}</span></li>`).join('')}</ul>`;
   const background=radio.background;
   sheet+=caption(L('Made with','만든 설정'))+rows([[L('Model','모델'),radio.modelId||radio.model],[L('Language','언어'),languageName(radio.language,ko)],[L('Seed','시드'),radio.seed],[L('Background sound','배경음'),background?[background.filename||background.assetId,Number.isFinite(background.volumeDb)?background.volumeDb+' dB':'',background.loop?L('loop','반복'):''].filter(Boolean).join(' · '):''],[L('Sample rate','샘플레이트'),sampleRate]],esc);
  }else{
   sheet=big([[L('Length','길이'),duration?clock(duration):''],[L('Sample rate','샘플레이트'),sampleRate],[L('Channels','채널'),audio.channels]])+rows([[L('Title','제목'),audio.title],[L('Artist','아티스트'),audio.artist],[L('Album','앨범'),audio.album]],esc);
  }
  const noRecipe=!music&&!voice&&!radio&&d?`<p class="gas-note">${L('No generation settings are saved in this file. You can still listen, organize and send it.','이 파일에는 저장된 생성 설정이 없어요. 듣고, 정리하고, 다른 곳으로 보낼 수는 있어요.')}</p>`:'';
  const file=d?fold('file',L('File · path','파일 · 경로'),d.file,rows([[L('Format','포맷'),String(d.format||'').toUpperCase()],[L('Size','크기'),bytes(d.size)],[L('Sample rate','샘플레이트'),audio.sampleRate?Number(audio.sampleRate).toLocaleString()+' Hz':''],[L('Channels','채널'),audio.channels],[L('Folder','폴더'),d.sourceName],[L('Modified','수정'),d.modified?date(d.modified):''],[L('Full path','전체 경로'),d.path,true]],esc),esc):'';
  const collectionFold=d&&collections?fold('collections',L('Collections','컬렉션'),String((d.collections||[]).length||''),collections,esc):'';

  const reading=`<div class="gas-reading">${sheet}${noRecipe}<div class="gas-folds">${file}${collectionFold}</div></div>`;
  const body=words?`${reading}<div class="gas-words"><div class="gas-caption">${esc(wordsLabel)}</div><div class="gas-text">${words}</div></div>`:reading;

  return `<section class="asset-detail gallery-audio-stage" data-asset-detail="audio" data-asset-id="${esc(id||'')}" data-audio-kind="${esc(kind)}" aria-label="${L('Asset details','자산 상세정보')}">
  <div class="gas-glow" aria-hidden="true"></div>
  <header class="gas-top">
   <div class="gas-heading"><h2 tabindex="-1" data-asset-title title="${esc(title)}">${esc(title)}</h2>${subtitle?`<p>${esc(subtitle)}</p>`:''}</div>
   <div class="gas-tools" role="group" aria-label="${L('Asset actions','자산 작업')}">${tools.favorite||''}${tools.file||''}${tools.send||''}</div>
   <div class="gas-nav">${tools.nav||''}<button type="button" class="gas-round asset-detail-close" data-asset-close aria-label="${L('Back to library','목록으로 돌아가기')}" title="${L('Close','닫기')}">${icon('x')}</button></div>
  </header>
  ${error?`<div class="asset-detail-error" role="alert">${esc(error)}</div>`:''}
  <div class="gallery-audio-stage-body" tabindex="-1">
   ${player}
   <div class="gas-body${words?'':' is-single'}${loading&&!d?' is-loading':''}">${body}</div>
  </div>
 </section>`;
}

// Playback follows the stage: the played part of the waveform lights up, the
// time and the play button follow the audio, and the waveform seeks on click,
// drag and the arrow keys.
export function bindAudioStage(root,{signal}={}){
  const playerOf=node=>node?.closest?.('.gas-player');
  const audioOf=player=>player?.querySelector('audio');
  function paint(audio){
    const player=playerOf(audio);if(!player)return;
    const duration=Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:0,now=audio.currentTime||0;
    player.style.setProperty('--p',duration?String(Math.min(1,now/duration)):'0');
    const playing=!audio.paused&&!audio.ended;player.dataset.playing=String(playing);
    player.closest('.gallery-audio-stage')?.setAttribute('data-playing',String(playing));
    const label=player.querySelector('[data-g-stage-now]');if(label)label.textContent=clock(now);
    const total=player.querySelector('.gas-time-total');if(total&&duration)total.textContent=' / '+clock(duration);
    const wave=player.querySelector('[data-g-stage-seek]');if(wave){wave.setAttribute('aria-valuenow',String(Math.round(now)));wave.setAttribute('aria-valuetext',clock(now));if(duration)wave.setAttribute('aria-valuemax',String(Math.round(duration)));}
    const button=player.querySelector('.gas-play');
    if(button&&button.dataset.state!==String(playing)){button.dataset.state=String(playing);const ko=document.documentElement.lang==='ko'||/[가-힣]/.test(button.getAttribute('aria-label')||'');button.setAttribute('aria-label',playing?(ko?'일시정지':'Pause'):(ko?'재생':'Play'));}
  }
  for(const type of ['timeupdate','loadedmetadata','durationchange','play','pause','ended','seeked'])
    root.addEventListener(type,event=>{if(event.target?.tagName==='AUDIO'&&playerOf(event.target))paint(event.target);},{signal,capture:true});
  let dragging=null;
  function seekTo(wave,clientX){
    const audio=audioOf(playerOf(wave));if(!audio)return;
    const rect=wave.getBoundingClientRect(),at=Math.min(1,Math.max(0,(clientX-rect.left)/Math.max(1,rect.width)));
    const apply=()=>{if(Number.isFinite(audio.duration)&&audio.duration>0){audio.currentTime=at*audio.duration;paint(audio);}};
    if(Number.isFinite(audio.duration)&&audio.duration>0)apply();else{audio.addEventListener('loadedmetadata',apply,{once:true});audio.load?.();}
  }
  root.addEventListener('pointerdown',event=>{
    const wave=event.target.closest?.('[data-g-stage-seek]');if(!wave||event.button!==0)return;
    dragging=wave;wave.setPointerCapture?.(event.pointerId);wave.dataset.dragging='true';seekTo(wave,event.clientX);event.preventDefault();
  },{signal});
  root.addEventListener('pointermove',event=>{if(dragging)seekTo(dragging,event.clientX);},{signal});
  const stop=()=>{if(dragging){delete dragging.dataset.dragging;dragging=null;}};
  root.addEventListener('pointerup',stop,{signal});root.addEventListener('pointercancel',stop,{signal});
  root.addEventListener('click',event=>{
    const jump=event.target.closest?.('[data-gas-jump]');if(!jump)return;
    const stage=jump.closest('.gallery-audio-stage'),stanza=stage?.querySelector(`[data-gas-section="${jump.dataset.gasJump}"]`);if(!stanza)return;
    const reduced=document.documentElement.dataset.motion==='reduced'||matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    stanza.scrollIntoView?.({block:'center',behavior:reduced?'auto':'smooth'});
    stanza.classList.remove('is-pointed');void stanza.offsetWidth;stanza.classList.add('is-pointed');
    stanza.addEventListener('animationend',()=>stanza.classList.remove('is-pointed'),{once:true});
  },{signal});
  root.addEventListener('keydown',event=>{
    const wave=event.target.closest?.('[data-g-stage-seek]');if(!wave)return;
    const audio=audioOf(playerOf(wave));if(!audio)return;
    if(event.key===' '||event.key==='Enter'){event.preventDefault();toggleAudioStage(wave);return;}
    const step=event.key==='ArrowRight'?5:event.key==='ArrowLeft'?-5:event.key==='Home'?-Infinity:event.key==='End'?Infinity:0;
    if(!step||!Number.isFinite(audio.duration))return;event.preventDefault();
    audio.currentTime=Math.min(audio.duration,Math.max(0,audio.currentTime+step));paint(audio);
  },{signal});
}

export function toggleAudioStage(node){
  const audio=node?.closest?.('.gas-player')?.querySelector('audio')||node?.closest?.('.gallery-audio-stage')?.querySelector('.gas-player audio');
  if(!audio)return Promise.resolve(false);
  if(audio.paused||audio.ended)return audio.play().then(()=>true);
  audio.pause();return Promise.resolve(true);
}
