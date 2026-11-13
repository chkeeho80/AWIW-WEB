const clientId=value=>typeof value==='string'&&/^[A-Za-z0-9._~-]{1,512}$/.test(value);
export function recordActor(item={},detail={},locale='en') {
  const ko=locale==='ko',actor=item.actor||detail.actor;
  if(actor?.kind==='oauth'&&clientId(actor.clientId))return {
    title:({claude:'Claude web',grok:'Grok web',gemini:'Gemini web'})[actor.provider]||(ko?'연결된 MCP 앱':'Connected MCP app'),
    subtitle:'client '+actor.clientId,clientId:actor.clientId,claimed:actor.clientNameSelfReported||'',kind:'oauth'
  };
  if(actor?.kind==='managed-tunnel'&&actor.provider==='chatgpt')return {title:'ChatGPT',subtitle:ko?'관리되는 웹 연결':'Managed web connection',kind:'managed-tunnel'};
  if(actor?.kind==='native-subscription')return {title:'Codex',subtitle:ko?'작품 전용 대화':'Native work conversation',kind:'native-subscription'};
  return {title:item.domain==='mcp'?(ko?'외부 AI':'External AI'):'AWIW',subtitle:ko?'실행 주체 기록 없음':'Origin not recorded',kind:'unrecorded'};
}
export function recordResult(item={},locale='en') {
  const ko=locale==='ko';
  if(item.taskFollowUp==='later-start-observed')return {label:ko?'이후 서버 시작 확인':'Later server start observed',tone:'neutral',uncertain:false};
  if(item.observationStatus==='disconnected'||item.domain==='mcp'&&item.status==='interrupted')return {label:ko?'결과 불확실':'Result unconfirmed',tone:'attention',uncertain:true};
  if(item.domain==='mcp'&&[401,403].includes(item.responseStatusCode))return {label:ko?'거부됨':'Denied',tone:'failed',uncertain:false};
  return null;
}
export function recordTabs(view,state,locale='en') {
  const ko=locale==='ko',scope=state.scope||'';
  return [
    {id:'tasks',label:ko?'작업':'Tasks',href:'#tasks/all',active:view==='tasks'},
    {id:'activity',label:ko?'활동':'Activity',href:'#activity/all',active:view==='history'&&!['mcp-calls','folder-sync-failures'].includes(scope)},
    {id:'ai',label:ko?'AI 연결 실행':'AI connections',href:'#activity/all?scope=mcp-calls',active:view==='history'&&scope==='mcp-calls'},
    {id:'sync',label:ko?'폴더 동기화 실패':'Folder sync issues',href:'#activity/all?scope=folder-sync-failures',active:view==='history'&&scope==='folder-sync-failures'}
  ];
}
