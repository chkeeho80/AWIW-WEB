// Process output as lines a person can read: terminal control codes removed, only the foreground colour and bold of
// SGR codes kept (as plain data, never HTML), each line classed as error/warning/info/debug/success, and filtered
// by level, stream and a search text. Process text stays untouched in storage; this is only how it is shown.
import type { LogEntry } from '../../data/comfy-types.ts';

type LogLevel = '' | 'error' | 'warning' | 'info' | 'debug' | 'success';
export type Segment = { text: string; color: string; bold: boolean };
export type LogLine = LogEntry & { key: string; segments: Segment[]; level: LogLevel };
export type LogFilter = { level: 'all' | 'warning' | 'error'; stream: string; query: string };

// OSC/DCS strings, CSI sequences and lone escapes. Terminal links and commands never reach the screen.
const SEQUENCES = /(?:\u001b\]|\u009d)[\s\S]*?(?:\u0007|\u001b\\|\u009c|$)|(?:\u001b[PX^_]|\u0090|\u0098|\u009e|\u009f)[\s\S]*?(?:\u001b\\|\u009c|$)|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b[ -/]*[@-~]?/g;
const SGR = /^(?:\u001b\[|\u009b)[\d;]*m$/;
const CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001a\u001c-\u001f\u007f-\u009a\u009c-\u009f]/g;

function readable(value: unknown, keepStyles: boolean) {
  return String(value ?? '').replace(/(?:\u001b\[|\u009b)[0-?]*[ -/]*$/, '')
    .replace(SEQUENCES, token => keepStyles && SGR.test(token) ? token : '')
    .replace(/\r\n?/g, '\n').replace(CONTROLS, '');
}
const cleanOutput = (value: unknown) => readable(value, false);

const LABELS: Record<string, LogLevel> = { error: 'error', critical: 'error', fatal: 'error', warning: 'warning', warn: 'warning',
  info: 'info', information: 'info', debug: 'debug', trace: 'debug', success: 'success', done: 'success', ok: 'success' };
const EXPLICIT = /\[(error|critical|fatal|warning|warn|info|information|debug|trace|success|done|ok)\]|(?:^|\s)(ERROR|CRITICAL|FATAL|WARNING|WARN|INFO|DEBUG|TRACE)\s*[:：]|^(ERROR|CRITICAL|FATAL|WARNING|WARN|INFO|DEBUG|TRACE)\b/i;
const INFO_MARK = /(?:^|\s|\])ℹ(?:️)?/;
const ERROR = /\[(?:error|critical|fatal)\]|^(?:error|critical|fatal)\b|\b(?:error|critical|fatal)\s*[:：]|\b(?:[A-Z][A-Za-z]*(?:Error|Exception)|Traceback)\s*[:(]|\(IMPORT FAILED\)|\b(?:failed to|cannot|could not)\s+(?:import|load|start|initialize|connect)\b|\bexited with code\s+[1-9]\d*\b|^(?:오류|실패)\s*[:：]/i;
const WARNING = /\[(?:warn|warning)\]|\b(?:warning|warn)\s*[:：]|^(?:warning|warn)\b|\b(?:\w*DeprecationWarning|\w*FutureWarning)\b|\b(?:is|are|has been|will be)\s+deprecated\b|^(?:경고)\s*[:：]/i;
const DEBUG = /\[(?:debug|trace)\]|^(?:DEBUG|TRACE)\s*[:：]/i;
const INFO = /\[(?:info|information)\]|^INFO\b|(?:^|\s|\])ℹ(?:️)?/i;
const SUCCESS = /\[(?:done|success|ok)\]|\bsuccessfully\b|\b(?:startup tasks|security scan|installation|download)\b.*\bcompleted\b|\b(?:server (?:is )?ready|prompt executed in|to see the gui go to|exited with code 0)\b|^(?:완료|성공)\s*[:：]/i;

/** A level written in the line wins; otherwise the words of the line decide. System lines without one are info. */
function classifyOutput(value: unknown, stream = ''): LogLevel {
  const text = cleanOutput(value).trim();
  if (!text) return '';
  const explicit = text.match(EXPLICIT);
  if (explicit) return LABELS[(explicit[1] || explicit[2] || explicit[3]).toLowerCase()] ?? '';
  if (INFO_MARK.test(text)) return 'info';
  if (ERROR.test(text)) return 'error';
  if (WARNING.test(text)) return 'warning';
  if (DEBUG.test(text)) return 'debug';
  if (INFO.test(text)) return 'info';
  if (SUCCESS.test(text)) return 'success';
  return stream === 'system' ? 'info' : '';
}

const COLORS = ['', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', ''];

/** Text with SGR codes → lines of coloured pieces. The colour and bold state carries over line ends. */
function styledLines(value: unknown): { text: string; segments: Segment[] }[] {
  const source = readable(value, true), lines: { text: string; segments: Segment[] }[] = [{ text: '', segments: [] }];
  let color = '', bold = false, offset = 0;
  const append = (text: string) => text.split('\n').forEach((part, index) => {
    if (index) lines.push({ text: '', segments: [] });
    const line = lines[lines.length - 1];
    line.text += part;
    if (part) line.segments.push({ text: part, color, bold });
  });
  for (const match of source.matchAll(/(?:\u001b\[|\u009b)([\d;]*)m/g)) {
    append(source.slice(offset, match.index)); offset = match.index + match[0].length;
    const codes = match[1] ? match[1].split(';').map(Number) : [0];
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (code === 0) { color = ''; bold = false; }
      else if (code === 1) bold = true;
      else if (code === 22) bold = false;
      else if (code === 39) color = '';
      else if (code >= 30 && code <= 37) color = COLORS[code - 30];
      else if (code >= 90 && code <= 97) color = code === 90 ? 'muted' : COLORS[code - 90];
      else if (code === 38 || code === 48) {
        // Consume the whole extended colour so RGB values cannot become SGR commands.
        const mode = codes[++i];
        if (mode === 5) { const index = codes[++i]; if (code === 38) color = index === 8 ? 'muted' : index >= 0 && index < 16 ? COLORS[index % 8] : ''; }
        else if (mode === 2) { i += 3; if (code === 38) color = ''; }
      }
    }
  }
  append(source.slice(offset));
  return lines;
}

/**
 * Entries → lines. stdout/stderr entries are pipe chunks, not lines: chunks of one stream join until a line ends.
 * System entries are whole messages. Each line keeps the entry (seq, time) it began in; `key` is unique and stable.
 */
export function logLines(entries: readonly LogEntry[]): LogLine[] {
  type Run = { stream: string; text: string; parts: { entry: LogEntry; index: number; start: number }[] };
  const runs: Run[] = [], open = new Map<string, Run>();
  entries.forEach((entry, index) => {
    let run = open.get(entry.stream);
    if (!run || entry.stream === 'system') {
      runs.push(run = { stream: entry.stream, text: '', parts: [] });
      if (entry.stream !== 'system') open.set(entry.stream, run);
    }
    run.parts.push({ entry, index, start: run.text.length }); run.text += entry.text;
  });
  const placed = runs.flatMap(run => {
    const starts = [0, ...Array.from(run.text.matchAll(/\r\n?|\n/g), match => match.index + match[0].length)];
    let part = 0;
    return styledLines(run.text).flatMap((line, index, lines) => {
      if (index === lines.length - 1 && !line.text && index > 0) return [];
      while (part + 1 < run.parts.length && run.parts[part + 1].start <= (starts[index] || 0)) part++;
      return [{ entry: run.parts[part].entry, order: run.parts[part].index, line }];
    });
  }).sort((a, b) => a.order - b.order);
  const seen = new Map<number, number>();
  return placed.map(({ entry, line }) => {
    const n = seen.get(entry.seq) ?? 0; seen.set(entry.seq, n + 1);
    return { ...entry, text: line.text, segments: line.segments, level: classifyOutput(line.text, entry.stream), key: `${entry.seq}:${n}` };
  });
}

export const lineMatches = (line: LogLine, { level, stream, query }: LogFilter) =>
  (stream === 'all' || line.stream === stream) && (level === 'all' || line.level === level)
  && (!query || line.text.toLowerCase().includes(query.toLowerCase()));
export const filtering = ({ level, stream, query }: LogFilter) => level !== 'all' || stream !== 'all' || Boolean(query);

export const levelCount = (lines: readonly LogLine[], level: LogLevel) => lines.filter(line => line.level === level).length;

/** What "copy" puts on the clipboard: the lines as filtered, `[time] [stream] text`, no colour codes. */
export const copyText = (lines: readonly LogLine[]) => lines.map(line => `[${line.at}] [${line.stream}] ${line.text}`).join('\n');
