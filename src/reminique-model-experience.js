import { rememberedDirection } from '../shared/voice-direction.js';
import { expressionFields, expressionLabel } from '../shared/reminique-expression-fields.js';
// Only the local history panel reads these summaries. No per-work links,
// prompts, paths or private experience counts go into provider requests.
export function renderModelExperience(data,L,esc) {
  const topics = {
    place:L('장소','Place'),object:L('사물·재질','Objects and materials'),time:L('시간대','Time of day'),
    weather:L('날씨','Weather'),style:L('표현 방식','Visual style'),subject:L('인물·행동','Subject and action'),
    detail:L('세부 표현','Details'),instrument:L('악기','Instruments'),delivery:L('낭독 표현','Vocal delivery'),
    sfxSource:L('효과음 종류','Sound source'),sfxLength:L('효과음 길이','Effect duration'),sfxSignal:L('효과음 신호','Effect signal'),
    sfxDistance:L('거리 표현','Distance description'),sfxIntensity:L('소리 세기 표현','Intensity description'),
    sfxIsolation:L('음악·대사 제외 지시','No music or speech'),
    voiceText:L('낭독 원문','Spoken text'),voiceSpeaker:L('목소리 선택','Speaker'),voiceLanguage:L('낭독 언어','Speech language'),
    voicePace:L('말하기 속도 지시','Pace direction'),voiceTone:L('말투 지시','Tone direction'),
    voiceRequest:L('낭독 설정 전달','Speech settings'),voiceLength:L('녹음 길이','Recording length'),voiceSignal:L('오디오 신호','Audio signal'),
    tempo:L('음악 빠르기','Music tempo'),musicLength:L('곡 길이','Track length'),musicLimit:L('곡 길이 상한','Track time limit'),
    musicVocals:L('음악 가사·보컬','Lyrics and vocals'),musicGenre:L('음악 장르','Music genre'),
    direction:L('영상 방향','Video orientation'),duration:L('영상 길이','Video duration'),sound:L('영상 소리','Video audio'),
    imageShape:L('화면 비율','Framing'),photoTemperature:L('색온도','Temperature'),
    photoContrast:L('명암 대비','Contrast'),photoSaturation:L('채도','Saturation'),
  };
  const trends = {
    learning:L('관찰 중','Observing'),consistent:L('꾸준히 일치','Consistent'),
    mixed:L('때마다 달라요','Mixed'),check:L('확인 필요','Check closely'),
  };
  const labels = {
    match:L('일치','Matched'),different:L('다름','Different'),
    missing:L('빠짐','Omitted'),uncertain:L('판단 보류','Unclear'),
  };
  const reviews = data.assessment || [];
  function writerSettings(){
    if(!data.writerMode)return '';
    const modes=[
      ['auto',L('레미니크 자동','Reminique automatic'),
        L('구독 AI를 먼저 써요. 로컬에서 더 꾸준히 맞춘 조건이면 로컬에 맡겨요. 다른 구독 AI는 먼저 물어봐요.',
          'Uses the app order unless local drafts have stronger evidence for these targets. Asks before switching subscriptions.')],
      ['device',L('이 기기에서만','On this device'),
        L('로컬 AI가 없으면 원문을 쓸지 물어봐요.',
          'Local AI only. If unavailable, choose whether to use the original text.')],
      ['ask',L('매번 선택','Choose each time'),
        L('로컬 AI, 구독 AI, 원문 사용 중에서 골라요.',
          'Before sending, choose an available writer or use your original text.')],
      ['app',L('앱 기본 순서','App order'),
        L('기록과 관계없이 구독 AI, 로컬 AI 순으로 써요.',
          'Uses the first connected subscription, then local AI, regardless of history.')],
    ];
    const active=modes.find(([id])=>id===data.writerMode);
    if(!active)return '';
    return `<details class="rms-writer"><summary>${L('초안 맡기기','Draft writer')}<b>${active[1]}</b></summary>
      <p>${L('홈의 모든 창작 종류와 첫 그림에 적용돼요. 기록을 꺼도 선택한 방식은 유지돼요.',
        'Applies to all Home creations and First picture. The setting stays in effect when tracking is off.')}</p>
      ${modes.map(([id,name,note])=>`<button type="button" data-writer="${id}" aria-pressed="${id===active[0]}">
        <strong>${name}</strong><small>${note}</small></button>`).join('')}
      <p>${L('구독 AI는 요청과 허용된 참고 내용을 해당 서비스에 보내요. 자동으로 고를 때는 그림·영상·음악·음성·효과음을 구분하고, 같은 조건을 사흘 이상 확인한 기록만 써요.',
        'Subscription services receive your request and allowed references. Automatic comparisons require three days of checks per target. Images, video, music, speech and sound effects are assessed separately.')}</p>
    </details>`;
  }
  const resting = (actor,topic)=>reviews.some(row=>row.stage==='draft' && row.actor===actor && row.topic===topic && row.resting);
  function sample(title,values,compare) {
    const known = values.match+values.miss;
    const count = known ? L(`${known}건 중 ${values.match}건 일치`,`${values.match} of ${known} matched`) : '';
    const unclear = values.uncertain ? L(`${values.uncertain}건 보류`,`${values.uncertain} unclear`) : '';
    const rate = compare ? `<small>${L('일평균','Daily average')} ${values.rate}%</small>` : '';
    return `<div class="rms-sample"><span>${esc(title)}</span><span>${[count,unclear].filter(Boolean).join(' · ')||L('기록 없음','No records')}${rate}</span></div>`;
  }
  function manualEdits(){
    const edits=data.manualEdits||[],outcomes=data.editOutcomes||[];
    const patterns=data.usePatterns||[],directions=data.expressionPatterns||[];
    if(!edits.length&&!outcomes.length&&!patterns.length&&!directions.length)return '';
    const media={image:L('그림','Picture'),video:L('영상','Video'),music:L('음악','Music'),sfx:L('효과음','Sound effect'),voice:L('음성','Voice')};
    const scenes={general:L('일반','General'),scenery:L('풍경','Scenery'),people:L('인물','People'),
      peopleDance:L('인물 · 춤','People · Dance'),peopleDialogue:L('인물 · 대화','People · Conversation')};
    const genres={horror:L('공포','Horror'),thriller:L('스릴러','Thriller'),romance:L('로맨스','Romance'),comedy:L('코미디','Comedy'),
      fantasy:L('판타지','Fantasy'),sciFi:'SF',documentary:L('다큐멘터리','Documentary'),jazz:L('재즈','Jazz'),'lo-fi':L('로파이','Lo-fi'),
      'hip hop':L('힙합','Hip hop'),ballad:L('발라드','Ballad'),rock:L('록','Rock'),classical:L('클래식','Classical'),
      ambient:L('앰비언트','Ambient'),electronic:L('전자 음악','Electronic'),pop:L('팝','Pop')};
    function value(row){
      if(row.singleWork){
        const detail=row.workValue===undefined?'':value({...row,singleWork:false,value:row.workValue})+' · ';
        return detail+L('한 작품에서만','Single work');
      }
      if(row.value===undefined)return L('관찰 중','Observing');
      if(row.field==='seconds')return row.value+L('초',' s');
      if(row.field==='bpm')return row.value+' BPM';
      if(row.field==='generateAudio')return row.value?L('소리 포함','Sound on'):L('무음','Silent');
      if(row.field==='shape')return {landscape:L('가로','Landscape'),portrait:L('세로','Portrait'),square:L('정사각','Square')}[row.value];
      if(row.field==='voice'){const words=rememberedDirection(row.value);if(words)return esc(words);}
      return esc(row.value.split('_').map(part=>part[0].toUpperCase()+part.slice(1)).join(' '));
    }
    const label=row=>[media[row.kind],genres[row.genre],['video','image'].includes(row.kind)&&scenes[row.scene],topics[row.topic]].filter(Boolean).join(' · ');
    const order=['shape','bpm','seconds','generateAudio'];
    const seen=new Set();
    const pairs=(data.combinations||[]).filter(row=>{
      const parts=[row.given,row].map(({field,value})=>[field,value]).sort(([a],[b])=>order.indexOf(a)-order.indexOf(b));
      const key=JSON.stringify([row.kind,row.scene,row.genre,parts]);
      if(seen.has(key))return false;
      seen.add(key);
      return true;
    });
    const together=pairs.length?`<details class="rms-assessment rms-pairs"><summary>${L('함께 고른 설정','Settings chosen together')}</summary>
      <p>${L('같은 장면이나 곡에서 직접 고른 조합이에요. 하나를 지정하면 나머지를 제안할 때 참고해요.',
        'These settings were chosen together in a scene or song. Pick one to guide suggestions for the other.')}</p>
      ${pairs.map(row=>`<div class="rms-sample"><span>${label({...row,topic:undefined})}</span>
        <span>${[row.given,row].sort((a,b)=>order.indexOf(a.field)-order.indexOf(b.field)).map(value).join(' · ')}<small>${L('함께 고른 날 '+row.hits+'일','Together on '+row.hits+' days')}</small></span></div>`).join('')}</details>`:'';
    function outcome(row){
      const count=(n,ko,en)=>n?L(ko+' '+n+'건',en+' '+n):'';
      const line=(name,counts)=>counts.some(Boolean)?`<div class="rms-sample"><span>${name}</span><span>${counts.filter(Boolean).join(' · ')}</span></div>`:'';
      const paused=row.paused&&data.active&&edits.some(item=>item.kind===row.kind&&item.scene===row.scene&&item.genre===row.genre&&item.field===row.field&&item.value===row.value);
      const composer=row.composer||{},director=row.director||{},r=row.results;
      const after=r?`<small>${L('결과 확인 후','After creation')}</small>
        ${line(L('설정 확인','Setting check'),[count(r.match,'일치','Matched'),count(r.different,'차이','Different'),count(r.uncertain,'보류','Unclear')])}
        ${line(L('결과 사용','Result use'),[count(r.picked,'후보에서 선택','Picked'),count(r.reused,'작품에 사용','Used in work')])}
        ${line(L('직접 남긴 의견','Your feedback'),[count(r.again,'잘 맞았어요','Worked well'),count(r.ask,'제안만','Suggest only')])}`:'';

      const home=key=>row[key]-(composer[key]||0)-(director[key]||0);
      return `<section><div class="rms-edit-target"><span>${label(row)}</span><b>${value(row)}</b></div>
        ${line(L('만들기 · 직접 적용','Create · Applied by you'),[count(composer.selected,'유지','Kept'),count(composer.revised,'직접 변경','Edited')])}
        ${line(L('만들기 · 자동 적용','Create · Automatic'),[count(composer.automatic,'자동 저장','Saved automatically'),count(composer.changed,'직접 변경','Edited'),count(composer.kept,'다시 선택','Restored by you')])}
        ${line(L('디렉터 · 직접 적용','Director · Applied by you'),[count(director.selected,'유지','Kept'),count(director.revised,'직접 변경','Edited')])}
        ${line(L('디렉터 · 자동 적용','Director · Automatic'),[count(director.automatic,'자동 저장','Saved automatically'),count(director.changed,'직접 변경','Edited'),count(director.kept,'다시 선택','Restored by you')])}
        ${line(L('바로 제작','Quick creation'),[count(home('automatic'),'자동 적용','Applied automatically')])}
        ${line(L('자동 적용 확인 후','After preview'),[count(home('kept'),'유지','Kept'),count(home('changed'),'변경','Changed')])}
        ${line(L('제안 선택 후','After selection'),[count(home('selected'),'유지','Kept'),count(home('revised'),'변경','Changed')])}
        ${line(L('제안 미선택','Option skipped'),[row.skipped&&L(row.skipped+'건',String(row.skipped))])}
        ${after}
        ${paused?`<small>${L('여러 날에 걸쳐 바꾼 값이라 다시 고르기 전까지는 선택지로만 보여요.','Changed on multiple days. Offered as an option until you choose it again.')}</small>`:''}</section>`;
    }
    const review=outcomes.length?`<details class="rms-assessment rms-edit-outcomes">
      <summary>${L('레미니크 제안 이후','After Reminique suggestions')}</summary>
      <p>${L('지난 90일간 저장한 설정을 제안값별로 모았어요. 만들기와 디렉터에서 적용한 값을 직접 고쳐 저장하면 같은 기록을 갱신해요. 자동 저장이나 닫은 제안으로 취향을 판단하지 않아요.',
        'Settings saved in the last 90 days, grouped by suggested value. Saving an edit in Create or Director updates that same record. Automatic saves and dismissed suggestions do not count as preferences.')}</p>
      ${outcomes.some(row=>row.results)?`<p>${L('홈과 작품에서 적용한 설정을 저장본과 대조해요. 음성은 낭독기에 전달된 설정과 신호를 확인해요. 후보 선택과 작품에 다시 쓴 횟수는 설정별로 한 결과당 한 번만 세고, 만족 여부는 직접 남긴 의견으로만 확인해요.',
        'Checks compare settings with saved results from Home and your works. Voice checks cover the reader request and audio signal. Picks and reuse count once per result for each setting. Only your feedback tells us how well it worked.')}</p>`:''}
      ${outcomes.map(outcome).join('')}</details>`:'';
    const expression=directions.length?`<details class="rms-assessment rms-expression">
      <summary>${L('색감과 연출','Palette and direction')}</summary>
      <p>${L('최근 30일 동안 다른 작품에 다시 쓴 결과에서 찾았어요. 색감은 이미지나 영상 세 장면에서 확인했어요. 나머지는 요청과 제작 지시에서 일치한 표현이에요. 실제 소리나 감정 표현은 확인하지 않았어요.',
        'Based on works reused in the last 30 days. Color comes from pixels in a picture or three video frames. Other cues matched your request and the final instructions. The resulting performance and emotion are unverified.')}</p>
      ${directions.map(r=>`<section><div class="rms-edit-target"><span>${label(r)} · ${L(...expressionFields[r.field].title)}</span>
        <b>${expressionLabel(r,L(false,true))}</b></div>
        <div class="rms-sample"><span>${r.field==='palette'?L('색감 표본','Sampled color'):L('일치한 지시','Matched instruction')}</span>
        <span>${L('작품 '+r.works+'개 · '+r.days+'일',r.works+' works · '+r.days+' days')}</span></div>
        <small>${L('원본 '+r.sources+'개 · ',r.sources+' sources · ')}${r.picked?L('후보 선택 · ','Picked · '):''}${r.state==='mixed'?L('여러 방향이 섞여 있어요','Mixed directions'):r.state==='suggest'?L('비슷한 작업에서 선택 가능','Optional for similar work'):L('관찰 중','Observing')}</small></section>`).join('')}</details>`:'';
    const usage=patterns.length?`<details class="rms-assessment rms-use-patterns">
      <summary>${L('선택과 재사용에서 찾은 설정','Settings from repeated use')}</summary>
      <p>${L('최근 30일 동안 확인한 결과물을 다른 작품에 쓴 기록이에요. 같은 작품에서 다시 저장해도 한 번만 세요. 여기서 찾은 값은 제안만 하고 직접 고른 설정을 우선해요.',
        'Uses in other works over the last 30 days. Saving the same work again counts once. These are suggestions only. Your choices take priority.')}</p>
      <p>${L('후보로 직접 고른 결과가 있으면 이틀에 걸쳐 서로 다른 원본을 두 작품 이상에 썼을 때 제안해요. 후보 선택이 없으면 사흘과 세 작품을 기준으로 해요.',
        'With a pick, we look for different sources first used on two days across at least two works. Otherwise we look for three days and three works.')}</p>
      ${patterns.map(r=>{
        const reason=r.state==='direct'?L('직접 고른 설정 우선','Your settings take priority'):
          r.state==='mixed'?L('여러 값이 섞여 있어요','Mixed settings'):
          r.state==='suggest'?L('비슷한 작업에 제안','Suggest for similar work'):L('관찰 중','Observing');
        return `<section><div class="rms-edit-target"><span>${label(r)}</span><b>${value(r)}</b></div>
          <div class="rms-sample"><span>${L('원본 '+r.sources+'개',r.sources+' sources')}</span>
          <span>${L('작품 '+r.works+'개 · '+r.days+'일',r.works+' works · '+r.days+' days')}</span></div>
          <small>${r.picked?L('후보 선택도 확인 · ','Also picked · '):''}${reason}</small></section>`;
      }).join('')}</details>`:'';
    if(!edits.length)return expression+usage+review;
    function status(row){
      if(row.state==='ask')return L('결과를 보고 다음엔 제안만 받기로 했어요','Suggest only, as requested after review');
      if(row.state==='paused')return L('여러 번 바꿔서 자동 적용 보류','On hold after changes');
      if(row.state==='dormant')return L('30일간 직접 선택하지 않아 자동 적용 보류','On hold after 30 days without a choice');
      return '';
    }
    return `<details class="rms-assessment rms-edits"><summary>${L('내가 조정한 초안','My draft edits')}</summary>
      <p>${L('최근 90일 중 직접 수정한 마지막 7일을 살펴봐요. 같은 값을 고른 날이 사흘 이어지면 새 설정을 참고해요. 예전에 자주 쓴 값은 이틀 만에 다시 반영될 수 있어요.',
        'We look at the last seven days you edited a setting in the past 90 days. Three matching edit days in a row can set a new preference. A previous preference may return after two.')}</p>
      <p>${L('한 작품에서만 반복한 설정은 그 작품에 남겨요. 디렉터에서는 보드 하나가 한 작품이에요. 두 작품 이상에서 같은 선택이 쌓여야 다른 작품에도 참고해요. 장르가 분명하면 같은 장르끼리만 비교해요.',
        'A setting repeated in one work stays there. Each Director board counts as one work. We look for the same choice in at least two works before using it elsewhere. Recognized genres are kept separate.')}</p>
      ${edits.some(row=>row.scene==='peopleDance'||row.scene==='peopleDialogue')?`<p>${L('춤과 대화 장면에서 고른 설정은 따로 기억해요. 그 장면에서 아직 고르지 않은 항목은 기존 인물 설정을 참고할 수 있어요.',
        'Dance and conversation scenes have separate preferences. For settings you haven’t edited in that scene, existing people preferences can still apply.')}</p>`:''}
      ${edits.map(row=>`<div class="rms-sample"><span>${label(row)}</span><span>${value(row)}
        <small>${L('수정 '+row.days+'일',row.days+' active days')}</small></span></div>
        ${status(row)?`<p>${status(row)}</p>`:''}`).join('')}</details>${together}${expression}${usage}${review}`;
  }
  function draftPairs(){
    const pairs=data.draftPairs||[];
    if(!pairs.length)return '';
    const kinds={image:L('이미지','Image'),video:L('영상','Video'),music:L('음악','Music'),voice:L('음성','Voice'),sfx:L('효과음','Sound effect')};
    function stats(rows){
      const sum=key=>rows.reduce((n,row)=>n+row[key],0);
      const fixed=sum('fixed'),lost=sum('regressed'),missed=sum('unresolved'),kept=sum('kept');
      return {fixed,lost,missed,held:sum('uncertain'),before:kept+lost,after:kept+fixed,total:kept+fixed+missed+lost};
    }
    function score(title,hit,total,added=0){
      return `<div class="rms-pair-line"><span>${title}</span><b>${hit} / ${total}</b></div>
        <div class="rms-pair-track" aria-hidden="true"><span style="flex:${hit-added}"></span><span style="flex:${added}"></span><span style="flex:${total-hit}"></span></div>`;
    }
    const remarks=({lost,missed,held})=>[
      missed&&L('미해결 '+missed+'건',missed+' unresolved'),
      lost&&L('보완 뒤 불일치 '+lost+'건',lost+' lost after repair'),
      held&&L('판단 보류 '+held+'건',held+' unclear'),
    ].filter(Boolean).join(' · ');
    const reminders=(data.cueReminders||[]).filter(({needed,resting,assisted})=>
      (data.active&&(needed||resting))||assisted.match+assisted.miss+assisted.uncertain);
    function comparison(row){
      if(!row)return '';
      const {ordinary,assisted}=row;
      const status=!data.active?'':row.resting?L('추가 강조를 잠시 쉬고 있어요','Extra reminder on hold'):
        row.needed?L('다음 요청에 이 조건이 있으면 한 번 더 짚어 줘요','Will highlight this detail when requested'):'';
      const rates=ordinary.rate!==null&&assisted.rate!==null;
      const tried=assisted.match+assisted.miss+assisted.uncertain;
      return `<div class="rms-cue-history">${status?`<div>${status}</div>`:''}
        ${tried?sample(L('강조 없이','No reminder'),ordinary,rates)+sample(L('강조했을 때','With reminder'),assisted,rates):''}</div>`;
    }
    function breakdown(row,group){
      const reminder=reminders.find(item=>item.actor===group.actor&&item.kind===group.kind&&item.topic===row.topic);
      const counts=stats([row]),{total,before,after,fixed}=counts;
      const change=total?L('일치 ','Matched ')+before+' → '+after+' / '+total:'';
      return `<div class="rms-pair-topic"><div class="rms-pair-line"><span>${topics[row.topic]}</span><span>${change}</span></div>
        <small>${[fixed&&L('보완 '+fixed+'건',fixed+' restored'),remarks(counts)].filter(Boolean).join(' · ')}</small>${comparison(reminder)}</div>`;
    }
    function section(group){
      const counts=stats(group.topics),{total,before,after,fixed,missed}=counts;
      const gap=fixed+missed;
      return `<section><small>${kinds[group.kind]}</small><strong>${esc(group.name)}</strong>
        ${total?score(L('AI 초안 일치','In the draft'),before,total)+
          score(L('보완 뒤 일치','After repair'),after,total,fixed):''}
        ${gap?`<div class="rms-pair-fix">${L('처음에 놓친 '+gap+'건 중 레미니크가 '+fixed+'건 보완',
          'Reminique restored '+fixed+' of '+gap+' initial misses')}</div>`:''}
        ${remarks(counts)?`<small>${remarks(counts)}</small>`:''}
        <details><summary>${reminders.some(row=>row.actor===group.actor&&row.kind===group.kind)?
          L('조건별로 보기 · 강조 기록','By condition · Reminders'):L('조건별로 보기','By condition')}</summary>
          ${group.topics.map(row=>breakdown(row,group)).join('')}</details></section>`;
    }
    const counts=stats(pairs.flatMap(group=>group.topics));
    return `<details class="rms-assessment rms-pairs"><summary>${L('AI 초안과 레미니크의 보완','AI drafts and Reminique repairs')}
      <small>${counts.total?L('비교한 조건 '+counts.total+'건 · 자동 보완 '+counts.fixed+'건',
        counts.total+' conditions compared · '+counts.fixed+' restored'):remarks(counts)}</small></summary>
      <p>${L('저장한 작업에서 같은 조건을 자동 보완 전후로 확인했어요. AI는 초안을 쓸 때 레미니크의 도움을 받았을 수 있어요. 직접 고친 초안과 판단을 보류한 조건은 비교에서 제외해요.',
        'We check each condition before and after repair on saved work. Drafts may include references or reminders. Edited drafts and unclear checks are excluded.')}</p>
      ${reminders.length?`<p>${L('강조 여부를 기록한 초안끼리 보완 전 일치를 비교해요. 요청마다 내용이 달라서 차이가 모두 강조 덕분이라고 볼 수는 없어요.',
        'Reminder counts use initial drafts with known reminder status. Requests vary, so differences may have other causes.')}</p>`:''}
      ${pairs.map(section).join('')}
      <p>${L('숫자는 조건 수예요. 완성한 작품의 품질이나 만족도는 평가하지 않아요.',
        'Counts refer to conditions. They do not measure quality or satisfaction.')}</p></details>`;
  }
  function assessment() {
    if (!reviews.length) return data.active && !data.editOutcomes?.length && !data.cueReminders?.some(row=>row.needed||row.resting||
      row.assisted.match+row.assisted.miss+row.assisted.uncertain) ?
      `<p>${L('레미니크가 조건을 짚어 주거나 모델을 제안한 뒤 작품을 저장하면 그 결과를 여기서 볼 수 있어요.',
        'After a reminder or model suggestion, save your work to see the checks here.')}</p>` : '';
    const fixed = reviews.reduce((total,row)=>total+row.fixed,0);
    const pauses = reviews.filter(row=>row.resting).length;
    const headline = [
      fixed && L(`초안 조건 ${fixed}건 보완`,`${fixed} draft fixes`),
      pauses && L(`${pauses}개 잠시 쉬는 중`,`${pauses} on hold`),
    ].filter(Boolean).join(' · ');
    function entry(row) {
      const draft = row.stage==='draft';
      const {ordinary,assisted} = row;
      const fixes = [
        row.fixed && L(`보완 후 일치 ${row.fixed}건`,`${row.fixed} fixed`),
        row.unresolved && L(`보완 후에도 미확인 ${row.unresolved}건`,`${row.unresolved} still unresolved`),
        row.regressed && L(`보완 후 불일치 ${row.regressed}건`,`${row.regressed} lost matches`),
      ].filter(Boolean).join(' · ');
      const a = draft ? L('따로 강조 안 함','No reminder') : row.name;
      const b = draft ? L('요청에서 강조','With reminder') : row.optionName;
      const compare = ordinary.rate!==null && assisted.rate!==null;
      return `<div class="rms-audit"><span>${topics[row.topic]}</span>
        ${sample(a,ordinary,compare)}${sample(b,assisted,compare)}
        ${fixes?`<div class="rms-fixed">${fixes}</div>`:''}
        ${row.resting?`<div class="rms-resting">${draft?
          L('이 조건의 추가 강조를 잠시 쉬어요. 최종 확인은 계속해요.','Pausing this reminder. Final checks continue.'):
          L('이 모델 조합의 제안을 잠시 쉬어요.','Pausing this model suggestion.')}</div>`:''}</div>`;
    }
    const groups = new Map();
    for (const row of reviews) {
      const key = [row.stage,row.actor,row.option].join('/');
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(row);
    }
    function group(rows) {
      const first=rows[0], draft=first.stage==='draft';
      const title=draft?first.name:first.name+' → '+first.optionName;
      const order=Object.keys(topics);
      rows.sort((a,b)=>order.indexOf(a.topic)-order.indexOf(b.topic));
      return `<section><small>${draft?L('초안','Draft'):L('원래 모델 → 제안 모델','Original → Suggested')}</small>
        <strong>${esc(title)}</strong>${rows.map(entry).join('')}</section>`;
    }
    return `<details class="rms-assessment"><summary>${L('레미니크의 판단 돌아보기','Review Reminique’s help')}
      ${headline?`<small>${headline}</small>`:''}</summary>
      <p>${L('초안은 자동 보완 전의 결과를 비교해요. 모델은 실제로 선택해 그린 원본만 세요. 요청이 서로 달라서 도움의 효과를 단정할 수는 없어요.',
        'Drafts are measured before repair. Model checks use only the image actually made. Different requests cannot prove a benefit.')}</p>
      ${[...groups.values()].sort((a,b)=>a[0].stage.localeCompare(b[0].stage)).map(group).join('')}
      <p>${L('양쪽에 사흘씩 쌓이면 일치율을 비교해요. 판단 보류는 빼고, 기록이 있는 최근 7일까지 하루씩 같은 비중으로 계산해요.',
        'Rates appear after three measured days on each side. The latest seven measured days get equal weight. Unclear results are excluded.')}</p>
      ${pauses?`<p>${L('최근 2주 안에 도움을 준 마지막 사흘 모두 일치한 결과가 없으면 마지막 시도부터 7일간 쉬어요.',
        'A reminder or suggestion rests for seven days after three measured days without a match in two weeks.')}</p>`:''}
    </details>`;
  }
  function comparisons() {
    if (!data.corrections?.length) return '';
    const names = {
      warmer:L('따뜻하게','Warmer'),cooler:L('차갑게','Cooler'),
      strongerContrast:L('대비 높이기','More contrast'),softerContrast:L('대비 낮추기','Less contrast'),
      mutedColor:L('채도 낮추기','Less saturation'),richerColor:L('채도 높이기','More saturation'),
    };
    const count = n => L(n+'장',String(n));
    const line = (text,value)=>`<div class="rms-sample"><span>${text}</span><span>${value}</span></div>`;
    const split = (a,b)=>L('원본 '+count(a)+' · 보정본 '+count(b),'Original '+a+' · Adjusted '+b);
    function group(row) {
      const title = row.targets.map(target=>names[target]).join(' · ');
      const chosen = row.original+row.adjusted;
      const matched = row.matchedOriginal+row.matchedAdjusted;
      const used = row.usedOriginal+row.usedCopy+row.usedBoth;
      return `<section><small>${esc(row.name)}</small><strong>${esc(title)}</strong>
        ${line(L('사본 저장','Copies saved'),count(row.saved))}
        ${line(L('직접 선택','Your choices'),chosen?split(row.original,row.adjusted):L('선택 없음','None'))}
        ${matched?line(L('그중 보정한 조건이 모두 맞을 때','Of these, all adjusted targets matched'),
          split(row.matchedOriginal,row.matchedAdjusted)):''}
        ${used?line(L('작업에 다시 사용','Reused in projects'),[
          row.usedOriginal && L('원본만 '+count(row.usedOriginal),'Original only '+row.usedOriginal),
          row.usedCopy && L('보정본만 '+count(row.usedCopy),'Adjusted only '+row.usedCopy),
          row.usedBoth && L('둘 다 '+row.usedBoth+'쌍','Both '+row.usedBoth),
        ].filter(Boolean).join(' · ')):''}
      </section>`;
    }
    return `<details class="rms-assessment rms-comparisons">
      <summary>${L('보정 후 내 선택','My choices after adjustments')}</summary>
      <p>${L('그림마다 마지막으로 고른 쪽을 한 번만 세요. 여러 조건을 함께 보정했다면 한 묶음으로 봐요.',
        'Only the last choice for each picture counts. Combined adjustments stay together.')}</p>
      ${data.corrections.map(group).join('')}
      <p>${L('사본을 저장한 뒤 만들기 작업에 원본이나 보정본을 입력 또는 참조로 추가하면 한 번씩 세요. 저장이나 재사용만으로 취향을 판단하지 않아요.',
        'Reuse counts each pair once when either version is added as an input or reference after saving a copy. Saving and reuse alone do not imply a preference.')}</p>
    </details>`;
  }
  function measure(item) {
    const keys = Object.keys(labels).filter(key=>item[key]>0);
    const bar = keys.map(key=>`<span class="${key}" style="flex:${item[key]}"></span>`).join('');
    const counts = keys.map(key=>labels[key]+' '+item[key]).join(' · ');
    return `<div class="rms-measure">
      <div>${topics[item.topic]}<span class="${item.trend}">${trends[item.trend]}</span></div>
      <div class="rms-scale" aria-hidden="true">${bar}</div>
      <small>${counts}</small>
    </div>`;
  }
  function stage(id,title) {
    const rows = data.items.filter(row=>row.stage===id);
    if (!rows.length) return '';
    return `<h3>${title}</h3>`+[...new Set(rows.map(item=>item.actor))].map(actor=>{
      const items = rows.filter(item=>item.actor===actor);
      items.sort((a,b)=>Object.keys(topics).indexOf(a.topic)-Object.keys(topics).indexOf(b.topic));
      return `<section><strong>${esc(items[0].name)}</strong>${items.map(measure).join('')}</section>`;
    }).join('');
  }
  const comparisonsByDomain=[data.imageChoices,data.videoChoices,data.musicChoices,data.voiceChoices,data.sfxChoices];
  const hasChoices=comparisonsByDomain.some(c=>c?.total||c?.directed||c?.guided?.total||c?.pairings?.total);
  function directedNote(c){
    return c?.directed?`<p>${L(
      `이번에 원하는 방향을 지정한 ${c.directed}건은 평소 취향을 배우는 데 쓰지 않았어요.`,
      `Excluded ${c.directed} picks with explicit directions from preference learning.`)}</p>`:'';
  }
  function predictionNotes(judgment){
    const shared=judgment?.shared;
    const held=judgment?.contextHeld;
    const conflict=held?`<p>${L(
      `보류한 ${held}건은 비슷한 요청에서 직접 고른 방향과 이번 예상이 달랐어요.`,
      `Held ${held} because the prediction conflicted with your picks on similar requests.`)}</p>`:'';
    const common=shared?.attempts?`<p>${L(
      `여러 대화방의 공통 취향을 참고한 예측 ${shared.attempts}건 중 ${shared.hits}건 일치 · 전체 예측에 포함`,
      `Shared preferences across conversations · ${shared.hits} of ${shared.attempts} correct, included in the total`)}</p>`:'';
    const matches=judgment?.meaningHeld;
    const meaning=matches?`<p>${L(
      `표현은 달라도 뜻이 비슷해 보이는 요청에서 이전 선택과 예상이 달라 ${matches}건을 보류했어요.`,
      `Held ${matches} because earlier picks on requests with similar meaning but different wording disagreed with the prediction.`)}</p>`:'';
    const feedback=judgment?.advice;
    const outcomes=feedback?.total?`<p>${L(
      `뜻을 비교한 ${feedback.total}건 중 보류가 도움이 된 경우는 ${feedback.helped}건, 맞을 예상을 멈춘 경우는 ${feedback.harmed}건이에요. 직접 고른 결과만 반영해요.`,
      `Across ${feedback.total} meaning checks, holding back prevented ${feedback.helped} wrong predictions and withheld ${feedback.harmed} correct ones. Only independent picks count.`)}</p>`:'';
    return conflict+meaning+outcomes+common;
  }
  function playbackPredictions(c,kind){
    if(!c?.total&&!c?.directed)return '';
    const j=c.judgment;
    const audio=kind!=='video';
    const title={sfx:L('레미의 효과음 선택 예측','Remi’s sound effect predictions'),voice:L('레미의 음성 선택 예측','Remi’s voice predictions'),
      music:L('레미의 음악 선택 예측','Remi’s music predictions'),video:L('레미의 영상 선택 예측','Remi’s video predictions')};
    if(!c.total)return `<section><strong>${title[kind]}</strong>${directedNote(c)}</section>`;
    const labels=audio?{
      width:L('좌우 소리 차이','Stereo difference'),attack:L('강해지는 시간','Time to strong sound'),
      balance:L('소리가 집중된 시점','Energy timing'),gaps:L('소리 사이의 틈','Gaps'),
      pitch:L('목소리 높이','Pitch'),intonation:L('억양 변화','Intonation'),pause:L('말 사이의 쉼','Pauses'),
      pulse:L('규칙적인 박동','Regular pulse'),rhythm:L('리듬의 강세','Rhythmic accents'),brightness:L('음색의 밝기','Tonal brightness'),
      dynamics:L('강약 변화','Dynamics'),arc:L('곡의 전개','Energy contour'),duration:L('길이','Duration'),mixed:L('복합','Mixed'),
    }:{motion:L('움직임','Motion'),duration:L('길이','Duration'),sound:L('오디오 트랙','Audio track'),
      color:L('색감','Color'),light:L('밝기와 대비','Lighting'),aspect:L('화면 비율','Aspect ratio'),mixed:L('복합','Mixed')};
    return `<section><strong>${title[kind]}</strong>
      <p>${L(`최근 90일 · 비교 ${c.total}건 · 예측 ${j.attempts}건 중 ${j.hits}건 일치 · 보류 ${j.held}건`,
        `Last 90 days · ${c.total} comparisons · ${j.hits} of ${j.attempts} predictions correct · ${j.held} held`)}</p>
      ${directedNote(c)}
      ${predictionNotes(j)}
      <details class="rms-assessment"><summary>${L('어떤 차이가 있었나요?','What differed between the clips?')}</summary>
        <p>${audio?L('시나비크에서 모든 후보를 가운데 카드에서 음소거 없이 1초 이상 재생하고 직접 고른 경우만 비교해요. 선택 전에 분석을 마친 최근 200건까지 기록하며 순서는 바꾸지 않아요.',
          'Only direct choices after at least one second of unmuted playback per clip on the centre card count. Up to 200 comparisons analysed before selection are kept. Order stays unchanged.'):L('시나비크에서 후보 영상을 모두 재생하고 직접 고른 경우만 비교해요. 선택 전에 분석을 마친 최근 200건까지 기록해요. 추천이나 순서 변경은 없어요.',
          'Only choices made after playing all clips in Synavique count. Up to 200 comparisons completed before selection are kept. Remi does not suggest or reorder clips.')}</p>
        ${j.contexts.map(r=>`<p>${labels[r.group]} · ${L(`후보 ${r.size}개 · 예측 ${r.attempts}건 중 ${r.hits}건 일치 · 보류 ${r.held}건`,
          `${r.size} options · ${r.hits} of ${r.attempts} correct · ${r.held} held`)}</p>`).join('')}
        <p>${kind==='sfx'?L('같은 설명으로 만든 효과음만 비교해요. 좌우 소리와 강약, 소리가 나는 시점과 길이 등을 살펴봐요. 이 차이만으로 고른 이유를 알 수는 없어요.',
          'Only effects with the same description are compared. Stereo differences, dynamics and timing cannot establish why you chose a sound.'):kind==='voice'?L('같은 대사로 등록된 음성만 비교해요. 목소리의 높낮이, 쉬는 구간과 강약 등을 살펴봐요. 이 차이만으로 고른 이유를 알 수는 없어요.',
          'Only recordings with the same script are compared. Pitch, pauses and dynamics cannot establish why you chose a voice.'):kind==='music'?L('곡의 앞, 중간, 끝을 짧게 비교해요. 박동이 불분명하면 빠르기는 비교하지 않아요. 이 차이만으로 곡을 고른 이유를 알 수는 없어요.',
          'Remi samples the start, middle and end. Unclear pulses are left out. These differences cannot establish why you chose a song.'):L('세 구간의 화면 변화와 영상 정보를 비교해요. 오디오 트랙은 유무만 확인해요. 이 차이가 선택한 이유인지는 알 수 없어요.',
          'Remi compares three visual samples and clip properties, including whether an audio track exists. These differences cannot establish why you chose a clip.')}</p>
      </details></section>`;
  }
  function predictions(){
    function pairingResults(p) {
      if(!p)return '';
      return `<details class="rms-assessment"><summary>${L('추천한 조합으로 만든 그림','Pictures from suggested pairings')} · ${p.total}</summary>
        <p>${L('한 장 맡기기에서 비교를 허용한 취향 추천만 세요. 최근 90일, 최대 200장이에요.',
          'Personalized one-picture suggestions with review enabled, up to 200 in the last 90 days.')}</p>
        <p>${L(`대상·장소 비교 · 일치 ${p.match}장 · 다름 ${p.different}장 · 판단 보류 ${p.uncertain}장`,
          `Subject or setting · ${p.match} matched · ${p.different} differed · ${p.uncertain} uncertain`)}</p>
        <p>${L(`다시 고르거나 쓴 그림 ${p.used}장 · 후보에서 선택 ${p.picked}장 · 작품에 사용 ${p.reused}장`,
          `Picked or reused · ${p.used} unique pictures · ${p.picked} picked · ${p.reused} used in projects`)}</p>
        <p>${L(`직접 남긴 의견 · 도움됨 ${p.good}장 · 아쉬움 ${p.poor}장`,
          `Your feedback · ${p.good} helpful · ${p.poor} not helpful`)}</p>
        <p>${L('같은 그림은 항목별로 한 번만 세요. 장면 일치나 재사용으로 만족도를 추측하지 않아요.',
          'Each picture counts once per category. Only your feedback indicates satisfaction.')}</p>
      </details>`;
    }
    const c=data.imageChoices;
    if(!c?.total&&!c?.guided?.total&&!c?.pairings?.total){
      return c?.directed?`<section><strong>${L('레미의 선택 예측','Remi’s choice predictions')}</strong>${directedNote(c)}</section>`:'';
    }
    const line=(label,row)=>row.attempts?`<p>${label} · ${L(
      `${row.attempts}번 중 ${row.hits}번 맞힘 · 같은 비교에서 첫 그림은 ${row.first}번 선택`,
      `${row.hits} of ${row.attempts} correct · first image chosen ${row.first} times on the same trials`)}</p>`:'';
    function reviewResults(r){
      if(!r?.total)return '';
      return `<details class="rms-assessment"><summary>${L('판단을 바꾼 게 도움이 됐을까?','Did the adjustment help?')}</summary>
        <p>${L(`기존 방식과 조정한 방식의 판단이 달랐던 ${r.total}건을 직접 고른 결과와 비교했어요. 적용하지 않고 지켜본 예상도 포함해요.`,
          `Remi compared both forecasts against your independent choices in ${r.total} cases where the two methods differed, including background checks.`)}</p>
        ${r.corrected+r.lost?`<p>${L(`다른 그림을 예상했을 때 · 조정안만 맞힘 ${r.corrected}건 · 기존 방식만 맞힘 ${r.lost}건`,
          `Changed picks · only the adjustment was right ${r.corrected} times · only the original was right ${r.lost} times`)}</p>`:''}
        ${r.offered+r.missed?`<p>${L(`새로 예상했을 때 · 맞힘 ${r.offered}건 · 빗나감 ${r.missed}건`,
          `New predictions · ${r.offered} correct · ${r.missed} missed`)}</p>`:''}
        ${r.avoided+r.withheld?`<p>${L(`보류했을 때 · 피한 오답 ${r.avoided}건 · 맞힐 수 있었던 선택 ${r.withheld}건`,
          `Holds · ${r.avoided} misses avoided · ${r.withheld} correct picks withheld`)}</p>`:''}
        ${r.resumed?`<p>${L(`보류를 다시 검토해 예상한 ${r.resumed}건 · 맞힘 ${r.matched}건 · 빗나감 ${r.resumed-r.matched}건`,
          `Reconsidered holds · ${r.resumed} predictions · ${r.matched} correct · ${r.resumed-r.matched} missed`)}</p>`:''}
        ${r.reverted?`<p>${L(`기존 판단으로 돌아간 ${r.reverted}건 중 ${r.recovered}건을 맞히고 ${r.prevented}건은 보류해 오답을 피했어요. 조정안이 맞았던 건 ${r.reverted-r.recovered-r.prevented}건이에요.`,
          `Across ${r.reverted} rollbacks, the original prediction was right ${r.recovered} times and holding avoided ${r.prevented} errors. The paused adjustment was right ${r.reverted-r.recovered-r.prevented} times.`)}</p>`:''}
        <p>${L('새로 바꾼 예상이 비슷한 비교에서 사흘 연속 빗나가면 그 조정만 쉬어요. 보류를 풀고 다시 한 예상은 한 번만 틀려도 멈춰요. 어느 쪽이든 이후 서로 다른 사흘에 연속으로 맞아야 다시 써요. 같은 그림이나 한쪽 위치를 반복한 선택만으로는 전환하지 않아요.',
          'Remi pauses an adjustment after three comparable days of misses. A prediction restored from a hold pauses after one miss. Both need three consecutive days of hits to resume. Reused pictures or a fixed button position cannot trigger a switch.')}</p>
      </details>`;
    }
    function hypotheses(h,groups){
      if(!h?.total)return '';
      const causes={
        change:L('취향이 달라졌을 가능성','Possible change in taste'),
        brief:L('잠깐의 관심일 가능성','Possible passing interest'),
        analysis:L('그림을 해석한 기준이 맞지 않았을 가능성','The visual comparison may be unreliable'),
        sparse:L('비슷한 경험이 부족했을 가능성','Possibly too little comparable experience'),
        unknown:L('이유를 판단하기 어려워요','Reason still unclear'),
      };
      const counts=Object.entries(h.supported).filter(([,n])=>n)
        .map(([cause,n])=>`<p>${causes[cause]} · ${L(`${n}건`,`${n} cases`)}</p>`).join('');
      const recent=h.recent.map((row,i)=>{
        const label=row.status==='mixed'?L('근거가 엇갈려요','Mixed evidence'):
          row.status==='pending'?L('확인 중','Checking'):L('근거가 늘었어요','More evidence');
        const evidence=row.cause==='change'?L('이전과 다른 방향의 선택이 이어졌어요.','Later choices followed a new direction.'):
          row.cause==='brief'?L('다시 이전과 비슷하게 골랐어요.','Your choices returned to the earlier pattern.'):
          row.measurement?L('같은 그림을 비교한 두 분석 기록이 서로 다른 방향을 가리켰어요.','Two measurements of the same pictures pointed in different directions.'):
          row.cause==='analysis'?L('선택 전에 계산한 다른 예상이 더 잘 맞는지 살펴봐요.','Remi checks a second estimate made before your choice.'):
          row.cause==='sparse'?L('경험이 쌓인 뒤 같은 방식의 예측이 맞는지 살펴봐요.','Remi checks whether later predictions improve with experience.'):'';
        const next=row.cause==='brief'?L('판단이 어려우면 그 선택 한 건을 빼고 다시 비교해요.','If uncertain, retry without that one choice.'):
          row.cause==='change'?L('판단이 어려우면 선택이 달라진 시점부터 다시 비교해요.','If uncertain, recheck choices since the shift.'):
          row.measurement?L('자산 분석으로 다시 확인해요. 두 예상이 반대일 때는 쉬고, 판단이 부족할 때는 여러 날의 선택과 다른 예측이 같은 그림을 지지하는지 살펴봐요.',
            'Recheck against the asset index. Hold on opposing predictions. If one is inconclusive, look for agreement across several days and another estimate.'):
          row.cause==='analysis'?L('다른 방식의 예상과도 일치해야 추천해요.','Wait for agreement with the other method.'):
          L('근거가 약하면 추천을 쉬면서 사흘간 예상이 계속 맞는지 확인해요.','Wait for three comparable days of correct estimates when evidence is limited.');
        return `<div class="rms-measure"><div>${i===0?L('최근 오답','Latest miss'):L('이전 오답','Earlier miss')} · ${groups[row.group]}<span>${label}</span></div>
          <p>${causes[row.cause]}</p>
          <small>${evidence} ${L(`이후 비슷한 비교 ${row.after}일 · 가설을 뒷받침한 날 ${row.days}일`,
            `${row.after} comparable days since · ${row.days} supporting days`)}</small>
          ${row.status==='supported'?`<p>${L('비슷한 비교에서 적용할 기준','For similar comparisons')} · ${next}</p>`:''}</div>`;
      }).join('');
      return `<details class="rms-assessment"><summary>${L('왜 예상과 달랐을까?','Why did Remi miss?')}</summary>
        <p>${L(`오답 ${h.total}건 · 확인 중 ${h.pending}건 · 근거가 엇갈린 경우 ${h.mixed}건`,
          `${h.total} misses · ${h.pending} pending · ${h.mixed} with mixed evidence`)}</p>
        ${counts}
        <p>${L('직접 고른 비슷한 그림을 이후 최대 7일치까지 대조해요. 그림 해석이 달라져도 취향 변화처럼 보일 수 있어요. 취향에 관한 가설은 이후 비슷한 선택이 3일 이상 쌓여야 추천에 참고해요. 새 선택이나 기억 제외에 따라 다시 판단해요.',
          'Remi checks up to seven later days of independent choices. Image interpretation can look like a change in taste. Taste adjustments require at least three comparable days after a miss. New choices and exclusions can change the result.')}</p>
        ${recent}
      </details>`;
    }
    function decisions(judgment){
      if(!judgment)return '';
      const {attempts,held,contexts}=judgment;
      if(!contexts.length)return '<p>'+L('다음 비교부터 레미가 예측하거나 보류한 결과를 따로 기록해요.',
        'Starting with the next comparison, Remi tracks its own predictions and holds separately.')+'</p>';
      const groups={content:L('그림 내용','Image content'),color:L('색감 차이','Color'),light:L('밝기·대비 차이','Light and contrast'),
        aspect:L('화면 비율 차이','Aspect ratio'),mixed:L('차이가 작거나 복합적','Subtle or mixed differences')};
      const reasons={
        meaning:L('다른 표현으로 요청했을 때의 선택과 달라 보류','Held · different choices on a rephrased request'),
        context:L('비슷한 요청에서 고른 방향과 달라 보류','Held · different choices on similar requests'),
        shared:L('여러 대화방에서 반복한 선택을 참고','Based on repeated choices across conversations'),
        review:L('예측을 신뢰할 근거가 부족해 추천을 쉬고 다시 확인 중','Held · checking again before recommending'),
        preference:L('비슷한 차이가 있는 그림에서 고른 방향을 참고','Based on your choices between pictures with similar differences'),
        uncertain:L('관련 선택이 적거나 최근 선택이 엇갈려 보류','Held · limited evidence or conflicting recent choices'),
        none:L('두 방식 모두 예측하지 못해 보류','Held · neither method made a pick'),
        learning:L('비슷한 선택이 더 필요해 보류','Held · waiting for more comparable choices'),
        paused:L('지난 선택을 잠시 내려두고 새 선택을 기다리는 중','Held · waiting for fresh choices'),
        shifting:L('최근 선택이 이전 흐름과 달라 보류','Held · recent choices differed from the previous pattern'),
        weak:L('같은 자리만 고르거나 무작위로 고를 때보다 뚜렷하게 낫지 않아 보류','Held · no clear advantage over always picking the same position or choosing at random'),
        close:L('두 방식의 성적이 비슷해 보류','Held · the two methods performed similarly'),
        agree:L('두 방식의 예측이 일치','Both methods agreed'),
        learned:L('학습 모델을 따름','Used the learned model'),
        similar:L('비슷한 그림을 참고','Used similar examples'),
      };
      const levels={supported:L('여러 날 검증된 예측','Consistent track record'),
        limited:L('아직 확신이 낮은 예측','Limited evidence'),
        review:L('추천을 쉬며 다시 확인한 예상','Checked without recommending')};
      const checks=Object.entries(levels).map(([key,label])=>{
        const result=judgment.calibration?.[key];
        return result?`<p>${label} · ${L(`${result.attempts}번 중 ${result.hits}번 일치`,`${result.hits} of ${result.attempts} matched`)}</p>`:'';
      }).join('');
      const groupsHtml=contexts.map(row=>{
        const result=row.correct===null?'':row.correct?L(' · 맞힘',' · correct'):L(' · 빗나감',' · missed');
        const tally=row.attempts===0?L(`모두 보류 · ${row.held}번`,`All held · ${row.held}`):L(`예측 ${row.attempts}번 중 ${row.hits}번 맞힘 · 보류 ${row.held}번`,
          `${row.hits} of ${row.attempts} correct · ${row.held} held`);
        const days=row.days?L(`비교한 날 ${row.days}일`,`${row.days} active day${row.days===1?'':'s'}`):'';
        return `<div class="rms-measure"><div>${groups[row.group]} · ${L(`그림 ${row.size}장`,`${row.size} images`)}<span>${days}</span></div>
          <p>${tally}</p>
          <p>${L('최근','Latest')} · ${reasons[row.decision]}${result}</p></div>`;
      }).join('');
      return `${line(L('레미의 판단','Remi’s decision'),judgment)}
        <p>${L(`예측 ${attempts}번 · 판단 보류 ${held}번`,`${attempts} predictions · ${held} held`)}</p>
        ${predictionNotes(judgment)}
        <details class="rms-assessment"><summary>${L('상황별 판단 기록','Decisions by comparison type')}</summary>
          <p>${L('그림 내용은 비슷한 선택끼리 따로 배워요. 내용 분석이 없을 땐 색감·밝기·비율 차이별로 예측을 비교해요.',
            'Similar visual choices are learned separately. Without content analysis, predictions are compared by color, lighting and aspect ratio.')}</p>
          ${checks?`<div class="rms-measure"><div>${L('예측 당시의 신뢰도','Confidence at prediction time')}</div>
            ${checks}
            <p>${L('비슷한 그림을 비교한 날 중 최근 8일을 살펴봐요. 신뢰도를 판단할 때 같은 날의 선택은 하루치로 반영해요. 추천을 쉬는 동안의 예상은 위 적중 기록에서 제외해요.',
              'Remi weighs each of the last eight comparable days equally. Checks during a pause stay separate from the prediction totals above.')}</p></div>`:''}
          ${groupsHtml}
          <p>${L('그림의 차이는 비교 기준이에요. 선택한 이유를 단정하지 않아요.','These differences describe the images. Your reasons for choosing them may vary.')}</p>
        </details>
        ${hypotheses(c.hypotheses,groups)}`;
    }
    return `<section><strong>${L('레미의 선택 예측','Remi’s choice predictions')}</strong>
      <p>${L('시나비크에서 그림을 직접 고르면 색감·밝기·대비·비율을 참고해 다음 선택을 예상해요. 표시 순서는 그대로예요.',
        'When you pick an image in Synavique, Remi uses color, brightness, contrast and shape to predict your next pick. Display order stays the same.')}</p>
      <p>${L(`최근 90일 · 비교 ${c.total}건 · 최대 200건`,`Last 90 days · ${c.total} comparisons · up to 200`)}</p>
      ${c.withFeatures?`<p>${L(`그림 내용까지 분석한 비교 ${c.withFeatures}건 · 서로 비슷한 차이를 보인 그림끼리 선택의 변화를 살펴봐요.`,
        `Image content available for ${c.withFeatures} comparisons. Remi tracks changes among pictures with similar differences.`)}</p>`:''}
      ${c.guided?.total?`<p>${L(
        `추천을 펼친 뒤 고른 ${c.guided.total}번 중 ${c.guided.chosen}번은 추천과 같았어요. 이 선택들은 위 비교 건수와 예측 학습·적중률에서 제외해요.`,
        `You chose Remi’s pick ${c.guided.chosen} of ${c.guided.total} times after opening a suggestion. These picks are excluded from the comparison count, training and prediction accuracy.`)}</p>`:''}
      ${pairingResults(c.pairings)}
      ${directedNote(c)}
      ${decisions(c.judgment)}
      ${reviewResults(c.review)}
      ${line(L('학습 모델','Learned model'),c.learned)}
      ${line(L('비슷한 그림','Similar examples'),c.similar)}
      <p>${L('예측을 보류한 비교는 적중 횟수와 시도 횟수에서 빼요.','Only actual predictions count toward hits and attempts.')}</p>
    </section>`;
  }
  const pause = data.active ? '' : !data.enabled ? L('AI별 기록을 멈췄어요.','AI tracking is paused.') :
    !data.recording ? L('전체 자동 기록이 꺼져 있어요.','Auto-recording is off.') :
      L('지금은 기록하지 않아요. 앱 AI 자동 참고 설정을 확인해 주세요.','Tracking is inactive. Check automatic references.');
  return `<div class="rms-models">
    ${writerSettings()}
    ${comparisonsByDomain.some(c=>c?.total)?`<p>${L(
      '같은 방에서도 다른 제작 용도나 겹치지 않는 참고 자산 묶음이 반복되면 후보 선택을 따로 배워요. “새 프로젝트로 넘어가자” 또는 “이전 작업으로 돌아가자”라고 직접 알려줘도 돼요.',
      'Remi learns choices separately when another creative purpose or a separate set of reference assets recurs in the same conversation. You can also say “Start a new project” or “Resume the previous project”.')}</p>`:''}
    ${predictions()}
    ${playbackPredictions(data.videoChoices,'video')}
    ${playbackPredictions(data.musicChoices,'music')}
    ${playbackPredictions(data.voiceChoices,'voice')}
    ${playbackPredictions(data.sfxChoices,'sfx')}
    ${pause?`<p class="rms-paused">${pause}</p>`:''}
    <p>${L('최근 90일 동안 홈과 첫 그림에서 저장한 결과예요. 초안은 자동 보완 전, 그림은 보정 전 원본을 살펴봐요.',
      'Saved from Home and First picture in the last 90 days. Drafts are checked before repair and images before edits.')}</p>
    <p>${L('만들기에서 직접 바꿔 저장한 구도, 영상 길이와 소리, 연주곡 길이, BPM, 음성 연출도 참고해요. 디렉터의 독립된 이미지·영상 카드에서 고른 화면 방향과 영상 한 컷의 길이도 함께 참고해요. 영상 편집에서는 직접 고른 캔버스 비율만 기억해요.',
      'We also remember framing, clip length and sound, instrumental length, BPM and voice directions you change and save in Create. Standalone Director cards share framing and clip length with Create. In Video Edit we remember only canvas shapes you choose.')}</p>
    ${manualEdits()}
    ${draftPairs()}
    ${assessment()}
    ${comparisons()}
    ${stage('draft',L('요청을 문장으로 옮길 때','Writing the prompt'))}
    ${data.active && data.items.some(row=>row.stage==='draft' && row.trend==='check' && !resting(row.actor,row.topic))?
      `<p>${L('다음에 같은 AI가 초안을 쓸 때 이번에도 필요한 조건이라면 한 번 더 짚어줘요.',
        'When this writer is used again, relevant checks get an extra reminder in the same request.')}</p>`:''}
    ${stage('sfx',L('저장한 효과음 확인','Saved sound effects'))}
    ${data.items.some(row=>row.stage==='sfx')?`<p>${L('길이와 오디오 신호를 확인해요. 소리의 종류·거리·세기는 초안의 표현만 비교해요.',
      'We check file duration and signal. Sound sources, distance and intensity are compared only in the draft.')}</p>`:''}
    ${stage('voice',L('낭독 요청과 저장한 음성 확인','Speech requests and saved audio'))}
    ${data.items.some(row=>row.stage==='voice')?`<p>${L('낭독기에 전달한 설정과 저장된 파일의 길이·오디오 신호를 확인해요. 실제 발음이나 말투는 듣고 판단해 주세요.',
      'Checks the submitted settings, file duration and audio signal. Listen to judge the pronunciation and delivery.')}</p>`:''}
    ${stage('music',L('저장한 음악과 생성 설정 비교','Saved music and generation settings'))}
    ${data.items.some(row=>row.stage==='music')?`<p>${L('YuE2는 길이 상한, ACE-Step은 목표 길이와 비교해요. 박동은 규칙적인 구간에서 추정해요. 장르·가창·음질은 평가하지 않아요.',
      'YuE2 uses a time limit, ACE-Step a target length. Pulse is estimated from regular sections. Genre, vocals and sound quality are not rated.')}</p>`:''}
    ${stage('video',L('저장한 영상과 생성 설정 비교','Saved video and generation settings'))}
    ${data.items.some(row=>row.stage==='video')?`<p>${L('확정한 화면 방향과 프레임 수에 맞는 길이, 오디오 트랙 유무를 비교해요. 장면이나 음질은 평가하지 않아요.',
      'Checks orientation, duration at the submitted frame rate and audio track presence. It does not judge the scene or sound quality.')}</p>`:''}
    ${stage('render',L('그림에 색을 표현할 때','Rendering the image'))}
    ${data.active && data.items.some(row=>row.stage==='render' && row.trend==='check')?
      `<p>${L('‘한 가지 제안’을 켜면 이런 조건에 꾸준히 맞았던 다른 설치 모델이 있을 때 선택할 수 있어요.',
        'With “Suggest one idea” on, you may be offered another installed model with a consistent record for those targets.')}</p>`:''}
    ${data.items.length?`<p>${L('판단이 어려운 결과는 빼고, 사흘 이상 기록이 쌓이면 경향을 보여줘요. 항목마다 기록이 있는 최근 7일을 하루씩 비교해요.',
      'Trends use up to seven days with clear evidence, starting at three days. Unclear results are left out.')}</p>
    <p>${L('그림은 화면 전체의 색을 측정해요. 작품의 완성도나 내 만족도를 뜻하지 않아요. 구독 AI는 서비스별로 모아요.',
      'Whole-image color measurements do not rate quality or satisfaction. Subscription results are grouped by provider.')}</p>`:
    data.draftPairs?.length||data.manualEdits?.length||data.editOutcomes?.length||data.usePatterns?.length||data.expressionPatterns?.length||hasChoices?'':`<p>${data.hasRecords?L('현재 표시할 수 있는 항목이 없어요.','No visible checks right now.'):
      L('아직 기록이 없어요. 홈에서 “따뜻한 색감의 세로 포스터”처럼 요청해 보세요.','No checks yet. Try “a vertical poster with warm colors” in Home.')}</p>`}
    ${data.hasRecords?`<button type="button" data-log="forget">${L('AI별 기록 지우기','Clear AI history')}</button>`:''}
  </div>`;
}
