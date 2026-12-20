// What the console shows, worked out from the terminal value alone (no document, clock or server): the stage and mode
// of the one line, which buttons can act, the words around it, and the command cards. console.ts draws only this.
import { selectedSession, type TerminalValue } from '../../data/comfy-terminal.ts';
import type { CommandRecord, TerminalSession } from '../../data/comfy-types.ts';

/** empty: the greeting in the middle (no session yet, or a fresh one with nothing run); started: the line at the bottom. */
type Stage = 'empty' | 'started';
/** reply: a running program asks; command: the shell waits for a command; wait: the shell is busy; closed: no live session. */
type Mode = 'reply' | 'command' | 'wait' | 'closed';
type Action = 'create' | 'interrupt' | 'end' | 'delete-session' | 'save' | 'copy';
export type Card =
  | { kind: 'dropped'; key: 'notice'; count: number }
  | { kind: 'legacy'; key: 'legacy'; output: string }
  | { kind: 'record'; key: string; record: CommandRecord; shut: boolean };

const LIVE = (session: TerminalSession | null) => Boolean(session && session.status !== 'ended');

/** The cards: a note on dropped records, the output from before records existed, then one card per command.
 *  Finished commands fold to one line; the newest and a running one stay open unless the person chose otherwise. */
export function cardsOf(session: TerminalSession | null, opened: ReadonlyMap<string, boolean>): Card[] {
  if (!session || session.commandRecordsVersion !== 1 || !Array.isArray(session.commands) || !session.commands.length) return [];
  const cards: Card[] = [];
  if (session.commandsDropped) cards.push({ kind: 'dropped', key: 'notice', count: session.commandsDropped });
  if (String(session.legacyOutput || '').trim()) cards.push({ kind: 'legacy', key: 'legacy', output: session.legacyOutput });
  const records = session.commands.filter(record => record && typeof record.id === 'string' && typeof record.command === 'string');
  records.forEach((record, index) => {
    const open = opened.get(`${session.id}/${record.id}`) ?? (index === records.length - 1 || record.status === 'running');
    cards.push({ kind: 'record', key: record.id, record, shut: !open });
  });
  return cards;
}

/** A command typed as plain pip/python goes to this PC's own Python: the same command for the environment's Python. */
export function environmentPython(command: string, shell: string) {
  const match = String(command || '').match(/^\s*(pip3?|python3?|py)(?:\.exe)?(?=\s|$)(.*)$/i);
  if (!match) return '';
  return pythonOf(shell) + (/^pip/i.test(match[1]) ? ' -m pip' : '') + match[2];
}
const pythonOf = (shell: string) => shell === 'cmd.exe' ? '"%AWIW_PYTHON%"' : '"$AWIW_PYTHON"';

export const DIAGNOSTICS = ['python', 'pythonPath', 'pip', 'packages'] as const;
type Diagnostic = typeof DIAGNOSTICS[number];
/** The four diagnostic commands, written for the session's shell. */
export function diagnostic(name: Diagnostic, shell: string) {
  const python = pythonOf(shell);
  return { python: `${python} --version`, pythonPath: `${python} -c "import sys; print(sys.executable)"`, pip: `${python} -m pip --version`, packages: `${python} -m pip list` }[name];
}

/** The last three folders of a path, joined as Windows writes them. */
export const folderEnd = (cwd = '') => cwd.split(/[\\/]/).filter(Boolean).slice(-3).join('\\');

/** The next value of ↑/↓ in the command history; `index` = history.length stands for what was being typed. */
export function historyStep(history: readonly string[], index: number | null, typed: string, key: 'ArrowUp' | 'ArrowDown') {
  const start = index ?? history.length;
  const next = Math.max(0, Math.min(history.length, start + (key === 'ArrowUp' ? -1 : 1)));
  return { index: next, text: next === history.length ? typed : history[next] };
}

type NoticeKey = 'noSession' | 'reset' | 'truncated' | 'endedHelp';

/** Everything the screen draws from one terminal value. `busy`: an action is on its way. */
export function consoleView(value: TerminalValue, busy: boolean) {
  const session = selectedSession(value), reply = value.reply, sessions = reply?.sessions ?? [];
  const live = LIVE(session), replying = Boolean(session?.canInput);
  const structured = Boolean(session && session.commandRecordsVersion === 1 && session.commands?.length);
  const allowed: Record<Action, boolean> = {
    create: Boolean(reply) && !sessions.some(item => item.canEnd), interrupt: Boolean(session?.canInterrupt), end: Boolean(session?.canEnd),
    'delete-session': session?.status === 'ended', save: Boolean(session?.canCommand), copy: Boolean(value.output),
  };
  const notices: NoticeKey[] = [];
  if (!session && !value.sessionId && reply) notices.push('noSession');
  if ((session?.restartCount ?? 0) > 0) notices.push('reset');
  if ((session?.retainedFrom ?? 0) > 0) notices.push('truncated');
  if (session?.status === 'ended') notices.push('endedHelp');
  return {
    session, sessions, removed: reply?.removedSessions ?? [], saved: reply?.savedCommands ?? [], shell: reply?.capabilities?.shell ?? '',
    stage: (!session || (live && !structured && !session.history?.length && !session.currentCommand) ? 'empty' : 'started') as Stage,
    mode: (replying ? 'reply' : session?.canCommand ? 'command' : live ? 'wait' : 'closed') as Mode,
    running: ['running', 'interrupting'].includes(session?.status ?? ''),
    structured, notices,
    enabled: (action: Action) => !busy && allowed[action],
    canType: !busy && Boolean(session?.canCommand || replying),
    canInsert: !busy && Boolean(session?.canCommand),
    placeholder: replying ? 'placeholderReply' : session?.canCommand ? 'placeholder' : live ? 'placeholderWait' : 'placeholderClosed',
  } as const;
}
export type ConsoleView = ReturnType<typeof consoleView>;
