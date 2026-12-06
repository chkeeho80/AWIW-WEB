// The detail of a song, voice clip or radio episode, drawn as one stage: a wide
// flowing waveform that is also the playback bar, and under it the words (lyrics,
// spoken line or script) beside the settings it was made with. No boxes and no
// panels to fold; the file, collections and cast sit in quiet folds.
// The waveform shows only measured peaks from the registered-file waveform
// endpoint (drawn by gallery-audio-waveforms.js); nothing is inferred here.

const clock=value=>{const s=Number.isFinite(value)&&value>0?value:0;return Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');};

// Lyrics and scripts keep their own lines; a [Verse] or [Chorus] line becomes
// a small section caption instead of a lyric line.
export function audioStageLines(text,esc){
  const lines=String(text||'').replace(/\r\n?/g,'\n').split('\n');
  let html='',gap=false;
  for(const raw of lines){
    const line=raw.trim();
    if(!line){gap=true;continue;}
    const section=line.match(/^\[(.{1,60})\]$/);
    if(section){html+=`<span class="gas-section">${esc(section[1])}</span>`;gap=false;continue;}
    html+=`<span class="gas-line${gap?' is-after-gap':''}">${esc(line)}</span>`;gap=false;
  }
  return html;
}

function numbers(rows,esc){
  const shown=rows.filter(([,value])=>value!==undefined&&value!==null&&String(value).trim()!=='');
  return shown.length?`<dl class="gas-numbers">${shown.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd title="${esc(value)}">${esc(value)}</dd></div>`).join('')}</dl>`:'';
}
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

  const player=`<div class="gas-player" data-asset-media-key="${esc(mediaKey)}" data-audio-kind="${esc(kind)}" data-playing="false" style="--p:0">
   <div class="gas-wave" data-g-stage-seek role="slider" tabindex="0" aria-label="${L('Playback position','재생 위치')}" aria-valuemin="0" aria-valuemax="${Math.round(duration)}" aria-valuenow="0" aria-valuetext="0:00">
    ${available?`<canvas width="2400" height="300" data-audio-waveform="${esc(item.id)}" data-audio-waveform-key="${esc(waveKey)}" data-waveform-state="pending" data-waveform-spacing="30" aria-hidden="true"></canvas>`:''}
    <span class="gas-head" aria-hidden="true"></span>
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
  else if(voice?.text){wordsLabel=L('Spoken line','대사');words=audioStageLines(voice.text,esc);}
  else if(radio&&Array.isArray(radio.lines)&&radio.lines.length){
   const names=new Map((Array.isArray(radio.cast)?radio.cast:[]).map(character=>[character.id,character.name||character.id]));
   wordsLabel=L('Script','대본');
   words=radio.lines.map(line=>`<span class="gas-script"><b>${esc(names.get(line.castId)||line.castId||L('Character','배역'))}</b><span>${esc(line.text||'')}${Number(line.pause)>0?`<small class="gas-pause">${esc(L(`${line.pause}s pause`,`${line.pause}초 쉼`))}</small>`:''}</span></span>`).join('');
  }

  // The settings it was made with.
  const sampleRate=audio.sampleRate?Math.round(audio.sampleRate/100)/10+' kHz':'';
  let style='',settingNumbers='',extra='';
  if(music){
   style=music.style?`<p class="gas-style">${esc(music.style)}</p>`:'';
   settingNumbers=numbers([[L('Model','모델'),music.recipeId||music.checkpoint||music.model],[L('Seed','시드'),music.seed],[L('Length','길이'),duration?clock(duration):''],[L('Sample rate','샘플레이트'),sampleRate]],esc);
  }else if(voice){
   style=voice.instruct||voice.instruction?`<p class="gas-style">${esc(voice.instruct||voice.instruction)}</p>`:'';
   settingNumbers=numbers([[L('Model','모델'),voice.modelId||voice.model],[L('Voice','목소리'),voice.speaker||voice.voice],[L('Language','언어'),voice.language],[L('Seed','시드'),voice.seed]],esc);
  }else if(radio){
   const cast=Array.isArray(radio.cast)?radio.cast:[];
   settingNumbers=numbers([[L('Model','모델'),radio.modelId||radio.model],[L('Language','언어'),radio.language],[L('Cast','배역'),cast.length||''],[L('Seed','시드'),radio.seed]],esc);
   if(cast.length)extra+=fold('cast',L('Cast','배역'),String(cast.length),cast.map(character=>`<div class="gas-cast"><b>${esc(character.name||character.id)}</b>${rows([[L('Voice','목소리'),character.speaker],[L('Direction','연기 지시'),character.instruct]],esc)}</div>`).join(''),esc);
   const background=radio.background;
   if(background)extra+=fold('background',L('Background sound','배경음'),background.filename||background.assetId||'',rows([[L('File','파일'),background.filename||background.assetId],[L('Level','음량'),Number.isFinite(background.volumeDb)?background.volumeDb+' dB':''],[L('Loop','반복'),background.loop?L('Yes','예'):L('No','아니오')]],esc),esc);
  }else{
   settingNumbers=numbers([[L('Title','제목'),audio.title],[L('Artist','아티스트'),audio.artist],[L('Album','앨범'),audio.album],[L('Length','길이'),duration?clock(duration):''],[L('Sample rate','샘플레이트'),sampleRate]],esc);
  }
  const noRecipe=!music&&!voice&&!radio&&d?`<p class="gas-note">${L('No generation settings are saved in this file. You can still listen, organize and send it.','이 파일에는 저장된 생성 설정이 없어요. 듣고, 정리하고, 다른 곳으로 보낼 수는 있어요.')}</p>`:'';
  const file=d?fold('file',L('File · path','파일 · 경로'),d.file,rows([[L('Format','포맷'),String(d.format||'').toUpperCase()],[L('Size','크기'),bytes(d.size)],[L('Sample rate','샘플레이트'),audio.sampleRate?Number(audio.sampleRate).toLocaleString()+' Hz':''],[L('Channels','채널'),audio.channels],[L('Folder','폴더'),d.sourceName],[L('Modified','수정'),d.modified?date(d.modified):''],[L('Full path','전체 경로'),d.path,true]],esc),esc):'';
  const collectionFold=d&&collections?fold('collections',L('Collections','컬렉션'),String((d.collections||[]).length||''),collections,esc):'';

  const reading=`<div class="gas-reading">
   ${style?`<div class="gas-caption">${esc(music?L('Musical style','음악 스타일'):L('Direction','연기 지시'))}</div>${style}`:''}
   ${settingNumbers}
   ${noRecipe}
   <div class="gas-folds">${extra}${file}${collectionFold}</div>
  </div>`;
  const body=words?`<div class="gas-words"><div class="gas-caption">${esc(wordsLabel)}</div><div class="gas-text">${words}</div></div>${reading}`:`<div class="gas-words is-empty"></div>${reading}`;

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
   <div class="gas-body${loading&&!d?' is-loading':''}">${body}</div>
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
