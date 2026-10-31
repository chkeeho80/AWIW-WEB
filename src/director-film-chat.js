import {t} from './i18n.js';
import './locales/director-film-chat.js';
import {renderSynaviqueMarkdown} from './synavique-markdown.js';

const tr=(key,values)=>t('directorFilmChat.'+key,values);
const text=value=>typeof value==='string'?value:'';
const terminal=status=>['complete','error','cancelled'].includes(status);
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);
const providerName=id=>id==='claude'?'Claude':id==='codex'?'Codex':tr('system');
const providers=['codex','claude'];

// This controller owns one work-bound view. Entering it only reads saved state;
// opening a conversation, sending and approvals require an explicit action.
export function createDirectorFilmChat({fetcher=(...args)=>fetch(...args),eventSourceFactory,readTimeoutMs=8000,reconnectDelays=[4000,8000,16000],onChanged=()=>{}}={}) {
  let host,refs={},listeners,reader,stream,readTimer,refreshTimer,reconnectTimer,epoch=0,serial=0,deltaRevision=0,reconnectAttempt=0;
  let work=null,snapshot=null,messages=new Map(),messageNodes=new Map(),interactionNodes=new Map(),loading=false,nearBottom=true,connection='',error='';
  const drafts=new Map(),writes=new Map(),unconfirmed=new Map(),writeErrors=new Map();
  const node=(tag,className='',value='')=>{const element=host.ownerDocument.createElement(tag);element.className=className;element.textContent=value;return element;};
  const current=(own,id)=>Boolean(host&&epoch===own&&work?.id===id&&!work.deletedAt);
  const url=(id=work?.id)=>'/api/director/projects/'+encodeURIComponent(id)+'/chat';
  const running=()=>snapshot?.running||false;
  const busy=()=>Boolean(work&&writes.has(work.id));
  const ready=()=>Boolean(work&&!work.deletedAt&&snapshot?.conversation&&!loading&&!busy()&&!unconfirmed.has(work.id));
  const button=(label,action)=>{const result=node('button','button',label);result.type='button';result.dataset.fcAction=action;return result;};

  async function request(address,body,{signal}={}) {
    const response=await fetcher(address,{...(signal?{signal}:{}),headers:{'X-AWIW-Request':'1',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
    const value=await response.json();
    if(!response.ok){const failure=new Error(response.status===429?tr('limited'):response.status===401?tr('unauthorized'):value?.error?.message||tr('error'));failure.status=response.status;failure.code=value?.error?.code;throw failure;}
    return value;
  }
  function closeStream(){stream?.close();stream=null;clearTimeout(reconnectTimer);reconnectTimer=null;clearTimeout(refreshTimer);refreshTimer=null;}
  function cancelRead(){serial++;reader?.abort();reader=null;clearTimeout(readTimer);readTimer=null;}
  function resetView(){closeStream();cancelRead();epoch++;snapshot=null;messages.clear();messageNodes.clear();interactionNodes.clear();loading=false;connection='';error='';nearBottom=true;reconnectAttempt=0;if(refs.messages)refs.messages.replaceChildren();if(refs.interactions)refs.interactions.replaceChildren();}
  function mergeMessage(incoming){
    if(!validId(incoming?.id))return;
    const previous=messages.get(incoming.id);
    if(previous&&terminal(previous.status)&&!terminal(incoming.status))return;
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
    for(const item of Array.isArray(value.messages)?value.messages:[])mergeMessage(item);
    const pending=unconfirmed.get(work.id);
    if(pending?.kind==='message'&&value.messages?.some(item=>item.requestId===pending.requestId)){
      unconfirmed.delete(work.id);writeErrors.delete(work.id);if(drafts.get(work.id)?.trim()===pending.content)drafts.delete(work.id);if(refs.prompt.value.trim()===pending.content)refs.prompt.value='';
    }
    else if(pending?.kind==='open'&&value.conversation?.provider===pending.provider){unconfirmed.delete(work.id);writeErrors.delete(work.id);}
    else if(pending?.kind==='interaction'&&(value.running?.id!==pending.runId||!value.running?.interactions?.some(item=>item.id===pending.interactionId))){unconfirmed.delete(work.id);writeErrors.delete(work.id);}
    else if(pending?.kind==='stop'&&value.running?.id!==pending.runId){unconfirmed.delete(work.id);writeErrors.delete(work.id);}
    render();
  }
  async function refresh({attach=false}={}){
    if(!host||!work||work.deletedAt)return;
    cancelRead();const own=epoch,id=work.id,sequence=serial,startedAt=deltaRevision;
    const Controller=host.ownerDocument.defaultView.AbortController;reader=new Controller();const controller=reader;let expired=false;
    readTimer=setTimeout(()=>{expired=true;controller.abort();},readTimeoutMs);loading=!snapshot;renderState();
    try{const value=await request(url(id),undefined,{signal:controller.signal});if(!current(own,id)||sequence!==serial)return;applySnapshot(value,{startedAt});error='';if(attach&&snapshot.conversation&&!stream)openStream();}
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
    listen('changed',()=>scheduleRefresh());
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
    listen('running',value=>{if(!validId(value.runId))return;deltaRevision++;snapshot={...snapshot,running:{id:value.runId,provider:value.provider||value.currentProvider||snapshot.conversation.provider,interactions:Array.isArray(value.interactions)?value.interactions:[]}};renderState();renderInteractions();});
    listen('done',value=>{if(value.runId&&running()?.id&&value.runId!==running().id)return;deltaRevision++;snapshot={...snapshot,running:false};render();scheduleRefresh();onChanged(id);});
  }
  function renderMessages(){
    if(!host)return;const log=refs.log,top=log.scrollTop,follow=nearBottom,selection=host.ownerDocument.defaultView.getSelection?.();
    const items=[...messages.values()].sort((a,b)=>(a.seq??0)-(b.seq??0)),ids=new Set(items.map(item=>item.id));
    for(const [id,record]of messageNodes)if(!ids.has(id)){record.article.remove();messageNodes.delete(id);}
    let previous=null;
    for(const item of items){
      let record=messageNodes.get(item.id);
      if(!record){const article=node('article','fc-message'),heading=node('header','fc-message-heading'),author=node('strong'),status=node('span'),body=node('div','fc-message-body'),activity=node('details','fc-message-activities'),summary=node('summary','',tr('working')),activityList=node('ul');heading.append(author,status);activity.append(summary,activityList);article.append(heading,body,activity);record={article,author,status,body,activity,activityList,content:null,mode:'',codeBlocks:[]};messageNodes.set(item.id,record);}
      record.article.dataset.messageId=item.id;record.article.dataset.role=item.role;record.author.textContent=item.role==='user'?tr('you'):item.role==='assistant'?providerName(item.provider):tr('system');
      record.status.textContent=tr(item.status==='streaming'?'working':item.status==='cancelled'?'stopped':item.status==='error'?'failed':'complete');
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
    const supported=item=>item.supported!==false&&item.installed&&item.authenticated;
    const signature=JSON.stringify(available);if(refs.provider.dataset.signature!==signature){const selected=refs.provider.value;refs.provider.replaceChildren(...available.map(item=>{const option=node('option','',providerName(item.id)+(supported(item)?'':' · '+tr(item.supported===false?'unsupported':'unavailable')));option.value=item.id;option.disabled=!supported(item);return option;}));if(available.some(item=>item.id===selected&&supported(item)))refs.provider.value=selected;else refs.provider.value=available.find(supported)?.id||'';refs.provider.dataset.signature=signature;}
    refs.connection.hidden=Boolean(conversation);refs.provider.disabled=busy()||loading||Boolean(work.deletedAt);refs.connect.disabled=busy()||loading||!refs.provider.value||Boolean(work.deletedAt)||unconfirmed.has(work.id);refs.connect.textContent=busy()&&!conversation?tr('connecting'):tr('connect');
    const unsupported=available.find(item=>item.supported===false);
    refs.summary.textContent=work.deletedAt?tr('deleted'):loading?tr('loading'):conversation?tr('connected',{provider:providerName(conversation.provider)}):available.some(supported)?tr('noConnection'):unsupported?tr('unsupportedProvider',{provider:providerName(unsupported.id)}):tr('missing');
    refs.editor.hidden=!conversation;refs.prompt.disabled=!ready()||Boolean(running());refs.send.disabled=!ready()||Boolean(running())||!refs.prompt.value.trim();refs.stop.hidden=!running();refs.stop.disabled=!running()||busy()||Boolean(work.deletedAt);
    refs.refresh.disabled=busy()||loading||Boolean(work.deletedAt);refs.notice.textContent=connection;refs.notice.hidden=!connection;refs.reconnect.hidden=!connection||Boolean(stream)||Boolean(reconnectTimer);refs.reconnect.disabled=busy();
    refs.error.textContent=error||writeErrors.get(work.id)||(unconfirmed.has(work.id)?tr('blocked'):'');refs.error.hidden=!refs.error.textContent;host.setAttribute('aria-busy',String(loading));
  }
  function renderInteractions(){
    if(!host)return;const run=running(),items=(run?.interactions||[]).filter(item=>validId(item.id)&&item.runId===run.id&&['permission','question'].includes(item.kind)&&providers.includes(item.provider));const ids=new Set(items.map(item=>item.id));
    for(const[id,record]of interactionNodes)if(!ids.has(id)){record.card.remove();interactionNodes.delete(id);}
    for(const item of items){let record=interactionNodes.get(item.id);const signature=JSON.stringify(item);if(record&&record.signature!==signature){record.card.remove();interactionNodes.delete(item.id);record=null;}
      if(!record){const card=node('section','fc-interaction'),heading=node('strong','',text(item.title)||tr(item.kind==='permission'?'approval':'question'));card.dataset.interactionId=item.id;card.append(heading);if(text(item.toolName))card.append(node('code','',item.toolName));if(text(item.detail))card.append(node('p','',item.detail));record={card,item,signature,fields:[],error:''};
        for(const question of item.kind==='question'&&Array.isArray(item.questions)?item.questions.slice(0,4):[]){const label=node('label','fc-question'),caption=node('span','',text(question.question));label.append(caption);const options=(question.options||[]).filter(option=>text(option?.label));let choice,input;if(options.length){choice=node('select');const empty=node('option','',tr('choose'));empty.value='';choice.append(empty,...options.map(option=>{const entry=node('option','',option.label);entry.value=option.label;return entry;}));choice.setAttribute('aria-label',text(question.question));label.append(choice);}if(question.allowFreeText!==false){input=node('input');input.type='text';input.maxLength=2000;input.placeholder=tr('type');input.setAttribute('aria-label',text(question.question));label.append(input);}record.fields.push({id:question.id,choice,input});card.append(label);}
        const actions=node('div','fc-actions'),allow=button(tr(item.kind==='permission'?'allow':'answer'),'interaction'),deny=button(tr(item.kind==='permission'?'deny':'skip'),'interaction');allow.dataset.interactionId=deny.dataset.interactionId=item.id;allow.dataset.decision=item.kind==='permission'?'allow':'answer';deny.dataset.decision='deny';actions.append(allow,deny);card.append(actions);if(item.kind==='permission')card.append(node('small','',tr('once')));record.status=node('p','fc-interaction-status');card.append(record.status);interactionNodes.set(item.id,record);refs.interactions.append(card);}
      for(const control of record.card.querySelectorAll('button,input,select'))control.disabled=busy()||Boolean(work.deletedAt)||unconfirmed.has(work.id);record.status.textContent=record.error;
    }refs.interactions.hidden=!items.length;
  }
  function render(){renderState();renderMessages();renderInteractions();}
  async function mutate(kind,body,endpoint='',pins={}){
    if(!host||!work||work.deletedAt||busy()||kind!=='stop'&&unconfirmed.has(work.id))return;
    const own=epoch,id=work.id,token={kind,...body,...pins};writes.set(id,token);writeErrors.delete(id);cancelRead();error='';render();
    try{
      const value=await request(url(id)+endpoint,body);
      if(kind==='message'){if(!validId(value.runId))throw new Error(tr('unconfirmed'));drafts.delete(id);if(current(own,id)){refs.prompt.value='';snapshot={...snapshot,running:{id:value.runId,provider:snapshot.conversation.provider,interactions:[]}};}}
      if(current(own,id)){if(kind==='open'){applySnapshot(value);openStream();}else if(kind==='stop'&&running()?.id===body.runId)connection=tr('stopping');else if(kind==='interaction'&&running()?.id===body.runId){const interactionId=decodeURIComponent(endpoint.slice(endpoint.lastIndexOf('/')+1));snapshot={...snapshot,running:{...running(),interactions:(running().interactions||[]).filter(item=>item.id!==interactionId)}};}}
    }catch(failure){const message=failure.status?failure.message:tr('unconfirmed');writeErrors.set(id,message);if(!failure.status&&!unconfirmed.has(id))unconfirmed.set(id,token);if(current(own,id))error=message;}
    finally{writes.delete(id);if(host&&work?.id===id){render();void refresh({attach:true});}}
  }
  function send(){if(!ready()||running()||!refs.prompt.value.trim())return;const content=refs.prompt.value.trim(),requestId=host.ownerDocument.defaultView.crypto.randomUUID();void mutate('message',{requestId,expectedRevision:snapshot.revision,content},'/messages');}
  function reply(id,decision){const record=interactionNodes.get(id),item=record?.item,run=running();if(!ready()||!item||item.runId!==run?.id)return;const body={runId:run.id,decision};if(decision==='answer'){body.answers=Object.fromEntries(record.fields.map(field=>[field.id,field.input?.value.trim()||field.choice?.value||'']));if(!record.fields.length||Object.values(body.answers).some(value=>!value)){record.error=tr('required');renderInteractions();return;}}void mutate('interaction',body,'/interactions/'+encodeURIComponent(id),{interactionId:id});}
  function update(project){
    if(!host)return;const next=validId(project?.id)?{id:project.id,revision:project.revision,deletedAt:project.deletedAt||null}:null;
    if(work?.id===next?.id&&work?.deletedAt===next?.deletedAt){const changed=next?.revision!==work?.revision;work=next;renderState();if(changed&&snapshot&&Number.isSafeInteger(next?.revision)&&next.revision>snapshot.revision)scheduleRefresh();return;}
    if(work)drafts.set(work.id,refs.prompt.value);resetView();work=next;refs.prompt.value=work?drafts.get(work.id)||'':'';render();if(work&&!work.deletedAt)void refresh({attach:true});
  }
  function unmount(){if(work&&refs.prompt)drafts.set(work.id,refs.prompt.value);resetView();listeners?.abort();host=null;refs={};work=null;}
  function mount(element){
    unmount();host=element;host.classList.add('director-film-chat');const doc=host.ownerDocument;listeners=new doc.defaultView.AbortController();
    const heading=node('header','fc-heading'),title=node('h2','',tr('title')),badge=node('span','fc-badge',tr('preview'));heading.append(title,badge);const scope=node('p','fc-scope',tr('scope'));refs.summary=node('p','fc-summary');
    refs.connection=node('div','fc-connect');const label=node('label','',tr('provider'));refs.provider=node('select');label.append(refs.provider);refs.connect=button(tr('connect'),'connect');refs.connection.append(label,refs.connect);
    const tools=node('div','fc-tools');refs.refresh=button(tr('refresh'),'refresh');refs.reconnect=button(tr('reconnect'),'reconnect');tools.append(refs.refresh,refs.reconnect);refs.notice=node('p','fc-notice');refs.notice.setAttribute('role','status');refs.error=node('p','fc-error');refs.error.setAttribute('role','alert');
    refs.log=node('div','fc-log');refs.log.setAttribute('role','log');refs.log.setAttribute('aria-label',tr('title'));refs.messages=node('div','fc-messages');refs.empty=node('p','fc-empty',tr('empty'));refs.log.append(refs.empty,refs.messages);refs.latest=button(tr('latest'),'latest');refs.interactions=node('div','fc-interactions');
    refs.editor=node('form','fc-editor');const promptLabel=node('label','sr-only',tr('prompt'));refs.prompt=node('textarea');refs.prompt.rows=3;refs.prompt.maxLength=16000;refs.prompt.placeholder=tr('placeholder');refs.prompt.setAttribute('aria-label',tr('prompt'));promptLabel.append(refs.prompt);const actions=node('div','fc-actions');refs.send=button(tr('send'),'send');refs.stop=button(tr('stop'),'stop');actions.append(refs.send,refs.stop);refs.editor.append(promptLabel,refs.prompt,actions);
    host.replaceChildren(heading,scope,refs.summary,refs.connection,tools,refs.notice,refs.error,refs.log,refs.latest,refs.interactions,refs.editor);
    const options={signal:listeners.signal};host.addEventListener('click',event=>{const control=event.target.closest('button');if(!control||control.disabled)return;const action=control.dataset.fcAction;if(action==='connect'){if(!snapshot?.providers?.some(item=>item.id===refs.provider.value&&providers.includes(item.id)&&item.supported!==false&&item.installed&&item.authenticated))return;void mutate('open',{provider:refs.provider.value,expectedRevision:snapshot.revision});}else if(action==='send')send();else if(action==='stop'){if(running())void mutate('stop',{runId:running().id},'/stop');}else if(action==='refresh')void refresh({attach:true});else if(action==='reconnect'){reconnectAttempt=0;void refresh({attach:true});}else if(action==='latest'){nearBottom=true;refs.log.scrollTop=refs.log.scrollHeight;refs.latest.hidden=true;}else if(action==='interaction')reply(control.dataset.interactionId,control.dataset.decision);else if(control.dataset.synAction==='copy-code'){const article=control.closest('[data-message-id]'),content=messageNodes.get(article?.dataset.messageId)?.codeBlocks[Number(control.dataset.codeIndex)]?.content;if(content!==undefined)void doc.defaultView.navigator.clipboard?.writeText(content).then(()=>{control.textContent=tr('copied');},()=>{control.textContent=tr('copyFailed');});}},{signal:listeners.signal});
    refs.prompt.addEventListener('input',()=>{if(work)drafts.set(work.id,refs.prompt.value);renderState();},options);refs.editor.addEventListener('submit',event=>{event.preventDefault();send();},options);refs.prompt.addEventListener('keydown',event=>{if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&!event.isComposing){event.preventDefault();send();}},options);refs.log.addEventListener('scroll',()=>{nearBottom=refs.log.scrollHeight-refs.log.scrollTop-refs.log.clientHeight<90;refs.latest.hidden=nearBottom||!messages.size;},options);render();
  }
  return {mount,update,unmount,refresh};
}
