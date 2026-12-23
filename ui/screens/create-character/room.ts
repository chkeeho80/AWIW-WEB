import {html,nothing} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {live} from 'lit/directives/live.js';
import {ROOM_STOPS,ROOM_ROLES,roomPlace,rr} from '../../../shared/character-camera.js';
import {ss,st} from '../../../shared/character-words.js';
import {vv,LIMIT} from '../../../shared/character-auditions.js';
import {characterReferencePrompt} from '../../../shared/character-studio-state.js';
import type {CharacterSession as Session,Picture} from '../../data/create-character.ts';
import {sizeControl,loraButton} from './settings.ts';
import type {LoraPicker} from '../../parts/create/lora-picker.ts';
import {scene,raw} from './appearance.ts';

const voiceUrl=(d:Session['draft'])=>'/api/canvas/voices/'+encodeURIComponent(d.id)+'?v='+encodeURIComponent(d.voice!.savedAt);
function findVoice(s:Session){
  const d=s.draft;
  s.setRole('portrait');
  return s.run(()=>s.voice.open(d.id,d.voice?.text||''));
}
function removeVoice(s:Session){
  if(confirm(s.p.tr('voiceRemoveAsk')))void s.run(()=>s.removeVoice());
}
function voice(s:Session){
  const {draft:d}=s,v=s.voice,a=v.state,hasVoice=!!d.voice?.savedAt;
  if(!v.isOpen(d.id))return html`<h3>${rr('voice')}</h3>${hasVoice?html`<p>${d.voice?.text}</p>
    <button data-cr-play aria-label=${rr('play')}>▷ ${rr('play')}</button>
    <audio data-cr-voice preload="none" src=${voiceUrl(d)}></audio>
    <button ?disabled=${s.blocked} @click=${()=>removeVoice(s)}>${vv('remove')}</button>`:html`<p>${rr('voiceNone')}</p>`}
    <button ?disabled=${s.blocked} @click=${()=>findVoice(s)}>${vv(hasVoice?'again':'find')}</button>`;
  const trial=s.trial;
  const help=!trial?vv('lineHelp'):v.running()?progress(trial):a.chosen>=0?vv('listenHelp'):
    trial.status==='canceled'?vv('stopped'):trial.error||vv('failed');
  return html`<aside class="finder"><small>${vv('kicker')}</small><h2>${vv('title')}</h2><p>${help}</p>
    ${trial?nothing:html`<textarea maxlength=${LIMIT} placeholder=${vv('linePlaceholder')} .value=${live(a.line)} ?disabled=${!!trial||!!a.phase}
      @keydown=${(e:KeyboardEvent)=>{
        if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
          e.preventDefault();if(!s.blocked&&d.name.trim()&&a.line.trim())void v.start();
        }
      }}
      @input=${(e:Event)=>{a.line=(e.target as HTMLTextAreaElement).value;s.redraw()}}></textarea>`}
    ${a.error?html`<p role="alert">${a.error}</p>`:nothing}
    ${a.phase?html`<p>${vv(a.phase)}</p>`:nothing}
    ${!d.name.trim()?html`<p>${vv('needName')}</p>`:nothing}
    ${trial?.candidates.map((row,i)=>html`<button class="audition" title=${row.error||''} data-playing=${a.playing===i} ?disabled=${row.status!=='complete'} aria-pressed=${a.chosen===i}
      @click=${()=>v.listen(i)}><span>${trial.line||a.line}</span>${wave()}${a.playing===i?'Ⅱ':'▷'} ${row.label||i+1} ${row.status==='complete'?row.note||'':vv(row.status==='running'?'rowMaking':row.status==='failed'?'rowFailed':row.status==='canceled'?'rowStopped':'rowWaiting')}</button>`)}
    <button @click=${v.close}>× ${vv('close')}</button></aside>`
}
function wave(){
  return html`<span class="wave" aria-hidden="true">${Array.from({length:36},(_,i)=>
    html`<i style=${'height:'+Math.round(5+19*Math.abs(Math.sin(i*.55)*Math.cos(i*.17+1)))+'px;animation-delay:-'+i*57+'ms'}></i>`)}</span>`;
}
function progress(trial:NonNullable<Session['trial']>){
  return vv('making',{number:Math.max(1,1+trial.candidates.findIndex(c=>c.status==='running'))});
}
function auditionActions(s:Session){
  const {draft:d,voice:v,trial}=s,a=v.state;
  if(!trial)return html`<button class="run" ?disabled=${s.blocked||!d.name.trim()||!a.line.trim()} @click=${v.start}>${vv('start')}</button>`;
  if(v.running())return html`<span role="status">${progress(trial)}</span><button ?disabled=${!!trial.cancelRequested} @click=${v.cancel}>${vv('stop')}</button>`;
  return html`<button ?disabled=${s.blocked} @click=${v.dismiss}>${vv('dismiss')}</button>
    <button class="run" ?disabled=${s.blocked||a.chosen<0} @click=${()=>v.keep(!!d.voice?.savedAt,d.name)}>${vv(a.confirm?'replace':'keep')}</button>`
}
export function room(s:Session,preview:(row:Picture)=>void,settings:()=>void){
  const {role,p,cs,draft:d}=s,place=roomPlace(role),other=place.side==='front'?place.stop.back:place.stop.front;
  const {tries,look:shown,row,all,other:previous}=p.roomReview(role);
  const front=shown?.row,score=front&&place.side!=='back'&&p.studioScore(role,front.assetId),making=p.studioMaking();
  const layers=ROOM_ROLES.map(name=>({name,row:name===role?front:d.references[name],...roomPlace(name)}));
  const signature=JSON.stringify([d.id,role,layers.map(x=>x.row?.assetId),d.voice?.savedAt,s.voice.state.open]);
  return keyed(signature,html`<section class="stage room" data-cr-room data-character=${d.id} data-at=${place.at} data-side=${place.side} data-empty="true">
    ${scene}<div class="behind cr-name" aria-hidden="true">${p.named(d)}</div>
    <div class="person" data-cr-body tabindex="0" aria-label=${rr(place.stop.key)+' · '+rr(place.side)}>
      <div class="cs-stage-spot"></div>
      ${layers.map(({at,side,row})=>row?html`<img class="cr-layer" data-at=${at} data-side=${side} data-raw=${raw(row)}
        src=${p.cutUrl(row)} alt="" draggable="false">`:nothing)}
      ${making.has(role)?html`<i class="scan"></i>`:nothing}
    </div>
    <span hidden>${ROOM_ROLES.map(name=>html`<button data-cr-go=${name} @click=${()=>s.setRole(name)}></button>`)}</span>
    ${s.voice.isOpen(d.id)?voice(s):html`<aside class="finder heard">
      ${d.voice?.savedAt?html`<p>${d.voice.text}</p>${wave()}`:nothing}
      ${role==='portrait'&&typeof score==='number'?html`<strong>${score.toFixed(2)}</strong> · ${rr('alike')}`:nothing}</aside>`}
    <p class="hint">${rr('hint')}</p>
    ${other?html`<button class="turn" aria-label=${rr('turn')} @click=${()=>s.setRole(other)}>${rr('front')}<i></i>${rr('back')}</button>`:nothing}
    <nav class="cr-walk" aria-label=${rr('stops')}><small>${rr('kicker')}</small>
      <p>${['gender','age','heritage','bodyType','hairStyle'].map(key=>p.tr('option.'+key+'.'+d.appearance[key])).join(' · ')}</p>
      ${ROOM_STOPS.map(stop=>{
        const name=place.side==='back'&&stop.back?stop.back:stop.front,row=d.references[name];
        const state=making.has(name)?'stateMaking':row?.approved?'stateReady':row?'stateWaiting':'stateEmpty';
        return html`<button data-stop=${name} aria-pressed=${role===name} @click=${()=>s.setRole(name)}>
          ${rr(stop.key)} <span data-state=${state}>${stop.optional&&!row?rr('optional'):state==='stateEmpty'?nothing:rr(state)}</span></button>`
      })}
      <aside class="notes" aria-label=${p.tr('role_'+role)}>
      ${s.voice.isOpen(d.id)?nothing:html`<div class="say">${voice(s)}</div>`}
      ${s.voice.isOpen(d.id)?nothing:html`
        ${front?html`${role!=='portrait'&&typeof score==='number'?html`<p><strong>${score.toFixed(2)}</strong> · ${ss('scoreHelp')}</p>`:
          p.backNotes.has(front.assetId)?html`<p>${ss('scoreHelpBack')} · ${p.backNotes.get(front.assetId)}</p>`:nothing}`:
          html`<p>${rr(place.stop.optional?'emptyBare':'empty')}</p>`}
        ${tries.length>1?html`<div class="strip" role="group" aria-label=${p.tr('triesTitle',{count:tries.length})}>
          ${tries.map(t=>html`<button aria-pressed=${t===shown} title=${'#'+t.number+' · '+(p.tryScores.get(t.row.assetId)?.toFixed(2)??ss('scoreNone'))}
            @click=${()=>{cs.looking={role,assetId:t.row.assetId};s.redraw()}}>
            <img src=${p.thumbUrl(t.row)} alt=${String(t.number)}><small>${t.current?'✓':t.number}</small></button>`)}</div>`:nothing}
        ${previous&&shown?html`<p>${p.tr('tryLooking',{number:shown.number})} · ${p.tr('useTryHelp')}</p>`:nothing}
        ${row||all?html`<button data-create-one ?disabled=${s.blocked||!s.referenceReady} @click=${()=>s.run(()=>p.submitReference(role))}>${row?p.tr('regenerate'):rr('makeOne')}</button>`:nothing}
        <button data-replace ?disabled=${s.blocked||!s.ctx.chooseAsset} @click=${()=>s.run(()=>s.choose())}>${p.tr(row?'replaceImage':'chooseReferenceAsset')}</button>
        <button data-edit-reference ?disabled=${s.blocked||!row||!s.ctx.openImageEdit} @click=${()=>s.run(()=>p.editImage(role))}>${p.tr('reviewEdit')}</button>
        <button ?disabled=${s.blocked} @click=${settings}>${p.tr('reviewSettings')}</button>
        ${front?html`<button data-large @click=${()=>preview(front)}>${p.tr('viewLarger')}</button>`:nothing}
        ${row?.approved?html`<button data-unapprove ?disabled=${s.blocked} @click=${()=>adopt(s,row,false)}>${p.tr('unapprove')}</button>`:nothing}
      `}
      </aside>
    </nav>
  </section>`);
}

export function useView(s:Session,preview:(picture:Picture)=>void){
  const {p,draft:d,cs}=s,row=p.displayRow(d)||p.canonical();
  return html`<section class="stage use"><button class="portrait" @click=${()=>preview(row)}><img src=${raw(row)} alt=${p.named(d)}></button>
    <div class="words"><small>${p.tr('stepVideo')}</small><h2>${p.named(d)}</h2><p>${ss('useHelp')}</p>
    <h3>${p.tr('wearTitle')}</h3><textarea rows="3" maxlength="300" placeholder=${p.tr('wearPlaceholder')} .value=${d.wear||''}
      @change=${(e:Event)=>{const wear=(e.target as HTMLTextAreaElement).value.replace(/[\r\n]+/g,' ').trim();if(wear)d.wear=wear;else delete d.wear;s.save()}}></textarea>
    <p>${p.tr('wearHelp')}</p><h3>${p.tr('voiceTitle')}</h3>
    ${d.voice?.savedAt?html`<audio controls preload="none" src=${voiceUrl(d)}></audio><p>${d.voice.text}</p>
      <button ?disabled=${s.blocked} @click=${()=>removeVoice(s)}>${p.tr('voiceRemove')}</button>`:p.tr('voiceEmpty')}
    <p>${p.tr('voiceHelp')}</p><h3>${p.tr('usedTitle')}</h3>
    ${cs.usedIn.rows===null?p.tr('loading'):cs.usedIn.rows.length?cs.usedIn.rows.map(b=>html`<a href=${'#director/film?board='+encodeURIComponent(b.id)}>${b.name} · ${p.tr('usedCards',{count:b.cards})}</a>`):p.tr('usedNone')}
    </div></section>`;
}
export function roomControls(s:Session,settings:()=>void,picker:LoraPicker){
  const {cs,p}=s;
  if([0,1,4].includes(cs.viewStep??2))return html`<div class="chips">
    <button @click=${()=>{cs.viewStep=2;s.redraw()}}>‹ ${ss('back')}</button></div>`;
  return html`<div class="chips"><span>${p.tr('referenceEngine')}</span>
    <fieldset ?disabled=${s.blocked}>${sizeControl(s)}${loraButton(s,picker)}</fieldset>
    <span class="space"></span><button data-more @click=${settings}>${ss('more')}</button></div>`;
}
export function roomMenu(s:Session,preview:(row:Picture)=>void){
  const change=(event:Event,index:number)=>{
    (event.currentTarget as HTMLElement).closest('dialog')?.close();
    s.cs.viewStep=index;s.voice.close();s.redraw();
  };
  return html`<nav class="menu">
    <button data-original @click=${(e:Event)=>change(e,0)}>${ss('firstLook')}</button>
    <button data-candidates @click=${(e:Event)=>change(e,1)}>${ss('faceCandidates')}</button>
    <button @click=${()=>preview(s.p.canonical())}>${s.p.tr('viewSourceFace')}</button>
    <button data-video @click=${(e:Event)=>change(e,4)}>${s.p.tr('stepVideo')} ›</button></nav>`;
}
export function referenceInput(s:Session){
  const {draft:d,role,p,cs}=s;
  return html`<textarea class="line" rows="1" maxlength="8000" aria-label=${st('promptLabel',{view:p.tr('role_'+role)})} ?disabled=${s.blocked}
    .value=${live(characterReferencePrompt(d,role,{added:cs.referenceDefaults}))}
    @input=${(e:Event)=>{d.referencePrompts[role]=(e.target as HTMLTextAreaElement).value;s.save()}}></textarea>`
}
function adopt(s:Session,row:Picture,approved=true){
  void s.run(()=>{
    if(s.p.adoptTry(s.draft,s.role,row.assetId,approved))s.cs.looking={role:'',assetId:''};
  });
}
function batchActions(s:Session){
  const {cs,p}=s,queue=cs.referenceQueue,plan=queue.getStatus();
  if(!plan||plan.characterId!==s.draft.id)return nothing;
  const running=queue.isRunning(),done=plan.roles.filter(r=>r.phase==='complete').length;
  const failed=plan.roles.filter(r=>r.phase==='failed').length;
  return html`<span role="status" title=${p.ex('batchHelp')}>${p.ex('batchProgress',{done,total:plan.roles.length})} · ${p.ex('batch_'+plan.phase)}</span>
    ${running?html`<button data-batch-stop @click=${()=>queue.cancel()}>${p.ex('batchStop')}</button>`:
      plan.roles.some(r=>['paused','queued','running'].includes(r.phase))?html`<button data-batch-resume ?disabled=${cs.loading} @click=${()=>s.run(()=>p.batch([],true))}>${p.ex('batchResume')}</button>`:nothing}
    ${!running&&failed?html`<button data-batch-retry ?disabled=${cs.loading||p.nativeBusy()} @click=${()=>s.run(()=>p.batch([],false,true))}>${p.ex('batchRetry',{count:failed})}</button>`:nothing}`;
}
export function roomActions(s:Session){
  const {draft:d,role,cs,p}=s;
  if(cs.viewStep===4)return html`<a href=${'#assets/characters?character='+encodeURIComponent(d.id)}>${p.tr('openCharacterAssets')}</a>
    <a class="run" href="#director/film">${p.tr('useCanvas')}</a>`;
  if(cs.viewStep===0||cs.viewStep===1)return ss('archiveHelp');
  if(s.voice.isOpen(d.id))return auditionActions(s);
  const own=!!d.referencePrompts[role]?.trim();
  return html`<span>${st(own?'promptOwn':'promptSuggested')}</span>
    ${own?html`<button ?disabled=${s.blocked} @click=${()=>{d.referencePrompts[role]='';s.save()}}>${p.tr('resetViewPrompt')}</button>`:nothing}
    <span class="space"></span>${batchActions(s)}${primary(s)}`;
}
function primary(s:Session){
  const {p,cs,role,draft:d}=s,run=cs.autoRun;
  if(run)return html`<span role="status">${p.tr(run.judging?'autoJudging':'autoRunning',{...run,view:p.tr('role_'+(run.role||'front'))})}</span>
    <button ?disabled=${run.stopped} @click=${()=>{run.stopped=true;s.redraw()}}>${st('stop')}</button>`;
  const {row,look,other,needed,all}=p.roomReview(role);
  if(all)return html`<button class="run" data-auto title=${rr('makeBodyHelp')} ?disabled=${s.blocked||!s.referenceReady}
    @click=${()=>s.run(()=>p.autoReferences(p.ROOM_NEEDED))}>${rr('makeBody',{count:needed.length})}</button>`;
  if(!look&&!row)return html`<button class="run" data-create-one ?disabled=${s.blocked||!s.referenceReady}
    @click=${()=>s.run(()=>p.submitReference(role))}>${p.tr('createView')}</button>`;
  if(look&&(other||!row?.approved))return html`<button class="run" data-use-try ?disabled=${s.blocked||!look}
    @click=${()=>adopt(s,look.row)}>${p.tr(other?'useTry':'approve')}</button>`;
  if(!d.voice?.savedAt&&!needed.length)return html`<button class="run" ?disabled=${s.blocked} @click=${()=>findVoice(s)}>${vv('find')}</button>`;
  return nothing;
}
