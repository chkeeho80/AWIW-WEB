import { html, nothing } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { goesInEnglish } from '../../../shared/spoken-lines.js';

/** What the making button says while an AI prepares the words for the model. */
export const preparingWords = () => koEn('AI가 글을 옮기는 중…', 'AI is preparing the text…');
/** Under what the person wrote: the English that was really sent, or that it went as it was written. */
export const sentWords = (settings: { modelPrompt?: { text: string } }, written?: string) => settings.modelPrompt
  ? html`<details><summary>${koEn('모델에 보낸 글', 'Text sent to the model')}</summary><p>${settings.modelPrompt.text}</p></details>`
  : goesInEnglish(written || '') ? html`<p>${koEn('영어로 옮기지 않고 적은 그대로 보냈어요.', 'Sent as it was written, not put into English.')}</p>` : nothing;
