// The start of a ComfyUI process always passes the same stretches. Each line joins the stretch it was printed in;
// a later stretch begins at its first recognisable line and never goes back. Lines after the server was ready
// (half a second of grace) belong to "after".
import type { LogLine } from '../../parts/log-view/lines.ts';
import type { Phrase } from '../../text/phrase.ts';

type StretchKind = 'command' | 'paths' | 'python' | 'device' | 'comfy' | 'nodes' | 'server' | 'after';
type Stretch = { kind: StretchKind; lines: LogLine[]; offset: number; facts: Record<string, string | number | boolean> };

// [kind, first line, earliest stretch index this pattern may start from]
const STRETCHES: [StretchKind, RegExp, number][] = [
  ['paths', /Adding extra search path/i, 0],
  ['python', /Security scan|^\*\* /, 0],
  ['device', /comfy_kitchen backend|Total VRAM|pytorch version/i, 0],
  ['comfy', /^(?:\[\w+\]\s*)?Python version|ComfyUI version/i, 2],
  ['nodes', /\[START\] ComfyUI-Manager|Import times for custom nodes|custom_nodes[\\/]/i, 4],
  ['server', /RAM pressure cache|Starting server|To see the GUI go to/i, 1],
];
const ORDER: StretchKind[] = ['command', ...STRETCHES.map(([kind]) => kind), 'after'];
const AFTER = ORDER.length - 1;
const time = (value: string) => new Date(value).getTime();

export function startupStretches(lines: readonly LogLine[], run: { startedAt?: string; readyAt?: string } | null): Stretch[] {
  const stretches = new Map(ORDER.map(kind => [kind, { kind, lines: [] as LogLine[], offset: 0, facts: {} } as Stretch]));
  const ready = run?.readyAt ? time(run.readyAt) + 500 : Infinity;
  const started = run?.startedAt ? time(run.startedAt) : lines[0] ? time(lines[0].at) : 0;
  let at = 0;
  for (const line of lines) {
    if (at < AFTER && time(line.at) > ready) at = AFTER;
    if (at < AFTER) for (let k = at; k < STRETCHES.length; k++) {
      const [, pattern, from] = STRETCHES[k];
      if (at >= from && pattern.test(line.text)) { at = k + 1; break; }
    }
    const stretch = stretches.get(ORDER[at])!;
    if (!stretch.lines.length) stretch.offset = Math.max(0, (time(line.at) - started) / 1000);
    stretch.lines.push(line);
  }
  const first = (from: readonly LogLine[], pattern: RegExp) => { for (const line of from) { const match = line.text.match(pattern); if (match) return match; } return null; };
  const of = (kind: StretchKind) => stretches.get(kind)!;
  of('paths').facts.count = of('paths').lines.filter(line => /Adding extra search path/i.test(line.text)).length;
  of('python').facts.version = first(lines, /Python version:\s*([\d.]+)/i)?.[1] || '';
  const vram = first(lines, /Total VRAM\s+(\d+)\s*MB/i), device = first(lines, /Device:\s*\S+\s+(.+?)\s*(?::|$)/i);
  of('device').facts = { name: (device?.[1] || '').replace(/^NVIDIA\s+(?:GeForce\s+)?/i, ''), gb: vram ? (Number(vram[1]) / 1024).toFixed(1) : '' };
  of('comfy').facts.version = first(of('comfy').lines, /ComfyUI version:\s*([\w.+-]+)/i)?.[1] || '';
  of('nodes').facts.count = of('nodes').lines.filter(line => /^\s*(?:\[\w+\]\s*)?\d+(?:\.\d+)?\s+seconds\b/i.test(line.text)).length;
  of('server').facts.port = first(lines, /To see the GUI go to:\s*\S*?:(\d+)/i)?.[1] || '';
  of('server').facts.ready = Boolean(run?.readyAt);
  return ORDER.map(of).filter(stretch => stretch.lines.length);
}

/** The heading of a stretch as a text key and its values. */
export function stretchTitle({ kind, facts }: Stretch): Phrase {
  if (kind === 'command') return { key: 'gCommand' };
  if (kind === 'paths') return facts.count ? { key: 'gPaths', values: { count: Number(facts.count) } } : { key: 'gPathsPlain' };
  if (kind === 'python') return { key: 'gPython', values: { version: String(facts.version) } };
  if (kind === 'device') return facts.name ? { key: 'gDevice', values: { name: String(facts.name) + (facts.gb ? ` · ${String(facts.gb)}GB` : '') } } : { key: 'gDevicePlain' };
  if (kind === 'comfy') return { key: 'gComfy', values: { version: String(facts.version) } };
  if (kind === 'nodes') return facts.count ? { key: 'gNodes', values: { count: Number(facts.count) } } : { key: 'gNodesPlain' };
  if (kind === 'server') return facts.ready && facts.port ? { key: 'gServer', values: { port: String(facts.port) } } : { key: 'gServerPlain' };
  return { key: 'gAfter' };
}
