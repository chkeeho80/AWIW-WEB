// Which notices stand, and for how long. Every one leaves by itself, a failure last.
/** `from` had the focus when it came; `came` is when; `lasts` is the time left (0: until closed); `held` says why time stands still. */
type Entry = {
  kind: 'success' | 'error' | 'info'; message: string; from: HTMLElement | null; leaving?: boolean;
  came: number; lasts: number; since: number; timer?: ReturnType<typeof setTimeout>; held: Set<string>;
};

const LASTS = { success: 2400, info: 3600, error: 10_000 }, AT_MOST = 3;

export class NoticeList {
  items: Entry[] = [];
  private changed: () => void;
  private leaveTime: () => number;
  constructor(changed: () => void, leaveTime: () => number) { this.changed = changed; this.leaveTime = leaveTime; }

  add(value: unknown, options: { kind?: string; duration?: number } | null | undefined, from: HTMLElement | null) {
    const message = String(value ?? '').trim();
    if (!message) return;
    const kind = options?.kind === 'success' || options?.kind === 'error' ? options.kind : 'info';
    const lasts = Number.isFinite(options?.duration) && options!.duration! >= 0 ? options!.duration! : LASTS[kind];
    const same = this.items.find(item => !item.leaving && item.kind === kind && item.message === message);
    if (same) { same.came = Date.now(); same.lasts = lasts; this.run(same); return; }
    while (this.items.length >= AT_MOST) this.drop(this.items.find(item => item.leaving || item.kind !== 'error') ?? this.items[0]!);
    const entry: Entry = { kind, message, from, came: Date.now(), lasts, since: 0, held: new Set() };
    this.items.push(entry); this.run(entry); this.changed();
  }
  /** Being read (pointed at, focused, its details open): time stands still, and goes on with what was left. */
  hold(entry: Entry, why: 'pointer' | 'focus' | 'details', on: boolean) {
    if (entry.leaving) return;
    const before = entry.held.size;
    if (on) entry.held.add(why); else entry.held.delete(why);
    if (!before && entry.held.size && entry.lasts) { clearTimeout(entry.timer); entry.lasts = Math.max(1, entry.lasts - (Date.now() - entry.since)); }
    if (before && !entry.held.size) this.run(entry);
  }
  close(entry: Entry) {
    if (entry.leaving) return;
    clearTimeout(entry.timer); entry.leaving = true;
    const time = this.leaveTime();
    if (time) entry.timer = setTimeout(() => { this.drop(entry); this.changed(); }, time); else this.drop(entry);
    this.changed();
  }
  /** Another page: what the page being left said goes with it. What was said while leaving ("sent to Edit") comes along. */
  leave() { for (const entry of this.items) if (Date.now() - entry.came > 1000) this.close(entry); }
  clear() { for (const entry of [...this.items]) this.drop(entry); this.changed(); }

  private run(entry: Entry) {
    clearTimeout(entry.timer);
    if (!entry.lasts || entry.held.size || entry.leaving) return;
    entry.since = Date.now(); entry.timer = setTimeout(() => this.close(entry), entry.lasts);
  }
  private drop(entry: Entry) { clearTimeout(entry.timer); this.items = this.items.filter(item => item !== entry); }
}
