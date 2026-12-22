import {koEn,enKo as tr} from '../../../shared/i18n.js';
import {escapeHtml} from '../../../shared/html-escape.js';
import {messageLengthLimit} from '../../../shared/synavique-limits.js';
import {toClipboard} from '../../parts/clipboard.ts';
import {talks,attachments,request} from '../../data/synavique.js';
import {destination,writeAddress,collectAnswers} from './session.ts';
import {Timeline} from './timeline.js';
import {Providers} from './providers.js';
import {versions,Comparison} from './stage.js';
import {createWorkChoice} from './work.js';
import {createCreativeChoice} from './reference.js';
import {createReasonQuestion} from './questions.js';
import {short} from './chat.js';

const store='awiw.synavique.talk.v1';
function saved(){try{return JSON.parse(localStorage.getItem(store)||'{}')||{}}catch{return {}}}
export class Workspace {
  rooms=[];trash=[];recent=[];results=[];answers=new Map();waiting=new Set();
  active=true;sheet='';anchor='';centre=0;revision=0;
  scope=new AbortController();
  lifetime=new AbortController();
  constructor(element,ctx,drafts){
    this.element=element;this.ctx=ctx;this.drafts=drafts;
    const state=saved();
    this.picks=state.picks&&typeof state.picks==='object'?state.picks:{};
    this.draft=drafts.pending();
    this.providers=new Providers(this,state.answering);
  }
  get id(){return this.draft.room}
  get input(){return this.find('textarea')}
  get talk(){return this.find('.syt-talk')}
  get busy(){return !!(this.draft.pending||this.running)}
  get canAttach(){return this.ready&&!this.draft.pending}
  get busyAI(){return this.running?.currentProvider||this.running?.activeProviders?.[0]||this.running?.providers?.[0]||''}
  get view(){return this.choosing?'pick':this.id||this.draft.seed||this.busy||this.unavailable?'talk':'empty'}
  find(selector){return this.element.shadowRoot.querySelector(selector)}
  modal(){return !!this.find('dialog[open]')||!!document.querySelector('dialog[open]')}
  save(){
    try{localStorage.setItem(store,JSON.stringify({answering:this.providers.id,picks:this.picks,roomId:this.id}))}catch{}
  }
  problem=error=>{
    if(this.active&&error?.name!=='AbortError')this.ctx.toast(error?.message||String(error),{kind:'error'});
  };
  update(){
    if(!this.active)return;
    this.results=versions(this);
    const last=this.results.at(-1);
    if(this.choosing?.key!==last?.key){this.centre=0;this.rejecting=false}
    this.choosing=last&&!last.chosen&&!this.anchor&&!this.big&&!this.running?.interactions?.length?last:null;
    this.current=this.choosing?null:this.results.find(v=>v.key===this.selected)||this.results.findLast(v=>v.chosen);
    if(this.centre>=(this.choosing?.items.length||0))this.centre=0;
    this.element.requestUpdate();
  }
  attach(){
    const root=this.find('.syt'),input=this.input,signal=this.lifetime.signal;
    const deps={root,esc:escapeHtml,request,fail:this.problem};
    // File names, line wrapping and the memory notice can all change the form height.
    const resize=new ResizeObserver(([entry])=>{
      const el=this.talk;
      if(!this.active||!el)return;
      const follow=!this.anchor&&el.scrollHeight-el.scrollTop-el.clientHeight<80;
      const height=entry.borderBoxSize[0].blockSize;
      root.style.setProperty('--composer-height',height+'px');
      if(follow)el.scrollTop=el.scrollHeight;
    });
    resize.observe(input.form);
    signal.addEventListener('abort',()=>resize.disconnect(),{once:true});
    this.reference=createCreativeChoice({...deps,trigger:this.find('.syt-memory'),provider:()=>this.providers.id,
      onChange:busy=>{this.work?.paint(busy);this.pairs?.sync();this.comparison?.inspect()}});
    this.work=createWorkChoice({...deps,trigger:this.find('.syt-work'),room:()=>this.id,auto:()=>this.reference.current()?.mode==='auto',
      hasDraft:()=>this.draft.hasContent,openRoom:id=>this.open(id),ensure:()=>this.ensure(this.draft,this.scope)});
    this.question=createReasonQuestion({talk:this.talk,input,request,fail:this.problem,answered:v=>this.reference.accepted(null,v),
      eligible:item=>{
        const last=this.timeline?.messages.at(-1);
        return !this.sheet&&!this.big&&!this.boardPick&&!this.choosing&&!this.anchor&&!this.draft.items.length&&!this.renaming&&
          item.room===this.id&&item.provider===this.providers.id&&this.reference.current()?.mode==='auto'&&
          last?.role==='assistant'&&last.status==='complete'&&last.execution?.runId===item.runId;
      }});
    this.pairs=this.ctx.mountAssistantPairs({host:root,field:'textarea[data-ref=input]',dock:this.find('form'),esc:escapeHtml,toast:this.ctx.toast,L:koEn,
      context:()=>{
        const ref=this.reference.current();
        if(!this.active||!this.ready||this.busy||this.draft.items.length||this.work.token()||ref?.mode!=='auto'||ref.topics)return null;
        return {surface:'synavique',id:[this.draft.key,this.providers.id,ref.revision].join('/'),revision:this.revision};
      }});
    this.picker=this.ctx.createPicker({assetsOnly:true,multiple:false,assetMediaType:'image',iconPath:this.ctx.iconPath,
      dialogContainer:()=>document.body,getMessage:key=>({useThis:tr('Bring into the talk','이야기에 가져오기'),assetsDescription:tr('The picture is attached to your next words.','고른 그림이 다음 말에 함께 붙습니다.')})[key],
      onChoose:(v,current)=>{if(!current()||this.picking!==this.scope||!this.ready||!v.assetId)return false;return this.add(v)},
      onError:message=>this.problem(message)});
    this.picker.mount(this.find('.picker'));
    root.addEventListener('click',event=>{
      if(!event.target.closest('.syt-why'))this.question.clear();
      const copy=event.target.closest('[data-syn-action=copy-code]');
      if(copy)void toClipboard(copy.closest('.synavique-code-block').querySelector('code').textContent)
        .then(ok=>this.ctx.toast(ok?tr('Copied.','복사했어요.'):tr('Check clipboard permission.','클립보드 권한을 확인해 주세요.'),{kind:ok?'success':'error'}));
    },{signal});
    root.addEventListener('keydown',event=>this.keys(event),{signal});
    globalThis.addEventListener('awiw:languagechange',()=>this.update(),{signal});
    talks.recent(signal).then(v=>{this.recent=(v.items||[]).filter(x=>x.availability!=='missing').slice(0,3);this.update()}).catch(()=>{});
    this.route(location.hash,history.state,true);
  }
  rendered(){
    if(!this.reference||!this.active)return;
    const frame=this.find('.syt-frame');
    if(this.comparison?.frame!==frame){
      this.comparison?.dispose();
      this.comparison=frame?new Comparison(this,frame,this.find('.syt-forecast'),this.find('.syt-review-trigger')):null;
    }
    this.reference.paint(this.busy||!this.ready);
    this.question.update(this.busy);
    this.tick();
  }
  dispose(){
    this.active=false;this.lifetime.abort();this.scope.abort();this.draft.cancelPreparation();
    this.providers.dispose();clearInterval(this.timer);this.drafts.releasePreviews();
    this.comparison?.dispose();this.question?.dispose();this.work?.reset();this.reference?.dispose();this.pairs?.dispose();this.picker?.unmount();
  }
  async loadList(){
    const serial=this.listRead=Symbol();
    try{
      const v=await talks.list(this.lifetime.signal);
      if(serial===this.listRead&&this.active){
        this.rooms=v.rooms||[];this.trash=v.trash||[];
        if(v.trashError)this.problem(v.trashError);
        if(!this.trash.length)this.bin=false;
        this.update();
      }
      return v.rooms||[];
    }catch(error){this.problem(error);return []}
  }
  invalidate(){
    this.revision++;this.draft.cancelPreparation();this.question?.clear();this.pairs?.clear();
  }
  async route(hash,state,initial=false){
    const route=destination(hash),fresh=state?.synaviqueDraft;
    const key=JSON.stringify([hash,fresh||'']);
    if(this.routeKey===key&&!initial)return;
    this.routeKey=key;
    const scope=this.reset();
    if(initial||!this.rooms.length){
      const last=saved().roomId;
      const rooms=await this.loadList();
      if(scope!==this.scope||!this.active)return;
      if(route&&!route.room&&!fresh&&initial&&rooms.some(v=>v.id===last&&v.running))return this.open(last,true);
    }
    if(!route||route.room&&!this.rooms.some(v=>v.id===route.room)){
      if(route?.room){
        const refreshed=await this.loadList();
        if(scope!==this.scope||!this.active)return;
        if(refreshed.some(v=>v.id===route.room))return this.enter(route.room,route.message,fresh);
      }
      this.unavailable=true;this.update();
      this.problem(tr('This conversation is no longer available.','이 대화를 열 수 없어요.'));
      return;
    }
    this.enter(route.room,route.message,fresh);
  }
  reset(){
    this.invalidate();this.scope.abort();this.scope=new AbortController();
    this.work?.reset();this.reference?.reset();this.comparison?.dispose();this.comparison=null;
    this.picker?.closeAssets();this.picking=null;
    this.providers.endUsage?.();this.setRunning(null);this.renaming=false;
    this.find('.syt-sheet')?.removeAttribute('data-filled');
    this.ready=false;this.unavailable=false;this.sheet='';this.big=false;this.anchor='';this.selected='';this.centre=0;
    this.timeline=null;this.room=null;this.boardPick='';this.placed=null;this.unconfirmed=null;this.rejecting=false;this.sure='';
    this.draft=this.drafts.pending();this.workReady=null;
    this.update();
    return this.scope;
  }
  address(replace){
    const fresh=this.id?'':this.draft.key.slice(4);
    writeAddress(this.id,fresh,replace);
    this.routeKey=JSON.stringify([location.hash,history.state?.synaviqueDraft||'']);
  }
  enter(id,anchor='',fresh){
    this.draft=this.drafts.get(id,fresh);this.anchor=anchor;
    if(!id)this.address(true);
    this.save();
    this.providers.watchRoom(this.id);
    if(this.id){
      this.timeline=new Timeline(this,this.id,anchor,this.scope.signal);
      void this.timeline.refresh();this.workReady=this.work.load();
    }else this.ready=true;
    this.update();this.element.updateComplete.then(()=>this.grow());
  }
  open(id,replace=false){
    if(!id)return;
    this.reset();this.addressForRoom(id,replace);this.enter(id);
  }
  addressForRoom(id,replace){
    writeAddress(id,'',replace);this.routeKey=JSON.stringify([location.hash,'']);
  }
  fresh(item,replace=false){
    this.reset();
    this.draft=this.drafts.get('');
    if(item){
      const assetId=item.id,name=item.name||item.file;
      this.draft.add({assetId,name});this.draft.seed={assetId,name,mediaType:item.mediaType,width:item.width,height:item.height};
    }
    this.ready=true;this.address(replace);this.save();this.providers.watchRoom('');
    this.update();this.focusInput();
  }
  async ensure(draft,scope){
    if(draft.room)return draft.room;
    const id=await this.drafts.ensure(draft,async()=>{
      const title=short(draft.text.trim()||draft.items[0]?.name,60);
      return (await talks.create(title,draft.settings)).room.id;
    });
    if(!this.active)return;
    void this.loadList();
    if(this.draft!==draft)return;
    if(!this.timeline){
      this.address(true);this.save();this.providers.watchRoom(id);
      this.timeline=new Timeline(this,id,'',this.scope.signal);
      await this.timeline.refresh();
    }
    if(scope===this.scope)return id;
  }
  async scrollToMessage(id){
    const scope=this.scope;
    await this.element.updateComplete;
    if(scope!==this.scope||!this.active)return;
    const el=this.talk;
    if(id)el.querySelector('.syt-origin')?.scrollIntoView({block:'center'});
    else{el.scrollTop=el.scrollHeight;if(!this.sheet&&!this.modal())this.input.focus({preventScroll:true})}
  }
  visibleSeq(){
    const el=this.talk,rect=el.getBoundingClientRect(),seq=new Map(this.timeline.messages.map(m=>[m.id,m.seq]));
    return [...el.querySelectorAll('[data-id]')].filter(n=>{const r=n.getBoundingClientRect();return r.bottom>rect.top&&r.top<rect.bottom}).map(n=>seq.get(n.dataset.id)).filter(Boolean);
  }
  setRunning(run){
    const prev=this.running;
    if(!run||prev?.runId!==run.runId){this.answers.clear();this.waiting.clear();this.activity='';this.stopping=false}
    this.running=run;
    if(!run){clearInterval(this.timer);this.timer=null}
    else if(!this.timer){this.started=Date.now();this.timer=setInterval(()=>this.tick(),1000)}
    for(const id of this.answers.keys())if(!run?.interactions?.some(v=>v.id===id))this.answers.delete(id);
  }
  tick(){
    const timer=this.find('.timer');
    if(timer){timer.textContent=this.busyAI?' · '+Math.max(0,Math.round((Date.now()-this.started)/1000))+tr('s','초'):'';this.find('.activity').textContent=short(this.activity||'',60)}
  }
  async respond(item,decision){
    const scope=this.scope,id=this.id,run=this.running;
    if(!this.active||!id||!this.ready||this.anchor||this.waiting.has(item.id)||!run?.interactions?.includes(item))return;
    if(!item.runId||run.runId!==item.runId||!item.messageId)return;
    if(!item.id||!item.provider||!['question','permission'].includes(item.kind))return;
    if(decision!=='deny'&&decision!==(item.kind==='question'?'answer':'allow'))return;
    const message=this.timeline.messages.find(m=>m.id===item.messageId);
    if(message?.role!=='assistant'||message.provider!==item.provider||message.execution?.runId&&message.execution.runId!==item.runId)return;
    const body={decision};
    if(decision==='answer'){
      body.answers=collectAnswers(item.questions,this.answers.get(item.id)||new Map());
      if(!body.answers){this.problem(tr('Answer every question.','각 질문에 답해 주세요.'));return}
    }
    this.waiting.add(item.id);this.update();
    try{
      await talks.answer(id,item,body);
      if(scope!==this.scope||!this.active||this.running?.runId!==item.runId)return;
      if(this.running?.interactions)this.running.interactions=this.running.interactions.filter(i=>i.id!==item.id||i.runId!==item.runId);
      this.answers.delete(item.id);
    }catch(error){
      if(scope===this.scope&&this.running?.runId===item.runId){
        if(error.code==='INTERACTION_EXPIRED')void this.timeline.refresh();
        else this.waiting.delete(item.id);
        this.problem(error);
      }
    }finally{this.update()}
  }
  add(value){
    if(!this.canAttach)return false;
    try{this.draft.add(value);this.update();return true}catch(error){this.problem(error);return false}
  }
  prepareVideo(item){
    if(!this.ready||this.busy)return;
    try{this.draft.prepareVideo(item.assetId,item.title);this.update();this.focusInput()}catch(error){this.problem(error)}
  }
  grow(){
    if(!this.active||!this.input)return;
    const el=this.input;el.style.height='auto';el.style.height=Math.min(el.scrollHeight,168)+'px';
  }
  async focusInput(){await this.element.updateComplete;if(this.active){this.grow();this.input.focus({preventScroll:true})}}
  async send(){
    const draft=this.draft,scope=this.scope,target=this.providers.id;
    if(!this.ready||this.busy||!draft.hasContent||this.providers.saving||draft.creating)return;
    if(draft.text.trim().length>messageLengthLimit){
      this.problem(tr('Message limit is '+messageLengthLimit+' characters.','메시지는 '+messageLengthLimit.toLocaleString()+'자까지 보낼 수 있어요.'));return;
    }
    if(this.providers.ready(target)===false){this.panel('links');return}
    this.question.clear();
    const reference=this.reference.current(),pair=this.pairs?.canAdvise();
    const control=draft.pending=new AbortController(),revision=draft.revision;
    const valid=()=>this.active&&this.scope===scope&&!control.signal.aborted&&draft.pending===control;
    this.update();
    try{
      if(reference?.mode==='auto'&&this.workReady)await this.workReady;
      if(!valid())return;
      const token=this.work.token();
      const id=await this.ensure(draft,scope);
      if(!valid()||!id||this.unavailable)return;
      const ids=await attachments(id,draft.items,control.signal,(item,p)=>{item.progress=p;this.update()});
      if(!valid())return;
      if(this.running||draft.revision!==revision||token!==this.work.token()||target!==this.providers.id||reference!==this.reference.current()){
        this.problem(tr('Check your draft and settings before sending again.','입력이나 참고 설정이 바뀌었어요. 확인 후 다시 보내 주세요.'));return;
      }
      const candidate=this.choosing,shown=candidate&&{id:candidate.items[this.centre].id,declined:this.rejecting};
      draft.submitted=true;
      const result=await talks.send(id,{content:draft.text.trim(),target,...(ids.length?{attachmentIds:ids}:{}),
        ...(reference?{reminique:{...reference,roomId:id}}:{}),
        ...(reference?.mode==='auto'&&token?{workMemory:{roomId:id,provider:target,token}}:{}),
        ...(pair&&!ids.length&&!token&&reference?.mode==='auto'?{suggestPair:true}:{})});
      draft.clear(draft.revision!==revision);
      if(!valid()){if(this.id===id)void this.timeline?.refresh();return}
      if(candidate)draft.passed.set(candidate.messageId,shown);
      this.selected='';this.rejecting=false;this.save();
      this.reference.accepted(reference,result.explanation);
      this.question.start(id,target,result);
      if(this.anchor){this.open(id,true);return}
      await this.timeline.refresh();void this.loadList();
    }catch(error){
      if(valid()){this.problem(error);if(draft.submitted)await this.timeline?.refresh()}
    }finally{
      if(draft.pending===control){draft.pending=undefined;draft.submitted=false}
      if(this.draft===draft){this.update();await this.element.updateComplete;this.grow()}
    }
  }
  async stop(){
    if(this.draft.pending&&!this.draft.submitted){this.draft.cancelPreparation();return}
    if(!this.running||this.stopping)return;
    const scope=this.scope;
    this.stopping=true;this.update();
    try{await talks.stop(this.id);if(scope===this.scope)await this.timeline.refresh()}
    catch(error){if(scope===this.scope)this.problem(error)}
    finally{if(scope===this.scope){this.stopping=false;this.update()}}
  }
  async panel(value,rules=false){
    if(value&&!this.sheet)this.returnFocus=this.element.shadowRoot.activeElement;
    this.sheet=value;this.sure='';this.question.clear();this.providers.expanded='';
    if(value==='past')void this.loadList();
    if(value==='links')this.providers.inspect();
    this.update();await this.element.updateComplete;
    if(!this.active||this.sheet!==value)return;
    const links=this.find('.syt-sheet'),el=value==='links'?links:this.find('.syt-past');
    if(value!=='links')links.removeAttribute('data-filled');
    if(value){el.scrollTop=rules?el.scrollHeight:0;el.querySelector('button')?.focus({preventScroll:true})}
    else this.returnFocus?.focus({preventScroll:true});
    if(value==='links')requestAnimationFrame(()=>{if(this.active&&this.sheet===value)links.setAttribute('data-filled','')});
  }
  keys(e){
    if(e.defaultPrevented||e.isComposing||this.modal())return;
    if(e.key==='Tab'&&this.sheet){
      const nodes=[...this.find(this.sheet==='past'?'.syt-past':'.syt-sheet').querySelectorAll('button:not(:disabled)')];
      if(e.target===nodes.at(e.shiftKey?0:-1)){e.preventDefault();nodes.at(e.shiftKey?-1:0)?.focus()}
    }
    if(e.key!=='Escape')return;
    if(this.sheet)this.panel('');
    else if(this.renaming){this.renaming=false;this.update();this.element.updateComplete.then(()=>this.find('.syt-title')?.focus())}
    else if(this.boardPick)this.closeBoards();
    else if(this.big)this.zoom();
    else return;
    e.preventDefault();e.stopPropagation();
  }
  async rename(value){
    if(!this.renaming)return;
    const id=this.id,title=value.trim().slice(0,120);
    this.renaming=false;this.update();
    if(!title||!id||title===this.room?.title)return;
    try{await talks.title(id,title);if(id===this.id&&this.room)this.room.title=title;this.update();void this.loadList()}
    catch(error){this.problem(error)}
  }
  async confirm(id){
    this.sure=id;this.update();
    if(!id)return;
    await this.element.updateComplete;
    if(this.active&&this.sure===id){
      const cancel=this.find('[data-act=unsure]');
      cancel?.focus({preventScroll:true});
      cancel?.parentElement.scrollIntoView({block:'nearest'});
    }
  }
  removed(id){
    this.drafts.discard(id);
    if(id===this.id)this.fresh(null,true);
    void this.loadList();
  }
  async manage(action,id){
    if(this.managing||action==='purge'&&this.sure!==id)return;
    this.managing=true;
    try{
      const item=(action==='remove'?this.rooms:this.trash).find(v=>v.id===id);
      const title=short(item?.title||'',30),count=this.trash.length;
      const result=await talks[action](id);
      if(action==='remove')this.removed(id);else void this.loadList();
      if(result.leftovers?.length)this.problem(tr('Some files could not be removed.','일부 파일은 지우지 못했어요.'));
      else this.ctx.toast(action==='remove'?tr(`"${title}" moved to the trash.`,`"${title}"을(를) 휴지통으로 옮겼어요.`)
        :action==='restore'?tr(`"${title}" is back.`,`"${title}"을(를) 되살렸어요.`)
        :id==='all'?tr(`${count} talks deleted for good.`,`${count}개를 완전히 지웠어요.`)
        :tr(`"${title}" deleted for good.`,`"${title}"을(를) 완전히 지웠어요.`));
    }catch(error){this.problem(error)}
    finally{this.managing=false;this.confirm('')}
  }
  goto(key){
    this.selected=key;this.big=false;this.closeBoards();
    this.element.updateComplete.then(()=>this.find('.syt-lit')?.scrollIntoView({block:'center'}));
  }
  async zoom(){
    this.big=!this.big;this.update();
    await this.element.updateComplete;
    this.find('.syt-acts [data-act=big]')?.focus({preventScroll:true});
  }
  turn(i){if(this.choosing?.items[i]){this.comparison?.inspect();this.centre=i;this.rejecting=false;this.update()}}
  reject(){this.rejecting=true;this.update();this.focusInput()}
  choose(event){
    const c=this.choosing;
    if(!c||this.sheet||this.modal()||document.hidden||!event.isTrusted)return;
    const item=c.items[this.centre],view=this.comparison;
    if(item.assetId&&event.isTrusted&&!document.hidden){
      view?.inspect();
      void talks.choose(this.id,c.messageId,item.id,{shown:view?.shown(),seenSuggestion:view?.hint.wasShown(c.messageId)||undefined}).catch(this.problem);
    }
    this.picks[this.id+':'+c.messageId]=item.id;this.save();this.selected='';this.rejecting=false;this.update();this.focusInput();
  }
  async closeBoards(){
    const previous=this.boardPick;
    this.boardPick='';this.boards=null;this.update();
    await this.element.updateComplete;
    if(previous&&this.active&&!this.placing&&previous===this.current?.chosen?.assetId)
      this.find('[data-act=to-canvas]')?.focus({preventScroll:true});
  }
  async listBoards(item){
    const scope=this.scope;
    this.boardPick=item.assetId;this.boards=null;this.update();
    // The button that opened the chooser is gone. Keep Escape inside this screen.
    await this.element.updateComplete;
    if(scope.signal.aborted||this.boardPick!==item.assetId)return;
    this.find('[data-act=canvas-cancel]')?.focus({preventScroll:true});
    try{const data=await talks.boardList(scope.signal);if(scope===this.scope&&this.boardPick===item.assetId){this.boards=data.items||[];this.update()}}
    catch(error){if(scope===this.scope&&this.boardPick===item.assetId){this.closeBoards();this.problem(error)}}
  }
  async place(item,board){
    const scope=this.scope;
    if(this.placing||item.assetId!==this.boardPick)return;
    this.placing=true;this.closeBoards();
    try{
      if(!board){
        const title=short(this.room?.title||item.title||tr('From Synavique','시나비크에서'),60);
        const made=await talks.createBoard(title,scope.signal);
        board={id:made.id,name:made.name||title};
      }
      if(scope.signal.aborted)return;
      await talks.place(board.id,item,short(item.title,80));
      if(scope===this.scope){this.placed={assetId:item.assetId,...board};this.unconfirmed=null}
    }catch(error){
      if(scope===this.scope){
        if(board){
          this.unconfirmed={assetId:item.assetId,...board};
          this.problem(tr('Check the canvas before adding another card.','카드 추가를 확인하지 못했어요. 캔버스에서 먼저 확인해 주세요.'));
        }else this.problem(error);
      }
    }finally{this.placing=false;this.update()}
  }
  openCanvas(board=this.placed){
    if(!board)return;
    try{localStorage.setItem('awiw.director.canvas.v1',board.id)}catch(error){this.problem(error);return}
    location.hash='#director/canvas';
  }
}
