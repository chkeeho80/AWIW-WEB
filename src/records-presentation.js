export function recordTabs(view,state,locale='en') {
  const ko=locale==='ko',scope=state.scope||'';
  return [
    {id:'tasks',label:ko?'작업':'Tasks',href:'#tasks/all',active:view==='tasks'},
    {id:'activity',label:ko?'활동':'Activity',href:'#activity/all',active:view==='history'&&!['mcp-calls','folder-sync-failures'].includes(scope)},
    {id:'ai',label:ko?'AI 연결 실행':'AI connections',href:'#activity/all?scope=mcp-calls',active:view==='history'&&scope==='mcp-calls'},
    {id:'sync',label:ko?'폴더 동기화 실패':'Folder sync issues',href:'#activity/all?scope=folder-sync-failures',active:view==='history'&&scope==='folder-sync-failures'}
  ];
}
