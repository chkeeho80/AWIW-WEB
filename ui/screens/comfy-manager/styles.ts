// What the two management screens' windows and the updates screen share.
import { css } from 'lit';

/** What both management screens share: plain text elements and buttons, the busy line and the failure line. */
export const managerStyles = css`
  h3, h4, p, dl, dd, dt, ul { margin: 0; padding: 0; font: inherit; }
  ul { list-style: none; }
  /* plain buttons: no look of their own (zero weight, so each kind below sets its own) */
  :where(button.bare) { all: unset; box-sizing: border-box; cursor: pointer; }
  :where(button.bare:disabled) { opacity: .35; cursor: default; }
  a { color: inherit; text-decoration: none; }
  .go::after { content: ' →'; }
  .working { position: absolute; left: 50%; top: 22px; transform: translateX(-50%); margin: 0; padding: 6px 16px; border-radius: var(--radius-16); background: var(--color-line); font-size: var(--font-size-13); color: var(--color-ink); }
  /* a failure stands at the right of the top line; pressing it puts it away */
  .failure { position: absolute; right: var(--top-edge); top: 24px; max-width: min(760px, 48%); margin: 0;
    color: var(--color-danger); font-size: var(--font-size-14); line-height: 1.5; text-align: right; cursor: pointer; animation: nx-open .4s var(--e); }
  .failure::after { content: '  ×'; color: var(--color-ink-faint); }
  @media (max-width: 1400px) { .failure { max-width: 44%; font-size: var(--font-size-13); } }
  @keyframes nx-open { from { opacity: 0; transform: translateY(14px); } }
`;
