// Reparent existing help only; connection inputs, IDs and handlers stay owned
// by their original settings module. No setting or permission is changed.
function fold(root,sections,label,className='') {
  const nodes=sections.filter(Boolean);if(!nodes.length)return;
  const first=nodes[0],details=root.ownerDocument.createElement('details');
  details.className='settings-v2-disclosure '+className;
  const summary=root.ownerDocument.createElement('summary');summary.textContent=label;details.append(summary);
  first.before(details);for(const node of nodes)details.append(node);
  return details;
}
export function arrangeAiConnectionHelp(root,tr) {
  const local=root.querySelector('[aria-labelledby="ai-local-title"] .settings-region-body');
  if(local&&!local.querySelector('.settings-v2-local-help')){
    const config=local.querySelector('.ai-local-configuration');
    const help=[...local.children].filter(node=>node.classList.contains('settings-section')&&node!==config);
    const box=fold(local,help,tr('Setup guide and connection details','설정 안내와 연결 상세'),'settings-v2-local-help');
    if(box&&config)config.after(box);
    if(config){
      const notes=[...config.querySelectorAll(':scope > p.settings-field-note')];
      if(box)for(const note of notes)box.append(note);
      if(box)for(const note of config.querySelectorAll(':scope > .settings-row small')){
        const explanation=root.ownerDocument.createElement('p');explanation.className='settings-field-note';explanation.textContent=note.textContent;box.append(explanation);
      }
    }
  }
  const web=root.querySelector('[data-ai-web-provider="openai"] .settings-region-body');
  if(web&&!web.querySelector('.settings-v2-tunnel-setup')){
    const sections=[web.querySelector(':scope > .settings-section'),...['ai-install-title','ai-config-title','ai-chatgpt-plugin-title'].map(id=>web.querySelector('#'+id)?.closest('.settings-section'))];
    fold(web,sections,tr('Connection setup','연결 설정'),'settings-v2-tunnel-setup');
    const permissions=web.querySelector('[aria-labelledby="ai-image-permission-title"]');
    if(permissions){
      const status=permissions.querySelector('[data-ai-image-status]');
      const disclosure=fold(web,[permissions],tr('Tool permissions and approval','도구 권한과 승인'),'settings-v2-permissions');
      if(status&&disclosure)disclosure.before(status);
    }
  }
}
