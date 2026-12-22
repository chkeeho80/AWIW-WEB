import {html} from 'lit';
import {enKo as L} from '../../../shared/i18n.js';
import type {Person,Setup,Kept} from '../../data/library-characters.ts';

  const walkWord = (stage?:string) => stage === 'cutting' ? L('cutting out', '오려내는 중') : stage === 'saving' ? L('saving', '저장하는 중') : L('making the video', '영상 만드는 중');
  const setupWord = (s:Setup) => s.stage === 'model' ? L('downloading the model', '모델 내려받는 중') + ' ' + Math.min(99, Math.floor((s.downloadedBytes || 0) / (s.bytes || 1) * 100)) + '%' : s.stage === 'restarting' ? L('restarting ComfyUI', 'ComfyUI 다시 시작하는 중') : L('getting ready', '준비하는 중');
  const setupWhy = (s:Setup) => s.why === 'offline' ? L('Start ComfyUI first.', '먼저 ComfyUI를 시작해 주세요.') : s.why === 'remote' ? L('This ComfyUI is not on this computer, so the app cannot install BEN3 into it.', '이 ComfyUI는 이 컴퓨터에 있지 않아 앱이 BEN3를 설치할 수 없습니다.') : s.why === 'foreign' ? L('A different BEN3 file is already in ComfyUI. The app keeps it and cannot install over it.', 'ComfyUI에 다른 BEN3 파일이 이미 있습니다. 앱은 그 파일을 그대로 두며 덮어쓰지 않습니다.') : s.why === 'restart' ? L('BEN3 is installed. Restart ComfyUI to load it.', 'BEN3가 설치되어 있습니다. ComfyUI를 다시 시작하면 사용할 수 있습니다.') : '';
  function keptWhy(item:Kept) {
    const live = item.users.filter(user => !user.deleted), name = (user:Kept['users'][number]) => user.kind === 'character' ? L(`the character ‘${user.title || 'No name'}’`, `캐릭터 ‘${user.title || '이름 없음'}’`)
      : L(`the saved Create work ‘${user.title || 'Untitled'}’`, `만들기의 ‘${user.title || '이름 없는 작업'}’ 작업`);
    if (live.length) return L(`${live.map(name).join(', ')} uses it, so it was kept.`, `${live.map(name).join(', ')}에서 쓰고 있어서 남겨 뒀어요.`);
    if (item.users.length) return L('Only a work in the trash uses it now.', '지금은 휴지통에 있는 작업만 이 사진을 써요.');
    return ({ 'used-by-another-saved-work': L('The work that used it is gone now; only the picture is left.', '쓰던 작업은 이제 없어요. 사진만 남았어요.'),
      'existing-or-borrowed-asset': L('It was not made for this character (a picture brought in), so it was kept.', '이 캐릭터용으로 만든 사진이 아니라(가져온 사진) 남겨 뒀어요.'),
      'generated-or-owned-by-another-character': L('Another character uses it too, so it was kept.', '다른 캐릭터도 쓰는 사진이라 남겨 뒀어요.'),
      'files-not-selected': L('You chose to keep the pictures when deleting.', '지울 때 사진은 남기기로 골랐어요.') } as Record<string,string>)[item.reason]
      || L('It could not be confirmed as this character’s own picture, so it was kept to be safe.', '이 캐릭터가 만든 사진인지 확인되지 않아 안전하게 남겨 뒀어요.');
  }
  function keptHtml(p:Person) {
    const items = p.kept!, why = [...new Set(items.map(keptWhy))], user = items.flatMap(item => item.users).find(u => !u.deleted && u.route);
    return [html`<span class="lu-kept">
      <b>${L('Already deleted', '이미 지운 캐릭터')} · ${L(items.length + (items.length === 1 ? ' picture' : ' pictures') + ' left', '남은 사진 ' + items.length + '장')}</b>${(why.join(' '))}</span>`,
      (user ? html`<a class="lu-go" href="${(user.route)}">${user.kind === 'character' ? L('Open the character', '캐릭터 열기') : L('Open the work', '작업 열기')} →</a>` : ''),
      (items.length ? html`<button type="button" class="lu-word is-warm" data-lu-act="kept-delete">${L('Delete the pictures too', '사진도 지우기')}</button>` : '')];
  }
export function actions(p:Person,trash:boolean,asking:string,walkSetup:Setup|undefined,walkMaking:Map<string,string>){
    return asking === 'trash' ? html`<span>${L('Move this character to the trash?', '이 캐릭터를 휴지통으로 옮길까요?')}</span>
      <button type="button" class="lu-word is-warm" data-lu-act="trash-yes">${L('Move', '옮기기')}</button>
      <button type="button" class="lu-word" data-lu-act="ask-no">${L('Keep', '그만두기')}</button>`
      : trash && p.kept ? keptHtml(p)
      : trash ? html`${p.canRestore ? html`<button type="button" class="lu-go" data-lu-act="restore">${L('Bring back', '되살리기')}</button>` : ''}${p.canDelete ? html`<button type="button" class="lu-word" data-lu-act="purge">${L('Delete for good', '완전히 삭제')}</button>` : ''}`
      : asking === 'setup' && walkSetup ? (walkSetup.installing ? html`<span class="lu-busy">BEN3 · ${setupWord(walkSetup)}</span>`
        : walkSetup.canInstall && walkSetup.why !== 'restart' ? html`<span>${L('A walk is cut out with the BEN3 model, which is not installed yet. Install it now? ' + (walkSetup.bytes ? 'About ' + Math.round(walkSetup.bytes / 1e6) + ' MB is downloaded once' : 'Its small loader is downloaded once') + ', then ComfyUI restarts.', '워킹은 BEN3 모델로 오려내는데, 아직 설치되어 있지 않습니다. 지금 설치할까요? ' + (walkSetup.bytes ? '약 ' + Math.round(walkSetup.bytes / 1e6) + 'MB를' : '작은 연결 파일을') + ' 한 번 내려받고 ComfyUI를 다시 시작합니다.')}</span>
      <button type="button" class="lu-word" data-lu-act="setup-yes">${L('Install', '설치')}</button>
      <button type="button" class="lu-word" data-lu-act="ask-no">${L('Not now', '그만두기')}</button>`
        : html`<span>${(setupWhy(walkSetup) || walkSetup.message || '')}</span>
      <button type="button" class="lu-word" data-lu-act="ask-no">${L('Close', '닫기')}</button>`)
      : asking === 'walk' ? html`<span>${L('Make the walk again? The new one replaces this one.', '워킹을 다시 만들까요? 새 워킹이 지금 것을 대신합니다.')}</span>
      <button type="button" class="lu-word" data-lu-act="walk-yes">${L('Make again', '다시 만들기')}</button>
      <button type="button" class="lu-word" data-lu-act="walk-remove">${L('Remove the walk', '워킹 지우기')}</button>
      <button type="button" class="lu-word" data-lu-act="ask-no">${L('Keep', '그만두기')}</button>`
      : html`<a class="lu-go" href="${(p.composerUrl)}">${L('Open in Create', '만들기에서 열기')} →</a>${walkMaking.has(p.id) ? html`<span class="lu-busy">${L('Walk', '워킹')} · ${walkWord(walkMaking.get(p.id))}</span>` : p.roles.fullbody ? html`<button type="button" class="lu-word" data-lu-act="walk">${p.walk ? L('Make the walk again', '워킹 다시 만들기') : L('Make a walk', '워킹 만들기')}</button>` : ''}<button type="button" class="lu-word" data-lu-act="rename">${L('Rename', '이름 바꾸기')}</button>
      <button type="button" class="lu-word" data-lu-act="trash">${L('Move to trash', '휴지통으로')}</button>`;
  }
export const facts=(p:Person)=>[p.age&&L(p.age+' years',p.age+'세'),p.cm+'cm',p.heritage,p.body].filter(Boolean).join(' · ');
export const say=(p:Person)=>p.voice?html`“${p.voice}”<i>▸ ${L('Listen','듣기')}</i>`:'';
