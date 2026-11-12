import {t} from './i18n.js';
import './locales/director-film-chat.js';
import {renderSynaviqueMarkdown} from './synavique-markdown.js';

const defaultTr=(key,values)=>t('directorFilmChat.'+key,values);
const text=value=>typeof value==='string'?value:'';
const terminal=status=>['complete','error','cancelled'].includes(status);
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);
const providers=['codex','claude'];
const queueStates=new Set(['accepted','queued','reviewing','reviewed','needs-review','paused','dismissed','error']);
const targetRef=value=>value&&typeof value.nodeId==='string'&&value.nodeId.length<=300&&/^[a-f0-9]{64}$/i.test(value.bindingDigest)?{nodeId:value.nodeId,bindingDigest:value.bindingDigest}:null;
const approvalMode=value=>['ask','read','actions'].includes(value)?value:'ask';

// This controller owns one work-bound view. Entering it only reads saved state;
// opening a conversation, sending and approvals require an explicit action.
export function createDirectorFilmChat({fetcher=(...args)=>fetch(...args),eventSourceFactory,readTimeoutMs=8000,reconnectDelays=[4000,8000,16000],onChanged=()=>{},onClearTarget=()=>{},apiBase='/api/director/projects',translate=defaultTr,readOnly=false,beforeWrite,ensureWork,filmLayout=false}={}) {
  if(!['/api/director/projects','/api/ai-influencer/works','/api/canvas/boards'].includes(apiBase))throw new TypeError('Choose a supported work chat owner.');
  const tr=translate,providerName=id=>id==='claude'?'Claude':id==='codex'?'Codex':tr('system');
  let host,refs={},listeners,reader,stream,readTimer,refreshTimer,reconnectTimer,epoch=0,serial=0,deltaRevision=0,reconnectAttempt=0;
  let work=null,snapshot=null,messages=new Map(),messageNodes=new Map(),interactionNodes=new Map(),loading=false,nearBottom=true,connection='',error='',continueToFinal=false,preparation=null;
  const drafts=new Map(),writes=new Map(),unconfirmed=new Map(),writeErrors=new Map(),targets=new Map(),approvalDrafts=new Map();
  const node=(tag,className='',value='')=>{const element=host.ownerDocument.createElement(tag);element.className=className;element.textContent=value;return element;};
  const current=(own,id)=>Boolean(host&&epoch===own&&work?.id===id&&!work.deletedAt);
  const url=(id=work?.id)=>apiBase+'/'+encodeURIComponent(id)+'/chat';
  const running=()=>snapshot?.running||false;
  const queueItems=()=>Array.isArray(snapshot?.queue?.items)?snapshot.queue.items:[];
  const pendingQueue=()=>queueItems().filter(item=>['accepted','queued','reviewing','paused','needs-review'].includes(item.state));
  const pendingCount=()=>queueItems().filter(item=>['accepted','queued','paused','needs-review'].includes(item.state)).length;
  const selectedTarget=()=>work?targets.get(work.id):null;
  const continuationAvailable=()=>apiBase==='/api/director/projects'&&snapshot?.stage==='work-conversation'&&!selectedTarget();
  const busy=()=>Boolean(work&&(writes.has(work.id)||preparation?.id===work.id));
  const ready=()=>Boolean(!readOnly&&work&&!work.deletedAt&&snapshot?.conversation&&!loading&&!busy()&&!unconfirmed.has(work.id));
  const button=(label,action)=>{const result=node('button','button',label);result.type='button';result.dataset.fcAction=action;return result;};

  async function request(address,body,{signal}={}) {
    const response=await fetcher(address,{...(signal?{signal}:{}),headers:{'X-AWIW-Request':'1',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
    const value=await response.json();
    if(!response.ok){const failure=new Error(response.status===429?tr('limited'):response.status===401?tr('unauthorized'):value?.error?.message||tr('error'));failure.status=response.status;failure.code=value?.error?.code;throw failure;}
    return value;
  }
  function closeStream(){stream?.close();stream=null;clearTimeout(reconnectTimer);reconnectTimer=null;clearTimeout(refreshTimer);refreshTimer=null;}
  function cancelRead(){serial++;reader?.abort();reader=null;clearTimeout(readTimer);readTimer=null;}
  function resetView(){closeStream();cancelRead();epoch++;snapshot=null;messages.clear();messageNodes.clear();interactionNodes.clear();loading=false;connection='';error='';nearBottom=true;reconnectAttempt=0;continueToFinal=false;if(refs.messages)refs.messages.replaceChildren();if(refs.interactions)refs.interactions.replaceChildren();if(refs.queue)refs.queue.open=false;if(refs.help)refs.help.open=false;if(refs.approvalSettings)refs.approvalSettings.open=false;}
  function mergeMessage(incoming){
    if(!validId(incoming?.id))return;
    const previous=messages.get(incoming.id);
    if(previous?.role==='assistant'&&terminal(previous.status)&&!terminal(incoming.status))return;
    const next={...previous,...incoming,content:text(incoming.content)};
    if(previous?.status==='streaming'&&incoming.status==='streaming'&&text(previous.content).startsWith(next.content))next.content=previous.content;
    messages.set(next.id,next);
  }
  function applySnapshot(value,{startedAt=deltaRevision}={}){
    if(value?.projectId!==work?.id||!Number.isSafeInteger(value.revision)||value.revision<0||value.conversation&&(!validId(value.conversation.id)||!providers.includes(value.conversation.provider))||value.running&&(!validId(value.running.id)||!providers.includes(value.running.provider)))throw new Error(tr('error'));
    if(snapshot&&value.revision<snapshot.revision)return;
    const next={...value};
    // A read begun before a newer stream event cannot clear its current run.
    if(startedAt!==deltaRevision&&snapshot)next.running=snapshot.running;
    snapshot=next;
    if(!next.running&&connection===tr('stopping'))connection='';
    for(const item of Array.isArray(value.messages)?value.messages:[])mergeMessage(item);
    const pending=unconfirmed.get(work.id);
    if(pending?.kind==='message'&&value.messages?.some(item=>item.requestId===pending.requestId)){
      unconfirmed.delete(work.id);writeErrors.delete(work.id);continueToFinal=false;if(drafts.get(work.id)?.trim()===pending.content)drafts.delete(work.id);if(refs.prompt.value.trim()===pending.content)refs.prompt.value='';
    }
    else if(pending?.kind==='open'&&value.conversation?.provider===pending.provider){unconfirmed.delete(work.id);writeErrors.delete(work.id);}
    else if(pending?.kind==='approval'&&value.conversation?.appApprovalSupported&&value.conversation.appApproval===pending.appApproval){unconfirmed.delete(work.id);writeErrors.delete(work.id);approvalDrafts.delete(work.id);}
    else if(pending?.kind==='interaction'&&(value.running?.id!==pending.runId||!value.running?.interactions?.some(item=>item.id===pending.interactionId))){unconfirmed.delete(work.id);writeErrors.delete(work.id);}
    else if(pending?.kind==='stop'&&value.running?.id!==pending.runId){unconfirmed.delete(work.id);writeErrors.delete(work.id);}
    else if(pending?.kind==='queue'&&value.queue?.items?.some(item=>item.requestId===pending.queueRequestId&&item.state!==pending.previousState)){unconfirmed.delete(work.id);writeErrors.delete(work.id);}
    render();
  }
  async function refresh({attach=false}={}){
    if(!host||!work||work.deletedAt)return;
    cancelRead();const own=epoch,id=work.id,sequence=serial,startedAt=deltaRevision;
    const Controller=host.ownerDocument.defaultView.AbortController;reader=new Controller();const controller=reader;let expired=false;
    readTimer=setTimeout(()=>{expired=true;controller.abort();},readTimeoutMs);loading=!snapshot;renderState();
    try{const value=await request(work.draft?'/api/synavique/health':url(id),undefined,{signal:controller.signal});if(!current(own,id)||sequence!==serial)return;
      // An unsaved work has no chat endpoint. Read shared CLI readiness without
      // creating a project, conversation, message or provider run.
      applySnapshot(work.draft?{projectId:id,revision:0,conversation:null,messages:[],running:false,providers:(Array.isArray(value.providers)?value.providers:[]).filter(item=>providers.includes(item.id)).map(item=>({id:item.id,installed:item.installed===true,authenticated:item.authenticated===true,supported:item.supported!==false,authMode:item.authMode}))}:value,{startedAt});error='';if(attach&&snapshot.conversation&&!stream)openStream();}
    catch(failure){if(current(own,id)&&sequence===serial&&(failure.name!=='AbortError'||expired))error=expired?tr('timeout'):failure.message;}
    finally{if(current(own,id)&&sequence===serial){clearTimeout(readTimer);readTimer=null;reader=null;loading=false;render();}}
  }
  function scheduleRefresh(){if(refreshTimer||!host)return;refreshTimer=setTimeout(()=>{refreshTimer=null;void refresh();},120);}
  function openStream(){
    closeStream();if(!host||!snapshot?.conversation||work?.deletedAt)return;
    const own=epoch,id=work.id,chatId=snapshot.conversation.id;
    const live=()=>current(own,id)&&snapshot?.conversation?.id===chatId;
    const factory=eventSourceFactory||((address)=>new host.ownerDocument.defaultView.EventSource(address));
    let source;try{source=factory(url(id)+'/events');}catch{connection=tr('offline');renderState();return;}
    stream=source;
    source.onopen=()=>{if(!live()||stream!==source)return;connection='';reconnectAttempt=0;renderState();scheduleRefresh();};
    source.onerror=()=>{
      if(!live()||stream!==source)return;source.close();stream=null;
      const delay=reconnectDelays[reconnectAttempt++];connection=tr(delay===undefined?'offline':'reconnecting');renderState();
      if(delay!==undefined)reconnectTimer=setTimeout(()=>{reconnectTimer=null;if(live())openStream();},delay);
    };
    const listen=(name,handler)=>source.addEventListener(name,event=>{if(!live()||stream!==source)return;let value;try{value=JSON.parse(event.data||'{}');}catch{return;}if(value.workId&&value.workId!==id||value.chatId&&value.chatId!==chatId)return;handler(value);});
    listen('changed',()=>{scheduleRefresh();onChanged(id);});
    listen('delta',value=>{
      if(!validId(value.messageId)||typeof value.text!=='string')return;
      const previous=messages.get(value.messageId),status=terminal(value.status)?value.status:'streaming';
      if(previous&&terminal(previous.status)&&!terminal(status))return;
      let content=text(previous?.content);
      if(typeof value.content==='string')content=value.content;
      else if(Number.isInteger(value.offset)&&Number.isInteger(value.endOffset)){
        if(value.offset<0||value.endOffset!==value.offset+value.text.length||value.offset>content.length){scheduleRefresh();return;}
        if(value.endOffset<=content.length)return;content+=value.text.slice(Math.max(0,content.length-value.offset));
      }else{scheduleRefresh();return;}
      deltaRevision++;mergeMessage({...previous,id:value.messageId,role:'assistant',provider:value.provider||snapshot.conversation.provider,content,status,seq:value.seq??previous?.seq??Number.MAX_SAFE_INTEGER});renderMessages();
    });
    listen('activity',value=>{if(!validId(value.messageId)||!validId(value.activity?.id))return;const item=messages.get(value.messageId);if(!item){scheduleRefresh();return;}const activities=new Map((item.activities||[]).map(activity=>[activity.id,activity]));activities.set(value.activity.id,value.activity);deltaRevision++;messages.set(item.id,{...item,activities:[...activities.values()]});renderMessages();});
    listen('running',value=>{if(!validId(value.runId))return;deltaRevision++;snapshot={...snapshot,running:{id:value.runId,provider:value.provider||value.currentProvider||snapshot.conversation.provider,interactions:Array.isArray(value.interactions)?value.interactions:[]}};renderState();renderInteractions();renderQueue();});
    listen('done',value=>{if(value.runId&&running()?.id&&value.runId!==running().id)return;deltaRevision++;snapshot={...snapshot,running:false};render();scheduleRefresh();onChanged(id);});
  }
  function renderMessages(){
    if(!host)return;const log=refs.log,top=log.scrollTop,follow=nearBottom,selection=host.ownerDocument.defaultView.getSelection?.();
    const items=[...messages.values()].sort((a,b)=>(a.seq??0)-(b.seq??0)),ids=new Set(items.map(item=>item.id));
    for(const [id,record]of messageNodes)if(!ids.has(id)){record.article.remove();messageNodes.delete(id);}
    let previous=null;
    for(const item of items){
      let record=messageNodes.get(item.id);
      if(!record){const article=node('article','fc-message'),heading=node('header','fc-message-heading'),author=node('strong'),status=node('span'),scope=node('small','fc-continuation-badge',tr('continueToFinal')),target=node('p','fc-message-target'),body=node('div','fc-message-body'),activity=node('details','fc-message-activities'),summary=node('summary','',tr('working')),activityList=node('ul');scope.title=tr('savedContinuationScope');heading.append(author,status,scope);activity.append(summary,activityList);article.append(heading,target,body,activity);record={article,author,status,scope,target,body,activity,activityList,content:null,mode:'',codeBlocks:[]};messageNodes.set(item.id,record);}
      record.article.dataset.messageId=item.id;record.article.dataset.role=item.role;record.author.textContent=item.role==='user'?tr('you'):item.role==='assistant'?providerName(item.provider):tr('system');
      const queued=item.execution?.queue,queueState=queueStates.has(queued?.state)?queued.state:queueItems().find(entry=>entry.messageId===item.id)?.state;
      record.status.textContent=queueStates.has(queueState)?tr('queue_'+queueState.replaceAll('-','_')):tr(item.status==='streaming'?'working':item.status==='cancelled'?'stopped':item.status==='error'?'failed':'complete');
      record.scope.hidden=apiBase!=='/api/director/projects'||item.execution?.continuationScope!=='complete-work';
      const savedTarget=queued?.target||item.execution?.target||item.target;record.target.textContent=savedTarget?.title?tr('queueTarget',{title:savedTarget.title}):'';record.target.hidden=!record.target.textContent;
      const mode=item.role==='assistant'&&terminal(item.status)?'markdown':'plain',content=text(item.content),selected=selection&&!selection.isCollapsed&&record.body.contains(selection.anchorNode);
      if(!selected&&(record.content!==content||record.mode!==mode)){
        if(mode==='plain'){if(record.mode==='plain'&&content.startsWith(record.content||'')&&record.body.firstChild?.nodeType===3)record.body.firstChild.appendData(content.slice(record.content.length));else record.body.textContent=content;record.codeBlocks=[];}
        else{const rendered=renderSynaviqueMarkdown(content,{copyLabel:tr('copy'),codeLabel:tr('code'),tableLabel:tr('table'),imageLabel:tr('image')});record.body.innerHTML=rendered.html;record.codeBlocks=rendered.codeBlocks;}
        record.content=content;record.mode=mode;
      }
      const activity=(item.activities||[]).filter(value=>text(value?.label));record.activity.hidden=!activity.length;const signature=JSON.stringify(activity.map(value=>[value.id,value.label]));
      if(record.activity.dataset.signature!==signature){record.activityList.replaceChildren(...activity.map(value=>node('li','',value.label)));record.activity.dataset.signature=signature;}
      const next=previous?previous.nextSibling:refs.messages.firstChild;if(next!==record.article)refs.messages.insertBefore(record.article,next);previous=record.article;
    }
    refs.empty.hidden=Boolean(items.length);if(follow)log.scrollTop=log.scrollHeight;else log.scrollTop=top;refs.latest.hidden=follow||!items.length;
  }
  function renderState(){
    if(!host)return;host.hidden=!work; if(!work)return;
    const conversation=snapshot?.conversation,available=(snapshot?.providers||[]).filter(item=>providers.includes(item.id));
    host.dataset.connected=String(Boolean(conversation));
    const supported=item=>item.supported!==false&&item.installed&&item.authenticated;
    const signature=JSON.stringify(available);if(refs.provider.dataset.signature!==signature){const selected=refs.provider.value;refs.provider.replaceChildren(...available.map(item=>{const option=node('option','',providerName(item.id)+(supported(item)?'':' · '+tr(item.supported===false?'unsupported':'unavailable')));option.value=item.id;option.disabled=!supported(item);return option;}));if(available.some(item=>item.id===selected&&supported(item)))refs.provider.value=selected;else refs.provider.value=available.find(supported)?.id||'';refs.provider.dataset.signature=signature;}
    refs.connection.hidden=Boolean(conversation);refs.provider.disabled=readOnly||busy()||loading||Boolean(work.deletedAt);refs.connect.disabled=readOnly||busy()||loading||!refs.provider.value||Boolean(work.deletedAt)||unconfirmed.has(work.id);refs.connect.textContent=busy()&&!conversation?tr('connecting'):tr('connect');
    const unsupported=available.find(item=>item.supported===false);
    refs.summary.textContent=work.deletedAt?tr('deleted'):loading?tr('loading'):conversation?tr('connected',{provider:providerName(conversation.provider)}):available.some(supported)?'':unsupported?tr('unsupportedProvider',{provider:providerName(unsupported.id)}):tr('missing');
    refs.summary.hidden=!refs.summary.textContent;
    const savedApproval=approvalMode(conversation?.appApproval),chosenApproval=approvalDrafts.get(work.id)??savedApproval;
    const approvalSupported=conversation?.appApprovalSupported===true,approvalEditable=approvalSupported&&ready();
    const approvalState=!conversation?tr('approvalNeedsConnection'):!approvalSupported?tr('approvalUnavailable'):tr('approvalMode_'+savedApproval);
    refs.approvalSettings.hidden=false;refs.approvalSettings.dataset.available=String(approvalSupported);refs.approvalSummary.setAttribute('aria-label',tr('approvalSummary',{mode:approvalState}));refs.approvalCurrent.textContent=approvalSupported?tr('approvalModeShort_'+savedApproval):approvalState;refs.approvalCurrent.title=approvalState;refs.approvalSummary.title=tr('approvalSummary',{mode:approvalState});refs.approvalMode.value=chosenApproval;
    refs.approvalStatus.textContent=!conversation?tr('approvalNeedsRoom'):!approvalSupported?tr('approvalUnsupported'):readOnly?tr('approvalReadOnly'):'';refs.approvalStatus.hidden=!refs.approvalStatus.textContent;
    refs.approvalMode.disabled=!approvalEditable;refs.approvalSave.disabled=!approvalEditable||chosenApproval===savedApproval;
    const selected=selectedTarget(),pending=pendingQueue();const targetLabel=selected?tr('discussTarget',{title:selected.title}):tr('wholeFilm');refs.target.textContent=selected&&filmLayout?selected.title:targetLabel;if(filmLayout){refs.targetBar.hidden=!selected;const icon={reference:'image',take:'video',assembly:'video',result:'video',sound:'music',evidence:'list',review:'list',decision:'list'}[selected?.kind]||'file';refs.targetIcon.src='/public/icons/'+icon+'.svg';}refs.target.title=targetLabel;refs.target.setAttribute('aria-label',targetLabel);refs.targetWarning.hidden=!selected?.stale;refs.clearTarget.hidden=!selected;
    refs.editor.hidden=!conversation;refs.prompt.disabled=!ready();refs.send.textContent=tr(running()?'queueMessage':'send');refs.send.disabled=!ready()||Boolean(selected?.stale)||pendingCount()>=8||!refs.prompt.value.trim();refs.stop.hidden=!running()&&!pending.some(item=>['accepted','queued','reviewing'].includes(item.state));refs.stop.disabled=readOnly||busy()||Boolean(work.deletedAt);
    const canContinue=continuationAvailable();if(!canContinue)continueToFinal=false;refs.continuation.hidden=!canContinue;refs.continuationInput.checked=continueToFinal;refs.continuationInput.disabled=!ready();
    refs.refresh.disabled=busy()||loading||Boolean(work.deletedAt);refs.notice.textContent=connection;refs.notice.hidden=!connection;refs.reconnect.hidden=!connection||Boolean(stream)||Boolean(reconnectTimer);refs.reconnect.disabled=busy();
    refs.error.textContent=error||writeErrors.get(work.id)||(unconfirmed.has(work.id)?tr('blocked'):pendingCount()>=8?tr('queueLimit'):'');refs.error.hidden=!refs.error.textContent;refs.retry.hidden=!unconfirmed.has(work.id);refs.retry.disabled=readOnly||busy()||loading||Boolean(work.deletedAt);host.setAttribute('aria-busy',String(loading));
  }
  function renderQueue(){
    if(refs.queueCount)refs.queueCount.textContent=String(queueItems().length);
    if(refs.queuePreview)refs.queuePreview.textContent=text(queueItems().find(item=>['accepted','queued','paused','needs-review'].includes(item.state))?.content).slice(0,120);
    if(!host)return;const items=queueItems().filter(item=>validId(item.requestId)&&queueStates.has(item.state)),signature=JSON.stringify([items,loading,Boolean(snapshot?.conversation),running()?.id||null,busy(),Boolean(work?.deletedAt),Boolean(selectedTarget()?.stale),selectedTarget()?.target,unconfirmed.has(work?.id)]);refs.queue.hidden=!items.length;if(refs.queue.dataset.signature===signature)return;refs.queue.dataset.signature=signature;refs.queueList.replaceChildren(...items.map(item=>{const card=node('div','fc-queue-item');card.dataset.queueRequestId=item.requestId;const state=node('strong','',tr('queue_'+item.state.replaceAll('-','_'))),title=node('span','',item.target?.title||tr('wholeFilm')),content=node('span','fc-queue-content',text(item.content).slice(0,160));card.append(state,title,content);if(apiBase==='/api/director/projects'&&item.continuationScope==='complete-work'){const scope=node('small','fc-continuation-badge',tr('continueToFinal'));scope.title=tr('savedContinuationScope');card.append(scope);}if(['paused','needs-review','queued','error'].includes(item.state)){const actions=node('div','fc-actions');if(['paused','needs-review'].includes(item.state)){const resume=button(tr(item.state==='needs-review'&&targetRef(item.target)&&selectedTarget()?'resumeSelected':'resumeQueue'),'queue');resume.dataset.queueRequestId=item.requestId;resume.dataset.decision='resume';resume.disabled=busy()||!ready()||Boolean(running())||Boolean(item.state==='needs-review'&&targetRef(item.target)&&!selectedTarget())||Boolean(selectedTarget()?.stale);actions.append(resume);}const dismiss=button(tr('dismissQueue'),'queue');dismiss.dataset.queueRequestId=item.requestId;dismiss.dataset.decision='dismiss';dismiss.disabled=busy()||!ready();actions.append(dismiss);card.append(actions);}return card;}));
  }
  function renderInteractions(){
    if(!host)return;const run=running(),items=(run?.interactions||[]).filter(item=>validId(item.id)&&item.runId===run.id&&['permission','question'].includes(item.kind)&&providers.includes(item.provider));const ids=new Set(items.map(item=>item.id));
    for(const[id,record]of interactionNodes)if(!ids.has(id)){record.card.remove();interactionNodes.delete(id);}
    for(const item of items){let record=interactionNodes.get(item.id);const signature=JSON.stringify(item);if(record&&record.signature!==signature){record.card.remove();interactionNodes.delete(item.id);record=null;}
      if(!record){const card=node('section','fc-interaction'),heading=node('strong','',text(item.title)||tr(item.kind==='permission'?'approval':'question'));card.dataset.interactionId=item.id;card.append(heading);if(text(item.toolName))card.append(node('code','',item.toolName));if(text(item.detail))card.append(node('p','',item.detail));record={card,item,signature,fields:[],error:''};
        for(const question of item.kind==='question'&&Array.isArray(item.questions)?item.questions.slice(0,4):[]){const label=node('label','fc-question'),caption=node('span','',text(question.question));label.append(caption);const options=(question.options||[]).filter(option=>text(option?.label));let choice,input;if(options.length){choice=node('select');const empty=node('option','',tr('choose'));empty.value='';choice.append(empty,...options.map(option=>{const entry=node('option','',option.label);entry.value=option.label;return entry;}));choice.setAttribute('aria-label',text(question.question));label.append(choice);}if(question.allowFreeText!==false){input=node('input');input.type='text';input.maxLength=2000;input.placeholder=tr('type');input.setAttribute('aria-label',text(question.question));label.append(input);}record.fields.push({id:question.id,choice,input});card.append(label);}
        const actions=node('div','fc-actions'),allow=button(tr(item.kind==='permission'?'allow':'answer'),'interaction'),deny=button(tr(item.kind==='permission'?'deny':'skip'),'interaction');allow.dataset.interactionId=deny.dataset.interactionId=item.id;allow.dataset.decision=item.kind==='permission'?'allow':'answer';deny.dataset.decision='deny';actions.append(allow,deny);card.append(actions);if(item.kind==='permission'){card.append(node('small','',tr('once')));record.approvalSettings=button(tr('approvalRemember'),'approval-settings');record.approvalSettings.classList.add('fc-approval-shortcut');card.append(record.approvalSettings);}record.status=node('p','fc-interaction-status');card.append(record.status);interactionNodes.set(item.id,record);refs.interactions.append(card);}
      if(record.approvalSettings)record.approvalSettings.hidden=!snapshot?.conversation?.appApprovalSupported;
      for(const control of record.card.querySelectorAll('button,input,select'))control.disabled=readOnly||busy()||Boolean(work.deletedAt)||unconfirmed.has(work.id);record.status.textContent=record.error;
    }refs.interactions.hidden=!items.length;if(filmLayout&&nearBottom)refs.log.scrollTop=refs.log.scrollHeight;
  }
  function render(){renderState();renderMessages();renderInteractions();renderQueue();}
  async function mutate(kind,body,endpoint='',pins={}){
    if(readOnly||!host||!work||work.draft||work.deletedAt||busy()||kind!=='stop'&&unconfirmed.has(work.id)&&!pins.retry)return;
    const own=epoch,id=work.id,token={kind,...body,...pins};writes.set(id,token);writeErrors.delete(id);cancelRead();error='';render();let sent=false;
    try{
      if(beforeWrite&&!pins.retry&&['open','message','queue'].includes(kind)){await beforeWrite({workId:id,kind});if(!current(own,id))return;const saved=await request(url(id));if(!current(own,id))return;applySnapshot(saved);if(Number.isSafeInteger(body.expectedRevision))body={...body,expectedRevision:snapshot.revision};}
      Object.assign(token,body,{requestBody:structuredClone(body),endpoint});sent=true;const value=await request(url(id)+endpoint,body);
      if(pins.retry)unconfirmed.delete(id);
      if(kind==='message'){if(!validId(value.runId)&&!(value.queued===true&&queueStates.has(value.state)&&value.requestId===body.requestId&&validId(value.messageId)))throw new Error(tr('unconfirmed'));drafts.delete(id);if(current(own,id)){refs.prompt.value='';continueToFinal=false;if(validId(value.runId))snapshot={...snapshot,running:{id:value.runId,provider:snapshot.conversation.provider,interactions:[]}};else connection=tr('queuedNotice');}}
      if(current(own,id)){if(kind==='open'){applySnapshot(value);openStream();}else if(kind==='approval'){approvalDrafts.delete(id);snapshot={...snapshot,conversation:{...snapshot.conversation,appApproval:value.appApproval}};connection=tr('approvalSaved');}else if(kind==='stop'&&(running()?.id===body.runId||body.runId===null&&!running()))connection=tr('stopping');else if(kind==='interaction'&&running()?.id===body.runId){const interactionId=decodeURIComponent(endpoint.slice(endpoint.lastIndexOf('/')+1));snapshot={...snapshot,running:{...running(),interactions:(running().interactions||[]).filter(item=>item.id!==interactionId)}};}}
    }catch(failure){const uncertain=sent&&(!failure.status||failure.status>=500),message=uncertain?tr('unconfirmed'):failure.message;writeErrors.set(id,message);if(uncertain&&!unconfirmed.has(id))unconfirmed.set(id,token);if(current(own,id))error=message;}
    finally{writes.delete(id);if(host&&work?.id===id){render();void refresh({attach:true});}}
  }
  function send(){if(!ready()||selectedTarget()?.stale||pendingCount()>=8||!refs.prompt.value.trim())return;const content=refs.prompt.value.trim(),requestId=host.ownerDocument.defaultView.crypto.randomUUID(),target=targetRef(selectedTarget()?.target);void mutate('message',{requestId,expectedRevision:snapshot.revision,content,...(target?{target}:{}),...(continuationAvailable()&&continueToFinal?{continuationScope:'complete-work'}:{})},'/messages');}
  async function connect(){
    const provider=refs.provider.value;
    if(readOnly||!work||busy()||loading||work.deletedAt||!snapshot?.providers?.some(item=>item.id===provider&&providers.includes(item.id)&&item.supported!==false&&item.installed&&item.authenticated))return;
    if(!work.draft){void mutate('open',{provider,expectedRevision:snapshot.revision});return;}
    if(typeof ensureWork!=='function')return;
    const pending={id:work.id,epoch,host};preparation=pending;cancelRead();renderState();
    try{
      const saved=await ensureWork({workId:pending.id,kind:'open'});
      if(preparation!==pending||!current(pending.epoch,pending.id)||host!==pending.host)return;
      if(!validId(saved?.id)||saved.draft||saved.deletedAt||!Number.isSafeInteger(saved.revision)||saved.revision<0)throw new Error(tr('error'));
      // The owner may acknowledge the same transient id while saving. Film
      // owners can instead return a newly assigned durable id. Neither path
      // permits a late acknowledgement to attach to a different selected work.
      preparation=null;update(saved);onChanged(saved.id);
      const own=epoch,id=work.id;await refresh();
      if(!current(own,id)||!snapshot||snapshot.conversation||busy()||unconfirmed.has(id))return;
      if(!snapshot.providers?.some(item=>item.id===provider&&providers.includes(item.id)&&item.supported!==false&&item.installed&&item.authenticated))return;
      void mutate('open',{provider,expectedRevision:snapshot.revision});
    }catch(failure){if(preparation===pending&&current(pending.epoch,pending.id)){error=failure.message;renderState();}}
    finally{if(preparation===pending){preparation=null;if(current(pending.epoch,pending.id))renderState();}}
  }
  function queueAction(requestId,decision){const item=queueItems().find(entry=>entry.requestId===requestId);if(!ready()||!item||!['resume','dismiss'].includes(decision))return;if(decision==='resume'&&(running()||!['paused','needs-review'].includes(item.state)||selectedTarget()?.stale||item.state==='needs-review'&&targetRef(item.target)&&!selectedTarget()))return;const target=decision==='resume'&&item.state==='needs-review'&&targetRef(item.target)?targetRef(selectedTarget()?.target):null;void mutate('queue',{decision,expectedRevision:snapshot.revision,...(target?{target}:{})},'/queue/'+encodeURIComponent(requestId),{queueRequestId:requestId,previousState:item.state});}
  function setTarget(selection){if(!host||!work||selection&&selection.projectId!==work.id)return;if(!selection){targets.delete(work.id);}else{const target=targetRef(selection.target);if(!target)return;targets.set(work.id,{target,title:text(selection.title)||tr('wholeFilm'),kind:selection.kind,stale:Boolean(selection.stale)});}renderState();renderQueue();}
  function reply(id,decision){const record=interactionNodes.get(id),item=record?.item,run=running();if(!ready()||!item||item.runId!==run?.id)return;const body={runId:run.id,decision};if(decision==='answer'){body.answers=Object.fromEntries(record.fields.map(field=>[field.id,field.input?.value.trim()||field.choice?.value||'']));if(!record.fields.length||Object.values(body.answers).some(value=>!value)){record.error=tr('required');renderInteractions();return;}}void mutate('interaction',body,'/interactions/'+encodeURIComponent(id),{interactionId:id});}
  function update(project){
    if(!host)return;const next=validId(project?.id)?{id:project.id,revision:project.revision,deletedAt:project.deletedAt||null,draft:project.draft===true}:null;
    if(work?.id===next?.id&&work?.deletedAt===next?.deletedAt&&(work?.draft===next?.draft||preparation?.id===work?.id)){const changed=next?.revision!==work?.revision;work=next;renderState();if(!preparation&&changed&&snapshot&&Number.isSafeInteger(next?.revision)&&next.revision>snapshot.revision)scheduleRefresh();return;}
    preparation=null;if(work)drafts.set(work.id,refs.prompt.value);resetView();work=next;refs.prompt.value=work?drafts.get(work.id)||'':'';render();if(work&&!work.deletedAt)void refresh({attach:true});
  }
  function unmount(){preparation=null;if(work&&refs.prompt)drafts.set(work.id,refs.prompt.value);resetView();listeners?.abort();host=null;refs={};work=null;}
  function mount(element){
    unmount();host=element;host.classList.add('director-film-chat');const doc=host.ownerDocument;listeners=new doc.defaultView.AbortController();
    const heading=node('header','fc-heading'),copy=node('div','fc-heading-copy'),title=node('h2','',tr('title'));refs.summary=node('p','fc-summary');copy.append(title,refs.summary);
    refs.connection=node('div','fc-connect');const label=node('label','',tr('provider'));refs.provider=node('select');label.append(refs.provider);refs.connect=button(tr('connect'),'connect');refs.connection.append(label,refs.connect);
    const tools=node('div','fc-tools');refs.refresh=button('','refresh');refs.refresh.setAttribute('aria-label',tr('refresh'));refs.refresh.title=tr('refresh');const refreshIcon=node('img','icon');refreshIcon.src='/public/icons/refresh-cw.svg';refreshIcon.alt='';refs.refresh.append(refreshIcon);
    refs.help=node('details','fc-help');const helpToggle=node('summary','fc-icon-control'),helpIcon=node('img','icon'),scope=node('p','fc-scope',tr('scope'));helpToggle.setAttribute('aria-label',tr('about'));helpToggle.title=tr('about');helpIcon.src='/public/icons/circle-info.svg';helpIcon.alt='';helpToggle.append(helpIcon);refs.help.append(helpToggle,scope);tools.append(refs.help,refs.refresh);heading.append(copy,tools);
    refs.reconnect=button(tr('reconnect'),'reconnect');refs.notice=node('p','fc-notice');refs.notice.setAttribute('role','status');refs.error=node('p','fc-error');refs.error.setAttribute('role','alert');refs.retry=button(tr('retryRequest'),'retry-request');
    refs.log=node('div','fc-log');refs.log.tabIndex=0;refs.log.setAttribute('role','log');refs.log.setAttribute('aria-label',tr('title'));refs.messages=node('div','fc-messages');refs.empty=node('p','fc-empty',tr('empty'));refs.log.append(refs.empty,refs.messages);refs.latest=button(tr('latest'),'latest');refs.interactions=node('div','fc-interactions');
    refs.queue=node('details','fc-queue');const queueHeading=node('summary','',tr('queueTitle'));refs.queueCount=node('span','fc-queue-count');queueHeading.append(refs.queueCount);refs.queue.append(queueHeading);refs.queueList=node('div','fc-queue-list');refs.queueList.tabIndex=0;refs.queueList.setAttribute('aria-label',tr('queueTitle'));refs.queue.append(refs.queueList);
    refs.approvalSettings=node('details','fc-approval-settings');refs.approvalSummary=node('summary');const approvalIcon=node('img','icon'),approvalTitle=node('span','fc-approval-title',tr('approvalCompactTitle'));approvalIcon.src='/public/icons/sliders-horizontal.svg';approvalIcon.alt='';refs.approvalCurrent=node('span','fc-approval-current');refs.approvalSummary.append(approvalIcon,approvalTitle,refs.approvalCurrent);refs.approvalSettings.append(refs.approvalSummary);const approvalBody=node('div','fc-approval-body'),approvalLabel=node('label','',tr('approvalPolicy'));refs.approvalStatus=node('p','fc-approval-status');refs.approvalStatus.setAttribute('role','status');refs.approvalMode=node('select');refs.approvalMode.setAttribute('aria-label',tr('approvalSetting'));for(const mode of ['ask','read','actions']){const option=node('option','',tr('approvalMode_'+mode));option.value=mode;refs.approvalMode.append(option);}approvalLabel.append(refs.approvalMode);refs.approvalSave=button(tr('approvalSave'),'save-approval');approvalBody.append(refs.approvalStatus,approvalLabel,node('p','fc-approval-scope',tr('approvalScope')),node('p','fc-approval-scope',tr('approvalNext')),refs.approvalSave);refs.approvalSettings.append(approvalBody);refs.approvalMode.addEventListener('change',()=>{if(ready()&&snapshot?.conversation?.appApprovalSupported===true)approvalDrafts.set(work.id,approvalMode(refs.approvalMode.value));renderState();},{signal:listeners.signal});
    refs.editor=node('form','fc-editor');const promptLabel=node('label','sr-only',tr('prompt'));refs.prompt=node('textarea');refs.prompt.rows=2;refs.prompt.maxLength=16000;refs.prompt.placeholder=tr('placeholder');refs.prompt.setAttribute('aria-label',tr('prompt'));promptLabel.append(refs.prompt);const targetBar=node('div','fc-target-bar');refs.targetBar=targetBar;refs.target=node('span','fc-target');refs.clearTarget=button(tr('clearTarget'),'clear-target');if(filmLayout){refs.clearTarget.classList.add('fc-clear-target-icon');refs.clearTarget.textContent='';refs.clearTarget.setAttribute('aria-label',tr('clearTarget'));refs.clearTarget.title=tr('clearTarget');const icon=node('img','icon');icon.src='/public/icons/x.svg';icon.alt='';refs.clearTarget.append(icon);}if(filmLayout){const chip=node('div','fc-target-chip');refs.targetIcon=node('img','fc-target-icon icon');refs.targetIcon.alt='';chip.append(refs.targetIcon,refs.target,refs.clearTarget);targetBar.append(chip);}else targetBar.append(refs.target,refs.clearTarget);refs.targetWarning=node('p','fc-target-warning',tr('targetChanged'));const actions=node('div','fc-actions');refs.continuation=node('label','fc-continuation-control');refs.continuation.title=tr('continueToFinalHint');refs.continuationInput=node('input');refs.continuationInput.type='checkbox';refs.continuationInput.dataset.fcContinuation='';refs.continuation.append(refs.continuationInput,node('span','',tr('continueToFinal')));refs.send=button(tr('send'),'send');refs.stop=button(tr('stop'),'stop');actions.append(refs.continuation,refs.send,refs.stop);refs.editor.append(targetBar,refs.targetWarning,promptLabel,refs.prompt,actions);
    if(filmLayout){host.classList.add('fc-film-layout');const composer=node('div','fc-composer');composer.append(refs.prompt,actions);refs.editor.append(composer);refs.log.append(refs.interactions);refs.queuePreview=node('span','fc-queue-preview');queueHeading.append(refs.queuePreview);}
    host.replaceChildren(heading,refs.approvalSettings,refs.connection,refs.reconnect,refs.notice,refs.error,refs.retry,refs.log,refs.latest,...(filmLayout?[]:[refs.interactions]),refs.queue,refs.editor);
    refs.interactions.addEventListener('click',event=>{const control=event.target.closest('[data-fc-action="approval-settings"]');if(control&&!control.disabled&&snapshot?.conversation?.appApprovalSupported)refs.approvalSettings.open=true;},{signal:listeners.signal});
    const options={signal:listeners.signal};host.addEventListener('click',event=>{const control=event.target.closest('button');if(!control||control.disabled)return;const action=control.dataset.fcAction;if(action==='connect'){void connect();}else if(action==='retry-request'){const pending=unconfirmed.get(work?.id);if(pending?.requestBody)void mutate(pending.kind,structuredClone(pending.requestBody),pending.endpoint||'',{...pending,retry:true});}else if(action==='send')send();else if(action==='save-approval'){if(ready()&&snapshot.conversation?.appApprovalSupported)void mutate('approval',{appApproval:approvalMode(refs.approvalMode.value)},'/approvals');}else if(action==='stop'){if(running()||pendingQueue().some(item=>['accepted','queued','reviewing'].includes(item.state)))void mutate('stop',{runId:running()?.id||null},'/stop');}else if(action==='clear-target'){setTarget(null);onClearTarget();}else if(action==='queue')queueAction(control.dataset.queueRequestId,control.dataset.decision);else if(action==='refresh')void refresh({attach:true});else if(action==='reconnect'){reconnectAttempt=0;void refresh({attach:true});}else if(action==='latest'){nearBottom=true;refs.log.scrollTop=refs.log.scrollHeight;refs.latest.hidden=true;}else if(action==='interaction')reply(control.dataset.interactionId,control.dataset.decision);else if(control.dataset.synAction==='copy-code'){const article=control.closest('[data-message-id]'),content=messageNodes.get(article?.dataset.messageId)?.codeBlocks[Number(control.dataset.codeIndex)]?.content;if(content!==undefined)void doc.defaultView.navigator.clipboard?.writeText(content).then(()=>{control.textContent=tr('copied');},()=>{control.textContent=tr('copyFailed');});}},{signal:listeners.signal});
    refs.continuationInput.addEventListener('change',()=>{continueToFinal=continuationAvailable()&&refs.continuationInput.checked;renderState();},options);refs.prompt.addEventListener('input',()=>{if(work)drafts.set(work.id,refs.prompt.value);renderState();},options);refs.editor.addEventListener('submit',event=>{event.preventDefault();send();},options);refs.prompt.addEventListener('keydown',event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&!event.isComposing){event.preventDefault();send();}},options);refs.log.addEventListener('scroll',()=>{nearBottom=refs.log.scrollHeight-refs.log.scrollTop-refs.log.clientHeight<90;refs.latest.hidden=nearBottom||!messages.size;},options);render();
  }
  function prefillMessage(value){if(!host||!work||work.deletedAt||readOnly||typeof value!=='string'||value.length>16000||refs.prompt.value.trim())return false;refs.prompt.value=value;drafts.set(work.id,value);renderState();return true;}
  return {mount,update,unmount,refresh,setTarget,prefillMessage};
}
