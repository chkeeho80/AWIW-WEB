// The one progress line of the connection pages (ChatGPT · Codex: client → settings → relay → host → call; the web
// connection: tunnel → DNS → HTTPS → approval → call): a thin line with a dot per step, lit lime up to where it got.
// A step not reached yet is an empty ring and its name is fainter. What a step means is its tooltip (the old line showed
// only the names, and wrapped a long name on a narrow page instead of letting it touch the next).
import { css, html } from 'lit';

export type FlowStep = { id: string; name: string; status: 'done' | 'active' | 'failed' | 'waiting'; note?: string };

export const flow = (label: string, steps: readonly FlowStep[], large = false) => html`<ol class="flow ${large ? 'large' : ''}" aria-label=${label}>${steps.map(step => html`
  <li data-step=${step.id} data-state=${step.status} title=${step.note ?? ''}><span>${step.name}</span></li>`)}</ol>`;

export const flowStyles = css`
  .flow { display: flex; margin: 22px 0 8px; padding: 0; list-style: none; }
  .flow.large { margin-top: 30px; }
  .flow.large li { font-size: var(--font-size-16); }
  .flow li { position: relative; flex: 1 1 0; min-width: 0; padding: 22px 8px 0 0; font-size: var(--font-size-14); font-weight: var(--weight-medium);
    line-height: 1.3; overflow-wrap: anywhere; color: var(--color-ink-subtle); }
  .flow li::before { content: ''; position: absolute; left: 0; right: 0; top: 5px; height: 1px; background: var(--color-line-strong); }
  .flow li:last-child::before { right: auto; width: 0; }
  .flow li::after { content: ''; position: absolute; left: 0; top: 0; width: 11px; height: 11px; border-radius: 50%; background: var(--color-stage); box-shadow: var(--shadow-ring-faint); }
  .flow li[data-state=done] { color: var(--color-ink); }
  .flow li[data-state=done]::before { background: linear-gradient(90deg, var(--color-accent), color-mix(in srgb, var(--color-accent) 45%, transparent)); }
  .flow li[data-state=done]::after { background: var(--color-accent); box-shadow: none; }
  .flow li[data-state=active]::after { background: var(--color-progress); box-shadow: none; animation: flow-breath var(--duration-breath) ease-in-out infinite; }
  .flow li[data-state=failed]::after { background: var(--color-danger); box-shadow: none; }
  @keyframes flow-breath { 50% { opacity: .35; } }
  :host-context([data-motion=reduced]) .flow li::after { animation: none; }
`;
