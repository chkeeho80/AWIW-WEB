import { createHash } from 'node:crypto';
import { activityText } from './activity-store.mjs';
import { fail } from './app-error.mjs';

const ID = /^[a-f0-9]{32}$/;
const FILTERS = ['view', 'limit', 'scope', 'domain', 'id', 'status', 'q', 'from', 'since', 'to', 'until', 'before', 'sourceId', 'sourceKind','actorKind','clientId','taskPeriod','presentation'];
const ACTIONS = new Set(['pause', 'resume', 'cancel', 'retry']);
const ACTIVE = new Set(['queued', 'running', 'paused']);
const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 24);

function copyData(value, { allowUndefined = false } = {}) {
  function check(item, seen = new Set()) {
    if (item === undefined && allowUndefined) return;
    if (item === null || ['string', 'boolean'].includes(typeof item)) return;
    if (typeof item === 'number' && Number.isFinite(item)) return;
    if (typeof item !== 'object' || seen.has(item) || !Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item))) throw fail(400, 'Use plain Activity data.');
    seen.add(item);
    if (Object.getOwnPropertySymbols(item).length) throw fail(400, 'Use plain Activity data.');
    for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(item))) {
      if (descriptor.get || descriptor.set) throw fail(400, 'Use plain Activity data.');
      check(descriptor.value, seen);
    }
    seen.delete(item);
  }
  check(value);
  return structuredClone(value);
}

function inputData(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw fail(400, 'Use an Activity request object.');
  const value = copyData(input);
  if (Object.keys(value).some(key => !allowed.includes(key))) throw fail(400, 'Unknown Activity request field.');
  return value;
}

function requestSignal(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options) || Object.getPrototypeOf(options) !== Object.prototype || Object.keys(options).some(key => key !== 'signal')) throw fail(400, 'Use Activity request options.');
  const descriptor = Object.getOwnPropertyDescriptor(options, 'signal');
  if (descriptor?.get || descriptor?.set || Object.getOwnPropertySymbols(options).length) throw fail(400, 'Use Activity request options.');
  if (options.signal !== undefined && !(options.signal instanceof AbortSignal)) throw fail(400, 'Use an AbortSignal for Activity requests.');
  if (options.signal?.aborted) throw fail(499, 'Activity request was aborted.');
  return options.signal;
}

// Bind the displayed choice to its meaning, without expiring on each progress tick.
export function activityControlRevision(row, control) {
  return digest(JSON.stringify([row.id, row.status, control.action, control.method, control.url,
    control.body, control.labelEn, control.labelKo]));
}

function activityId(input) {
  if (typeof input.activityId !== 'string' || !ID.test(input.activityId)) throw fail(400, 'Choose a valid Activity record.');
  return input.activityId;
}

function filters(input, tasks = false) {
  const value = inputData(input, FILTERS);
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string' && !(key === 'limit' && typeof item === 'number')) throw fail(400, 'Use scalar Activity filters.');
  }
  if (tasks && value.view !== undefined && value.view !== 'tasks') throw fail(400, 'Task operations use the Tasks view.');
  return tasks ? { ...value, view: 'tasks' } : value;
}

function freezeData(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeData(child);
    Object.freeze(value);
  }
  return value;
}

function readLog(store, input) {
  const id = activityId(input), item = store.read(id);
  const log = activityText(item.detail?.log, 60000);
  if (input.limit !== undefined && !['number', 'string'].includes(typeof input.limit)) throw fail(400, 'Choose a valid Activity log size.');
  const limit = input.limit === undefined ? 8000 : Number(input.limit);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 60000) throw fail(400, 'Choose a log size between 1 and 60000 characters.');
  let offset = 0;
  if (input.after !== undefined) {
    if (typeof input.after !== 'string' || input.after.length > 512) throw fail(400, 'Invalid Activity log cursor.');
    let cursor;
    try { cursor = JSON.parse(Buffer.from(input.after, 'base64url').toString('utf8')); } catch {}
    if (!Array.isArray(cursor) || cursor.length !== 3 || cursor[0] !== id || !Number.isSafeInteger(cursor[1]) || cursor[1] < 0 || typeof cursor[2] !== 'string') throw fail(400, 'Invalid Activity log cursor.');
    offset = cursor[1];
    if (offset > log.length || digest(log.slice(0, offset)) !== cursor[2]) throw fail(409, 'The Activity log changed. Read it again from the beginning.');
  }
  const end = Math.min(log.length, offset + limit), hasMore = end < log.length;
  return {
    activityId: id, text: log.slice(offset, end),
    nextCursor: Buffer.from(JSON.stringify([id, end, digest(log.slice(0, end))])).toString('base64url'),
    complete: !ACTIVE.has(item.status), hasMore,
    truncated: Boolean(item.detail?.logTruncated) || hasMore,
    storedTruncated: Boolean(item.detail?.logTruncated), totalLength: log.length, updatedAt: item.updatedAt,
  };
}

// This boundary admits calls synchronously, copies their input before yielding,
// and drains them before the owner closes SQLite. Stopping observers is separate.
export function createActivityOperations({ store, getTaskController = () => null, refreshActiveWork = () => ({}) }) {
  const pending = new Set();
  let stopped = false;
  async function invoke(input, options, validate, execute) {
    if (stopped) throw fail(503, 'Activity service is stopping.');
    const signal = requestSignal(options), copied = validate(input);
    const task = Promise.resolve().then(() => {
      if (signal?.aborted) throw fail(499, 'Activity request was aborted.');
      return execute(copied, signal);
    }).then(value => copyData(value, { allowUndefined: true }));
    pending.add(task);
    try { return await task; } finally { pending.delete(task); }
  }
  const operations = Object.freeze({
    listActivity(input = {}, options = {}) { return invoke(input, options, filters, (value,signal) => store.listAsync?store.listAsync(value,{signal}):store.list(value)); },
    listTasks(input = {}, options = {}) { return invoke(input, options, value => filters(value, true), (value,signal) => store.listAsync?store.listAsync(value,{signal}):store.list(value)); },
    listActiveWork(input = {}, options = {}) {
      return invoke(input, options, value => {
        const copied=inputData(value,['limit']);
        if(copied.limit!==undefined&&(!['number','string'].includes(typeof copied.limit)||!Number.isSafeInteger(Number(copied.limit))||Number(copied.limit)<1||Number(copied.limit)>20))throw fail(400,'Choose an active work size between 1 and 20.');
        return copied;
      }, value => {
        const observed=refreshActiveWork();
        return {...store.listActiveWork(value),...observed};
      });
    },
    getActivity(input = {}, options = {}) { return invoke(input, options, value => inputData(value, ['activityId']), value => store.read(activityId(value))); },
    dismissTask(input = {}, options = {}) { return invoke(input, options, value => inputData(value, ['activityId']), value => store.dismiss(activityId(value))); },
    dismissSelectedTasks(input = {}, options = {}) {
      return invoke(input, options, value => {
        const copied=inputData(value,['activityIds']);
        if(!Array.isArray(copied.activityIds)||!copied.activityIds.length||copied.activityIds.length>100||copied.activityIds.some(id=>typeof id!=='string'||!ID.test(id))||new Set(copied.activityIds).size!==copied.activityIds.length)throw fail(400,'Choose one to one hundred distinct finished tasks.');
        return copied;
      }, value => store.dismissSelected(value.activityIds));
    },
    dismissCompletedTasks(input = {}, options = {}) { return invoke(input, options, value => inputData(value, []), () => store.dismissCompleted()); },
    readActivityLog(input = {}, options = {}) { return invoke(input, options, value => inputData(value, ['activityId', 'after', 'limit']), value => readLog(store, value)); },
    controlTask(input = {}, options = {}) {
      return invoke(input, options, value => inputData(value, ['activityId', 'action', 'expectedControl']), async (value, signal) => {
        const id = activityId(value);
        if (typeof value.action !== 'string' || !ACTIONS.has(value.action)) throw fail(400, 'Choose a supported task action.');
        if (Object.hasOwn(value, 'expectedControl') &&
            (typeof value.expectedControl !== 'string' || !/^[a-f0-9]{24}$/.test(value.expectedControl))) {
          throw fail(400, 'Invalid task control revision.');
        }
        const controller = getTaskController();
        if (!controller) throw fail(501, 'Task control is unavailable.');
        // Read after the call is admitted and immediately before the dispatcher
        // runs, so a queued caller cannot reuse an obsolete control snapshot.
        const activity = store.read(id);
        const currentControl = activity.controls.find(control => control.action === value.action && control.method === 'POST' && /^\/api\/[a-zA-Z0-9_/?=&.%-]+$/.test(control.url || ''));
        if (!currentControl || (value.expectedControl !== undefined &&
            activityControlRevision(activity, currentControl) !== value.expectedControl)) {
          throw fail(409, 'This task action is no longer available.');
        }
        return controller({ activityId: id, action: value.action, activity: freezeData(copyData(activity)), currentControl: freezeData(copyData(currentControl)), signal });
      });
    },
  });
  return { operations, stop() { stopped = true; }, drain() { return Promise.allSettled([...pending]); } };
}
