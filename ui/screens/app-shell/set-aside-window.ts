// Told once when AWIW starts after some of its own files could not be read: which, where the old ones are, and what to do.
import { css, html } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { readSetAside, setAsideSeen, type SetAside } from '../../data/set-aside.ts';
import { AskWindow, askFrame } from '../../parts/ask-window.ts';
import { base } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';

const LISTS = /(?:^|\/)(?:gallery|library)\.sqlite3$/;

class SetAsideWindow extends AskWindow<boolean> {
  static properties = { items: { attribute: false } };
  declare items: SetAside[];
  protected readonly none = false;

  static styles = [base, controls, askFrame, css`
    dialog { --ask-width: 620px; padding: 26px 26px 20px; }
    h2 { margin-bottom: var(--spacing-16); font-size: var(--font-size-22); }
    p { margin: 0 0 var(--spacing-12); color: var(--color-ink-muted); }
    ul { display: grid; gap: var(--spacing-16); margin: var(--spacing-24) 0; padding: 0; list-style: none; }
    small { display: block; margin-top: var(--spacing-4); color: var(--color-ink-muted); font-size: var(--font-size-13); overflow-wrap: anywhere; user-select: text; }
    footer { display: flex; justify-content: flex-end; margin-top: var(--spacing-24); }
    .primary { height: 40px; font-size: var(--font-size-14); }
  `];
  render() {
    const title = koEn('깨진 파일이 있어서 새로 시작했어요', 'Some files were damaged and were started anew');
    return html`<dialog aria-label=${title}><h2>${title}</h2>
      <p>${koEn('AWIW가 켜지다가 아래 파일을 읽지 못했어요. 옛 파일은 지우지 않고 이름만 바꿔 같은 폴더에 두었어요.', 'AWIW could not read these files while starting. The old ones were not deleted: they are in the same folder under another name.')}</p>
      <ul>${this.items.map(row => html`<li>${koEn(row.nameKo, row.nameEn)}<small>${row.folder}\\${row.aside}</small></li>`)}</ul>
      ${this.items.some(row => LISTS.test(row.file)) ? html`<p>${koEn('그림·영상·모델 파일은 그대로 있어요. 라이브러리에서 폴더를 다시 등록하면 목록이 채워져요.', 'Your pictures, videos and models are untouched. Add their folders again in the Library to fill the lists.')}</p>` : null}
      <footer><button type="button" class="primary" @click=${() => this.answer(true)}>${koEn('알겠어요', 'Got it')}</button></footer></dialog>`;
  }
}
customElements.define('awiw-set-aside', SetAsideWindow);

/** Asked for again at the next start until the person has pressed the button. */
export async function tellSetAside() {
  try {
    const items = await readSetAside();
    if (items.length && await Object.assign(new SetAsideWindow(), { items }).ask()) await setAsideSeen();
  } catch { /* The server is not up yet: told at the next opening. */ }
}
