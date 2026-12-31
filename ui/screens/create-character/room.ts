import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k} from '../../../shared/i18n.js';
import {ROOM_STOPS,ROOM_ROLES,roomPlace,rr} from '../../../shared/character-camera.js';
import {characterCandidatePrompt} from '../../../shared/character-studio-state.js';
import {wordDial} from '../../parts/create/word-dial.ts';
import type {CharacterSession as Session,Picture} from '../../data/create-character.ts';
import {lookLine,recipeName,tray,type Box} from './words.ts';
import type {RoomVoice} from './voice.ts';
import type {Pictures} from './pictures.ts';

type Deed={id:'use'|'all'|'take'|'replace'|'say'|'edit';word:string;run:string;off?:boolean;act:()=>unknown};
/** How far down the measure beside the person each distance stands; the numbers are those of ROOM_STOPS. */
const HEIGHT:Record<number,number>={2:9,1:32,0:62,3:88},WALK=[0,1,2];
const viewName=(role:string)=>{const {stop,side}=roomPlace(role);return rr(stop.key)+(stop.back?' '+rr(side):'')};

/** Where the chosen person stands: walked up to, turned round, and photographed again. */
export class Room{
  private deed:Deed['id']|''='';
  private wishes:Record<string,string>={};
  private from?:number;
  private box:Box;
  private pictures:Pictures;
  private voice:RoomVoice;
  constructor(box:Box,pictures:Pictures,voice:RoomVoice){this.box=box;this.pictures=pictures;this.voice=voice}
  reset(){this.deed='';this.wishes={}}
  go=(s:Session,role:string)=>{
    if(!role||role===s.role)return;
    this.deed='';if(this.box.open==='tries')this.box.shut();s.setRole(role);
    if(role==='portrait')requestAnimationFrame(()=>this.voice.greet());
  };
  /** One step nearer (1) or further (-1). */
  walk(s:Session,by:number){
    const {at,side}=roomPlace(s.role),i=WALK.indexOf(at),to=ROOM_STOPS.find(stop=>stop.at===(i<0?0:WALK[Math.max(0,Math.min(2,i+by))]))!;
    if(to.at!==at)this.go(s,side==='back'&&to.back?to.back:to.front);
  }
  private turn(s:Session){const {stop,side}=roomPlace(s.role);this.go(s,side==='front'?stop.back:stop.front)}
  at(s:Session){return roomPlace(s.role).at}
  /** The picture in front: the one in use, or the earlier one being looked at. */
  shown(s:Session):Picture|undefined{return s.p.roomReview(s.role).look?.row}
  stage(s:Session){
    const {p,draft:d,role}=s,place=roomPlace(role),front=this.shown(s),making=p.studioMaking();
    const score=front&&front.assetId!==d.canonicalId&&p.studioScore(role,front.assetId),note=front&&p.backNotes.get(front.assetId);
    return html`<div class="body" data-cr-body data-turned=${place.side} tabindex="0" role="group" aria-label=${viewName(role)}
        @pointerdown=${(e:PointerEvent)=>{this.from=e.clientX}}
        @pointermove=${(e:PointerEvent)=>{if(this.from!==undefined&&e.buttons&&Math.abs(e.clientX-this.from)>70){this.from=undefined;this.turn(s)}}}
        @keydown=${(e:KeyboardEvent)=>{
          const step={ArrowUp:1,ArrowDown:-1}[e.key];if(step)this.walk(s,step);else if(e.key==='ArrowLeft'||e.key==='ArrowRight')this.turn(s);else return;
          e.preventDefault();}}>
        ${ROOM_ROLES.map(name=>{const row=name===role?front:d.references[name];return row?this.pictures.view(s,row,{at:roomPlace(name).at,now:name===role}):nothing})}
        ${front&&making.has(role)?html`<i class="scan"></i>`:nothing}</div>
      <nav class="walk" aria-label=${rr('stops')} style=${'--now:'+HEIGHT[place.at]+'%'}>${ROOM_STOPS.map(stop=>{
        const here=stop.at===place.at,name=here?role:stop.front,row=d.references[name];
        const state=making.has(name)?rr('stateMaking'):!row?stop.optional?k('없어도 돼요','optional'):rr('stateEmpty'):!row.approved?rr('stateWaiting'):'';
        return html`<div style=${'--y:'+HEIGHT[stop.at]+'%'}><button data-stop=${name} aria-pressed=${here} @click=${()=>this.go(s,name)}>${rr(stop.key)}</button>
          ${here&&stop.back?html`<button class="turn" @click=${()=>this.turn(s)}>${place.side==='front'?k('뒤로 돌리기','turn round'):k('앞으로 돌리기','turn back')}</button>`:nothing}
          ${state?html`<small>${state}</small>`:here&&typeof score==='number'?html`<small title=${note||rr(place.side==='back'?'scoreHelpBack':'scoreHelp')}>${k('닮음','alike')} ${score.toFixed(2)}</small>`:nothing}</div>`})}</nav>
      ${this.voice.aside(s)}`;
  }
  private adopt(s:Session,row:Picture,approved=true){
    this.deed='';void s.run(()=>{if(s.p.adoptTry(s.draft,s.role,row.assetId,approved))s.cs.looking={role:'',assetId:''}});
  }
  private deeds(s:Session):Deed[]{
    const {p,role,ctx,draft:d}=s,{row,look,other,needed,all}=p.roomReview(role),wish=this.wishes[role]?.trim()||'',off=!s.referenceReady,rows:Deed[]=[];
    // The words stay in the box until the picture has really been asked for.
    const took=(asked?:{status:string}|null)=>{if(asked&&asked.status!=='failed'){this.wishes[role]='';this.deed='';this.box.repaint()}};
    if(look&&(other||!row?.approved)&&!all)rows.push({id:'use',word:other?k('이걸로 바꿔요','use this one instead'):k('이걸로 정해요','use this one'),run:k('이 사진으로','Use it'),act:()=>this.adopt(s,look.row)});
    if(all)rows.push({id:'all',word:k(`빠진 ${needed.length}장을 찍어요`,`take the ${needed.length} missing`),run:k(`${needed.length}장 찍기`,`Take ${needed.length}`),off,act:async()=>{await p.autoReferences(p.ROOM_NEEDED,wish);took(d.jobs.at(-1))}});
    rows.push({id:'take',word:row?k('다시 찍어요','take it again'):k('찍어요','take it'),run:k('찍기','Take it'),off,act:async()=>took(await p.submitReference(role,{wish}))});
    if(ctx.chooseAsset)rows.push({id:'replace',word:k('내 사진으로 바꿔요','use my own'),run:k('고르기','Choose'),act:()=>s.choose()});
    if(d.references[role]&&ctx.openImageEdit)rows.push({id:'say',word:k('말로 고쳐요','change it by words'),run:k('고치기','Change'),act:()=>p.editImage(role,true)},
      {id:'edit',word:k('색과 크기를 다듬어요','touch up its colour and size'),run:k('다듬기','Touch up'),act:()=>p.editImage(role)});
    return rows;
  }
  ask(s:Session){
    if(s.voice.isOpen(s.draft.id))return this.voice.box(s);
    const {p,cs,role,draft:d}=s,{row,tries,look}=p.roomReview(role),deeds=this.deeds(s),now=deeds.find(one=>one.id===this.deed)||deeds[0],at=deeds.indexOf(now);
    const auto=cs.autoRun,queue=cs.referenceQueue,plan=queue.isRunning()?queue.getStatus():null,taking=p.studioMaking().has(role);
    const go=()=>{if(!s.blocked&&!now.off)void s.run(now.act)},turn=(to:number)=>{this.deed=deeds[to].id;this.box.repaint()};
    const said=cs.wording?k('바라는 점을 영어로 옮기고 있어요','Putting your wish into English'):auto?p.tr(auto.judging?'autoJudging':'autoRunning',{...auto,view:p.tr('role_'+(auto.role||'front'))}):plan?p.ex('batchProgress',{done:plan.roles.filter(r=>r.phase==='complete').length,total:plan.roles.length}):
      taking?k('사진을 찍고 있어요','The picture is being taken'):now.id==='use'?k(`${look?.number}번째로 찍은 사진이에요`,`This is picture ${look?.number}`):now.id==='replace'?k('가진 사진을 골라 이 자리에 넣어요','Choose a picture you have for this place'):
        now.id==='edit'?k('이 사진을 편집 화면으로 가져가요','Take this picture to Edit'):'';
    const views=ROOM_ROLES.map(name=>{const said=viewName(name);return k(said,said.toLowerCase())}),view=ROOM_ROLES.indexOf(role);
    return html`<div class="ask">${said?html`<h2 role=${cs.wording||auto||plan||taking?'status':nothing}>${said}</h2>`:html`<textarea class="wish" data-wish rows="1" maxlength="1000" ?disabled=${s.blocked} aria-label=${k('바라는 점','What you wish for')}
          placeholder=${k('바라는 점이 있으면 적어 주세요. 비워 둬도 돼요','Say what you wish for, or leave it empty')} .value=${live(this.wishes[role]||'')}
          @keydown=${(e:KeyboardEvent)=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing){e.preventDefault();go()}}}
          @input=${(e:Event)=>{this.wishes[role]=(e.target as HTMLTextAreaElement).value;this.box.repaint()}}></textarea>`}
        ${auto?html`<button class="stop" ?disabled=${auto.stopped} @click=${()=>{auto.stopped=true;s.redraw()}}>${k('멈추기','Stop')}</button>`:plan?html`<button class="stop" data-batch-stop @click=${()=>queue.cancel()}>${p.ex('batchStop')}</button>`:
          taking||cs.wording?nothing:html`<button class="run" data-deed=${now.id} ?disabled=${s.blocked||now.off} @click=${go}>${now.run}</button>`}</div>
      <div class="sentence"><span class="phrase">${k(p.named(d)+'의',p.named(d)+'’s')}</span>
        <span class="phrase">${wordDial({key:'view',label:rr('stops'),words:views,now:view,open:false,turn:to=>this.go(s,ROOM_ROLES[to]),press:()=>this.go(s,ROOM_ROLES[(view+1)%ROOM_ROLES.length])})}<span>${now.id!=='all'?k(' 사진을',' picture:'):row?k(' 사진 말고',' is here:'):k(' 사진까지',' and the rest:')}</span></span>
        <span class="phrase">${wordDial({key:'deed',label:k('할 일','What to do'),words:deeds.map(one=>one.word),now:at,open:false,disabled:s.blocked,turn,press:()=>turn((at+1)%deeds.length)})}</span>
        <div class="tools">${tries.length>1?html`<button data-tries aria-expanded=${this.box.open==='tries'} @click=${()=>this.box.toggle('tries')}>${k(`지난 사진 ${tries.length}`,`${tries.length} pictures`)}</button>`:nothing}
          ${look?html`<button data-large @click=${()=>this.box.preview(look.row)}>${k('크게 보기','See it large')}</button>`:nothing}
          ${row?.approved&&look?.current?html`<button data-unapprove ?disabled=${s.blocked} @click=${()=>this.adopt(s,row,false)}>${k('쓰지 않기','Do not use')}</button>`:nothing}
          <button data-about aria-expanded=${this.box.open==='about'} @click=${()=>this.box.toggle('about')}>${k('이 사람은','About them')}</button></div></div>${this.held(s)}`;
  }
  /** A round of pictures that stopped half way: it goes on only when asked to. */
  private held(s:Session){
    const {cs,p,draft:d}=s,plan=cs.referenceQueue.getStatus();
    if(plan?.characterId!==d.id||cs.referenceQueue.isRunning())return nothing;
    const failed=plan.roles.filter(r=>r.phase==='failed').length,rest=plan.roles.some(r=>['paused','queued','running'].includes(r.phase));
    if(!failed&&!rest)return nothing;
    return html`<div class="notice"><span>${p.ex('batchProgress',{done:plan.roles.filter(r=>r.phase==='complete').length,total:plan.roles.length})} · ${p.ex('batch_'+plan.phase)}</span>
      ${rest?html`<button data-batch-resume ?disabled=${cs.loading} @click=${()=>s.run(()=>p.batch([],true))}>${p.ex('batchResume')}</button>`:nothing}
      ${failed?html`<button data-batch-retry ?disabled=${cs.loading||p.nativeBusy()} @click=${()=>s.run(()=>p.batch([],false,true))}>${p.ex('batchRetry',{count:failed})}</button>`:nothing}</div>`;
  }
  tray(s:Session,id:string){return id==='about'?this.about(s):this.tries(s)}
  private tries(s:Session){
    const {p,cs,role}=s,{tries,look}=p.roomReview(role);
    return tray(k('지난 사진','Earlier pictures'),this.box.shut,html`<div class="past">${tries.map(one=>{
      const score=p.tryScores.get(one.row.assetId);
      return html`<button data-try=${one.number} aria-pressed=${one===look} @click=${()=>{this.deed='';cs.looking={role,assetId:one.row.assetId};s.redraw()}}><img src=${p.thumbUrl(one.row)} alt="">
        <span>${one.current?k('쓰는 중','in use'):one.number}${typeof score==='number'?' · '+score.toFixed(2):''}</span></button>`})}</div>`);
  }
  /** What goes with them into a scene, where they already are, and what they were made from. */
  private about(s:Session){
    const {p,draft:d,cs}=s,used=cs.usedIn.rows,made=d.generation;
    return tray(p.named(d),this.box.shut,html`<p>${lookLine(d.appearance)}</p><div class="about">
      <section><b>${p.tr('wearTitle')}</b><textarea data-wear rows="2" maxlength="300" ?disabled=${s.blocked} placeholder=${p.tr('wearPlaceholder')} .value=${live(d.wear||'')}
          @change=${(e:Event)=>{const wear=(e.target as HTMLTextAreaElement).value.replace(/[\r\n]+/g,' ').trim();if(wear)d.wear=wear;else delete d.wear;s.save()}}></textarea><p>${p.tr('wearHelp')}</p></section>
      <section><b>${p.tr('usedTitle')}</b>${used===null?html`<p>${p.tr('loading')}</p>`:used.length?used.map(board=>html`<a href=${'#director/canvas?board='+encodeURIComponent(board.id)}>${board.name} <small>${p.tr('usedCards',{count:board.cards})}</small></a>`):html`<p>${p.tr('usedNone')}</p>`}
        <nav><a href="#director/canvas">${p.tr('useCanvas')}</a><a href=${'#assets/characters?character='+encodeURIComponent(d.id)}>${p.tr('openCharacterAssets')}</a></nav></section>
      <section><b>${k('처음 만난 얼굴','The faces they were chosen from')}</b><div class="past">${d.candidates.map(row=>html`<button aria-pressed=${row.assetId===d.canonicalId} title=${row.recipeName||nothing} @click=${()=>this.box.preview(row)}><img src=${p.thumbUrl(row)} alt=${row.recipeName||''}></button>`)}</div>
        <p>${recipeName(s,d.candidateRecipeId)} · ${made.width} × ${made.height}${made.loras.map(row=>` · ${row.name} ${row.strengthModel===row.strengthClip?row.strengthModel:row.strengthModel+' / '+row.strengthClip}`)}</p>
        <details><summary>${k('그때 보낸 글','The words sent then')}</summary><p>${characterCandidatePrompt(d)}</p></details></section></div>`);
  }
}
