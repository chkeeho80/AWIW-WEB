// The work going on, in one line: what, which stage, how far. It stands in the page itself (index.html, #global-task-status)
// and shows through the machine island; the element is hidden while nothing runs, and Reminique reads that.
import { LitElement, html, nothing } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { activeWork, type Work } from '../../data/active-work.ts';
import { base } from '../../parts/base.ts';
import { workStyles } from './work-style.ts';
import { workWords } from './words.ts';

export class WorkLine extends LitElement {
  static styles = [base, workStyles];
  static properties = { work: { state: true } };
  declare private work: Work | null;
  private stop?: () => void;

  constructor() { super(); this.work = activeWork.get(); }
  connectedCallback() {
    super.connectedCallback();
    this.hidden = !this.work?.primary;
    this.stop = activeWork.subscribe(work => { this.work = work; this.hidden = !work?.primary; });
    window.addEventListener('awiw:languagechange', this.again);
  }
  disconnectedCallback() {
    super.disconnectedCallback(); this.stop?.();
    window.removeEventListener('awiw:languagechange', this.again);
  }
  private again = () => this.requestUpdate();

  protected render() {
    if (!this.work?.primary) return nothing;
    const words = workWords(this.work), at = words.percent;
    return html`<a class=${this.work.stale ? 'is-late' : ''} href=${`#tasks/all?id=${encodeURIComponent(this.work.primary.id)}`} title=${words.help.join('\n')} aria-label=${words.help.join(' · ')}>
      <span class="title"><b>${words.title}</b>${words.more ? html`<small>${words.more}</small>` : nothing}</span>
      <span class="stage"><span>${words.stage}</span><em>${words.far}</em></span>
      <span class="track is-${words.mode}" role="progressbar" aria-label=${words.scope} aria-valuemin=${at === null ? nothing : 0} aria-valuemax=${at === null ? nothing : 100}
        aria-valuenow=${at === null ? nothing : Math.floor(at)} aria-valuetext=${at === null ? words.stage : words.farther}><i style=${styleMap(at === null ? {} : { width: `${at}%` })}></i></span></a>`;
  }
}
