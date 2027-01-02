import { css, html, nothing } from 'lit';
import {getLocale,koEn as L} from '../../../shared/i18n.js';

export const countText = (n: number) => n.toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US');

export const fileSize = (bytes = 0) => bytes >= 1073741824 ? (bytes / 1073741824).toFixed(2) + ' GB' : bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : bytes ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : '';

export const damagedText = () => L('이 파일은 손상되어 읽을 수 없어요', 'This file is damaged and cannot be read');

/** A title is also a button. Each library supplies its own destination and placement. */
export function libraryTitle(name: string, hint: string, open: () => void, count?: string, className="", picked="") {
  return html`<button type="button" class=${"lib-title "+className} title=${hint} @click=${open}>${name}${picked?html`<span class="picked"> › ${picked}</span>`:nothing}${
    count === undefined ? nothing : html`<span>${count}</span>`
  }</button>`;
}

export const titleStyle = css`
  @media(min-width:721px) and (min-height:860px){:host-context(html:not([data-ui-viewport=mobile])){--library-edge:84px;}}
  .lib-title {
    display:block; margin:0; padding:0; text-align:left; white-space:nowrap;
    font-size:var(--font-size-12); font-weight:600; line-height:18px;
    letter-spacing:.04em; color:var(--color-library-accent);
  }
  .picked { color:var(--color-library-title); }
  .lib-title span:not(.picked) {
    margin-left:10px; font-weight:400; letter-spacing:.02em;
    color:var(--color-library-count); font-variant-numeric:tabular-nums;
  }
  .lib-title:hover span { color:var(--color-library-title); }
`;
