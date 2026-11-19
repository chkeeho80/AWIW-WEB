// Layout only: native controls retain their original handlers and permission rules.
import { renderIcon } from './icons.js';
function node(root,tag,className,text='') { const result=root.ownerDocument.createElement(tag);result.className=className;result.textContent=text;return result; }
function stepMarker(root,step,tr) {const marker=node(root,'span','ai-v3-step-marker');marker.setAttribute('aria-hidden','true');marker.innerHTML=renderIcon('check',{size:12});step.prepend(marker);const name=step.querySelector('strong');name?.classList.add('ai-v3-step-name');const labels=tr?{tunnel:tr('Tunnel','터널'),dns:'DNS',https:'HTTPS',approval:tr('Approval','승인'),call:tr('Call','호출')}:{};if(name&&labels[step.dataset.remoteStep]){name.title=name.textContent;name.textContent=labels[step.dataset.remoteStep];}step.querySelector('[data-remote-step-status]')?.classList.add('ai-v3-step-status');}
function panel(root,status,tr) {
  if(!root||root.querySelector(':scope>.ai-v3-center'))return null;
  const center=node(root,'div','ai-v3-center'),aside=node(root,'aside','ai-v3-inspector'),children=[...root.children];
  root.append(center,aside);center.append(...children);if(status)aside.append(status);for(const input of root.querySelectorAll('input[type=checkbox]'))input.classList.add('settings-switch');aside.setAttribute('aria-label',tr('Connection details','연결 상세'));return{center,aside};
}
function notes(section,tr) {
  if(!section||section.querySelector(':scope>.ai-v3-help'))return;
  const children=[...section.children].filter(item=>item.matches('p.settings-field-note.muted:not([data-ai-unsupported]):not([data-remote-unsupported]),.ai-connection-links'));
  if(!children.length)return;const help=node(section,'details','ai-v3-help');help.append(node(section,'summary','',tr('Setup guide','연결 안내')),...children);section.append(help);
}
function connectionGuide(root,aside,tr) {
  const guide=node(root,'details','ai-v3-connection-guide');guide.append(node(root,'summary','',tr('Connection guide','연결 안내')));aside.append(guide);return guide;
}
function moveGuide(guide,items) { for(const item of items.filter(Boolean)){if(item.classList.contains('ai-v3-help')){guide.append(...[...item.children].filter(child=>child.tagName!=='SUMMARY'));item.remove();}else guide.append(item);} }
function briefRow(root,row,guide,text) {const existing=row?.querySelector(':scope>span>small');if(!existing)return;const input=row.querySelector('input');if(input?.id){existing.id=input.id+'-details';input.setAttribute('aria-describedby',existing.id);}guide.append(existing);row.querySelector(':scope>span').append(node(root,'small','ai-v3-row-note',text));}
function joinUrl(root,url,button,label,guide) {
  if(!url||!button)return;const field=url.closest('.field'),row=node(root,'div','ai-v3-url-row');field.before(row);const title=field.querySelector(':scope>span');if(title){const caption=node(root,'span','ai-v3-url-caption',label);caption.title=title.textContent;caption.dataset.aiUrlCaption=url.matches('[data-remote-image-url]')?'partner':'planning';row.append(caption);title.classList.add('ai-v3-url-description');guide.append(title);}if(label)url.setAttribute('aria-label',label);row.append(url,button);field.remove();
}
function compactHeadings(root) {for(const heading of root.querySelectorAll('.ai-v3-center h3')){const first=heading.firstChild;if(first?.nodeType===3)first.textContent=first.textContent.replace(/^\s*\d+\.\s*/,'');}}
export function arrangeAiConnectionHelp(root,tr) {
  const regions=root.querySelector('.ai-connection-regions');if(!regions||regions.querySelector('.ai-v3-targets'))return;
  const local=regions.querySelector('[aria-labelledby="ai-local-title"]'),web=regions.querySelector('.ai-tunnel-region');if(!local||!web)return;
  const nav=node(root,'nav','ai-v3-targets');nav.setAttribute('aria-label',tr('Connection targets','연결 대상'));
  const groups=[[tr('Remote connections','원격 연결'),[['openai','OA',tr('OpenAI tunnel','OpenAI 터널')],['remote','Cl','Claude web'],['grok','Gr','Grok web'],['gemini-web','Ge','Gemini web']]],[tr('Apps on this PC','이 PC의 앱'),[['json','Cl','Claude Desktop'],['toml','Cx',tr('Codex local','Codex 로컬')],['gemini','Ge','Gemini CLI'],['generic','{}',tr('Other MCP app','기타 MCP 앱')]]]];
  for(const[heading,targets]of groups){nav.append(node(root,'h2','',heading));for(const[id,initials,title]of targets){const button=node(root,'button','ai-v3-target');button.type='button';button.dataset.aiTarget=id;const avatar=node(root,'span','ai-v3-avatar',initials);avatar.dataset.provider=id;const state=node(root,'small','',tr('Not checked','확인 전'));state.dataset.aiTargetStatus=id;button.append(avatar,node(root,'span','ai-v3-target-name',title),state);nav.append(button);}}
  nav.append(node(root,'p','ai-v3-target-note',tr('Local apps connect on this PC. Remote connections need service registration and approval.','로컬 앱은 이 PC에서 연결해요. 원격 연결은 서비스별 등록과 승인이 필요해요.')));regions.prepend(nav);
  local.classList.add('ai-v3-local-panel');local.hidden=true;const localBody=local.querySelector('.settings-region-body'),localParts=panel(local,null,tr);
  const localTitle=local.querySelector('.settings-region-header');if(localTitle){localTitle.classList.add('ai-v3-local-heading');localTitle.querySelector('h2').dataset.aiLocalSelectedTitle='';}
  local.querySelector('#ai-config-format')?.closest('.field').setAttribute('hidden','');
  if(localParts&&localBody){const guide=connectionGuide(root,localParts.aside,tr);for(const selector of ['.ai-connection-links','#ai-local-profile']){const section=localBody.querySelector(selector)?.closest('.settings-section');if(section)moveGuide(guide,[section]);}for(const section of localBody.querySelectorAll(':scope>.settings-section')){notes(section,tr);moveGuide(guide,[section.querySelector(':scope>.ai-v3-help')]);}const intro=localBody.querySelector(':scope>.settings-section:not(.ai-local-configuration)');if(intro)moveGuide(guide,[intro]);briefRow(root,localBody.querySelector('#ai-local-full-app')?.closest('label'),guide,tr('Copy the full app profile. Sensitive operations need execution-time approval.','전체 앱 프로필을 복사합니다. 민감한 작업은 실행 전에 확인해요.'));}
  web.querySelector('.ai-web-provider-selector')?.setAttribute('hidden','');const openai=web.querySelector('[data-ai-web-provider="openai"]'),body=openai?.querySelector('.settings-region-body'),parts=panel(openai,body?.querySelector('[aria-labelledby="ai-status-title"]'),tr);
  if(parts&&body){const intro=body.querySelector(':scope>.settings-section');intro?.classList.add('ai-v3-overview');for(const section of body.querySelectorAll(':scope>.settings-section'))notes(section,tr);const flow=node(root,'ol','ai-v3-flow ai-v3-openai-flow');flow.setAttribute('aria-label',tr('Connection progress','연결 진행 상태'));for(const[id,name]of[['client',tr('Client','클라이언트')],['config',tr('Configuration','설정')],['relay',tr('Relay','중계 연결')],['service',tr('Host response','외부 응답')],['call',tr('Actual call','실제 호출')]]){const step=node(root,'li','');step.append(node(root,'span','ai-v3-step-name',name));step.dataset.aiFlowStep=id;step.dataset.state='pending';stepMarker(root,step);flow.append(step);}body.prepend(flow);const guide=body.querySelector('[aria-labelledby="ai-chatgpt-plugin-title"]');if(guide)parts.aside.append(guide);if(intro)parts.aside.append(intro);}
  if(parts&&body){const guide=connectionGuide(root,parts.aside,tr);for(const item of [...root.querySelectorAll('[data-ai-web-provider="openai"] .ai-v3-help')])moveGuide(guide,[item]);for(const selector of ['.ai-v3-overview','[aria-labelledby="ai-chatgpt-plugin-title"]'])moveGuide(guide,[parts.aside.querySelector(selector)]);for(const selector of ['[data-ai-image-help]','[data-ai-discovery-help]'])moveGuide(guide,[body.querySelector(selector)]);briefRow(root,body.querySelector('#ai-remember-key')?.closest('label'),guide,tr('Encrypted for this Windows account; reused after restart.','Windows 계정에 암호화하여 재시작 후에도 사용해요.'));briefRow(root,body.querySelector('#ai-auto-start')?.closest('label'),guide,tr('Uses the saved key. Does not approve new requests.','저장한 키로 연결하며 새 요청은 자동 승인하지 않아요.'));briefRow(root,body.querySelector('[data-ai-capability-row]'),guide,tr('Includes console commands. Sensitive actions require approval in ChatGPT.','콘솔 명령을 포함하며 민감한 작업은 ChatGPT에서 확인해요.'));}
  compactHeadings(root);
}
export function arrangeRemoteAiConnection(root,tr) {
  const body=root.querySelector('.settings-region-body');if(!body)return;const status=[...body.children].find(section=>section.querySelector('[data-remote-process]')),parts=panel(root,status,tr);if(!parts)return;
  const retention=body.querySelector('[data-remote-retention-section]');if(retention)parts.aside.append(retention);const next=body.querySelector('.ai-remote-next-step');if(next)parts.aside.append(next);
  const intro=body.querySelector(':scope>.settings-section');intro?.classList.add('ai-v3-overview');notes(intro,tr);
  const provider=body.querySelector('#ai-remote-provider'),options=provider?.closest('section'),start=body.querySelector('[data-remote-start-title]')?.closest('section'),url=body.querySelector('[data-remote-url]')?.closest('section');
  if(!options||!start||!url)return;
  const address=node(root,'section','settings-section ai-v3-address');address.append(node(root,'h3','',tr('Address method','접속 주소 방식')));const field=provider.closest('.field');field.hidden=true;address.append(field);
  const choices=node(root,'div','ai-v3-address-choices');for(const[value,label]of[['quick',tr('Temporary · Quick Tunnel','임시 주소 · Quick Tunnel')],['tailscale',tr('Same address · Tailscale Funnel','같은 주소 유지 · Tailscale Funnel')]]){const button=node(root,'button','button',label);button.type='button';button.dataset.remoteProviderChoice=value;choices.append(button);}address.append(choices);
  for(const selector of ['[data-remote-quick-setup]','[data-remote-tailscale-setup]']){const item=options.querySelector(selector);if(item)address.append(item);}
  const preparation=start.querySelector('.ai-remote-preparation');if(preparation)address.append(preparation);for(const[id,label]of[['approval',tr('Service approval','서비스 승인')],['call',tr('Actual call','실제 호출')]]){const step=node(root,'li',''),state=node(root,'span','');step.dataset.remoteStep=id;step.dataset.state='pending';state.dataset.remoteStepStatus=id;step.append(node(root,'strong','',label),state);preparation?.append(step);}for(const step of preparation?.querySelectorAll('li')||[])stepMarker(root,step,tr);
  for(const selector of ['[data-remote-preparation-note]','[data-remote-preparation-time]']){const item=start.querySelector(selector);if(item)address.append(item);}
  const storage=address.querySelector('.ai-remote-storage-options');if(storage)options.append(storage);
  body.insertBefore(address,intro?.nextSibling||body.firstChild);address.append(url);url.classList.add('ai-v3-url-section');url.querySelector('h3')?.setAttribute('hidden','');const approvals=body.querySelector('[aria-labelledby="ai-remote-approval-title"]');if(approvals)address.after(approvals);if(intro)parts.aside.append(intro);
  options.classList.add('ai-v3-options');notes(options,tr);notes(url,tr);notes(start,tr);start.querySelector('h3')?.setAttribute('hidden','');start.classList.add('ai-v3-start-consent');
  const guide=connectionGuide(root,parts.aside,tr);
  for(const help of [...root.querySelectorAll('.ai-v3-help')])moveGuide(guide,[help]);
  moveGuide(guide,[intro,next]);
  for(const selector of ['[data-remote-next-note]','[data-remote-retention-note]','[data-remote-preparation-note]','[data-remote-preparation-time]','[data-remote-start-help]','[data-remote-configuration-help]','[data-remote-tool-help]','[data-remote-partner-register]','[data-remote-image-approval]','[data-remote-partner-plan]','[data-remote-call-help]','.ai-remote-registration-steps'])moveGuide(guide,[root.querySelector(selector)]);
  for(const setup of address.querySelectorAll('[data-remote-quick-setup],[data-remote-tailscale-setup]')){
    moveGuide(guide,[...setup.querySelectorAll(':scope>p.settings-field-note.muted,:scope>.ai-connection-links')]);
  }
  moveGuide(guide,[address.querySelector('.ai-remote-tailscale-facts')]);
  if(retention){moveGuide(guide,[...retention.querySelectorAll(':scope>p')]);const summary=node(root,'p','ai-v3-saved-summary');summary.dataset.remoteSavedSummary='';retention.querySelector('h3')?.after(summary);}
  if(next){const oldLabel=next.querySelector(':scope>.settings-field-note');if(oldLabel)oldLabel.remove();const summary=node(root,'p','settings-field-note ai-v3-next-summary');summary.dataset.remoteNextSummary='';next.querySelector('h3')?.after(summary);}
  const connector=root.querySelector('[data-remote-service-connectors]');if(connector){connector.classList.add('ai-v3-connector-link');url.append(connector);}
  joinUrl(root,root.querySelector('[data-remote-url]'),root.querySelector('[data-remote-action="copy-url"]'),tr('MCP address','MCP 주소'),guide);
  joinUrl(root,root.querySelector('[data-remote-image-url]'),root.querySelector('[data-remote-action="copy-image-url"]'),tr('App features URL','앱 기능 주소'),guide);
  if(connector)url.querySelector('[data-ai-url-caption=planning]')?.closest('.ai-v3-url-row')?.append(connector);
  for(const toolbar of [...url.querySelectorAll('.ai-connection-toolbar')])if(!toolbar.children.length)toolbar.remove();
  const heading=address.querySelector(':scope>h3'),headerChoices=address.querySelector('.ai-v3-address-choices'),addressHeader=node(root,'div','ai-v3-address-header'),addressHeading=node(root,'div','ai-v3-address-heading');address.prepend(addressHeader);if(heading)addressHeading.append(heading);
  const stateSummary=node(root,'p','ai-v3-address-summary');stateSummary.dataset.remoteAddressSummary='';addressHeading.append(stateSummary);addressHeader.append(addressHeading);if(headerChoices)addressHeader.append(headerChoices);
  const optionsTitle=options.querySelector(':scope>h3');if(optionsTitle)optionsTitle.remove();
  briefRow(root,options.querySelector('[data-ai-remote-capability-row]'),guide,tr('Console included · added scope needs OAuth · sensitive actions need confirmation.','콘솔 포함 · 권한 추가는 OAuth 승인 · 민감한 실행은 확인 필요'));
  briefRow(root,options.querySelector('#ai-remote-remember-approval')?.closest('label'),guide,tr('Encrypted on this Windows account; renewal up to 30 days.','Windows 계정에 암호화하여 최대 30일 동안 갱신해요.'));
  briefRow(root,options.querySelector('#ai-remote-auto-start')?.closest('label'),guide,tr('Auto-start and up to 5 reconnects (5–120 s); Stop cancels retries.','자동 시작·최대 5회 재연결(5~120초), 중지를 누르면 취소돼요.'));
  const consent=start.querySelector('.ai-remote-consent');if(consent){briefRow(root,consent,guide,tr('OAuth approval required · confirm sensitive actions before execution.','OAuth 승인 필수 · 민감한 실행은 사전 확인'));const fullConsent=node(root,'p','settings-field-note');fullConsent.dataset.remoteConsentFull='';fullConsent.id='ai-remote-consent-scope';guide.append(fullConsent);const input=consent.querySelector('input');if(input)input.setAttribute('aria-describedby',[input.getAttribute('aria-describedby'),fullConsent.id].filter(Boolean).join(' '));options.append(consent);}
  moveGuide(guide,[start]);
  const short=node(root,'p','settings-field-note');short.dataset.remoteConfigurationShort='';options.querySelector('[data-remote-configuration-help]')?.before(short);moveGuide(guide,[short]);
  const optionsHeader=node(root,'header','ai-v3-options-header');optionsHeader.append(node(root,'h3','',tr('Connection settings','연결 설정')));const scope=node(root,'span','ai-v3-scope-summary');scope.dataset.remoteScopeSummary='';optionsHeader.append(scope);
  moveGuide(guide,[options.querySelector(':scope>h3'),options.querySelector('[data-remote-tool-status]')]);
  const save=options.querySelector('[data-remote-action=configure]'),dirty=options.querySelector('[data-remote-dirty]');if(dirty)optionsHeader.append(dirty);if(save){const label=save.textContent;save.title=label;save.setAttribute('aria-label',label);save.classList.add('settings-icon-button');save.innerHTML=renderIcon('save',{size:16});optionsHeader.append(save);}for(const toolbar of options.querySelectorAll(':scope>.ai-connection-toolbar'))if(!toolbar.children.length)toolbar.remove();options.prepend(optionsHeader);
  compactHeadings(root);
}
