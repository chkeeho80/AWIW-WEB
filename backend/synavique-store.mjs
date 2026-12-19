import { createChoicePurposeReader, createRequestMatcher } from './reminique-choice-purpose.mjs';
import { choiceFields } from './reminique-choice-domains.mjs';
import { SYNAVIQUE_PROVIDERS } from '../shared/synavique-provider-ids.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { normalizeActivity } from './synavique-activity.mjs';
import { SYNAVIQUE_APP_APPROVAL_MODES } from './synavique-app-permissions.mjs';
import { normalizeSynaviqueMediaPreview } from './synavique-media-previews.mjs';
import { createReasonJournal } from './reminique-reasons.mjs';

export function synaviqueError(message, statusCode = 400, code = 'INVALID_REQUEST') {
  return Object.assign(new Error(message), { statusCode, code });
}

export function defaultSettings(projectPath = '') {
  return {
    projectPath,
    models: { codex: '', claude: '', grok: '', gemini: '' },
    reasoning: { codex: '', claude: '', grok: '', gemini: '' },
    commands: { codex: '', claude: '', grok: '', gemini: '' },
    permissions: { mode: 'read', web: true, allowedDirectories: [], commands: [], mcpTools: [], appApproval: 'ask' },
  };
}

function shortString(value, name, limit = 200) {
  if (typeof value !== 'string' || value.length > limit || value.includes('\0')) {
    throw synaviqueError(`${name} 값을 확인해 주세요.`);
  }
  return value.trim();
}

function stringList(value, name, limit = 40) {
  if (!Array.isArray(value) || value.length > limit) throw synaviqueError(`${name} 목록을 확인해 주세요.`);
  return [...new Set(value.map(item => shortString(item, name, 500)).filter(Boolean))];
}

export function normalizeSettings(value = {}, previous = defaultSettings()) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw synaviqueError('설정은 객체여야 합니다.');
  const baseline = defaultSettings(previous?.projectPath || '');
  const next = { ...baseline, ...structuredClone(previous),
    models: { ...baseline.models, ...previous?.models },
    reasoning: { ...baseline.reasoning, ...previous?.reasoning },
    commands: { ...baseline.commands, ...previous?.commands },
    permissions: { ...baseline.permissions, ...previous?.permissions },
  };
  if ('projectPath' in value) {
    next.projectPath = shortString(value.projectPath, '프로젝트 폴더', 2000);
    if (next.projectPath && !isAbsolute(next.projectPath)) throw synaviqueError('프로젝트는 절대 경로를 입력해 주세요.');
    if (next.projectPath) next.projectPath = resolve(next.projectPath);
  }
  delete next.editAgent; // a leftover of the removed file-editing feature in older saved settings
  for (const group of ['models', 'commands', 'reasoning']) {
    if (!(group in value)) continue;
    if (!value[group] || typeof value[group] !== 'object' || Array.isArray(value[group])) throw synaviqueError('AI 설정을 확인해 주세요.');
    for (const provider of SYNAVIQUE_PROVIDERS) {
      if (!(provider in value[group])) continue;
      const label = group === 'models' ? '모델' : group === 'reasoning' ? '추론 단계' : 'CLI 경로';
      const entry = shortString(value[group][provider], label, group === 'models' ? 150 : group === 'reasoning' ? 80 : 2000);
      if (entry.startsWith('-') || /[\r\n]/.test(entry)) throw synaviqueError('모델과 CLI 경로에 실행 옵션을 입력할 수 없습니다.');
      if (group === 'reasoning' && entry && !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(entry)) throw synaviqueError('추론 단계 값을 확인해 주세요.');
      next[group][provider] = entry;
    }
  }
  if ('permissions' in value) {
    const p = value.permissions;
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw synaviqueError('작업 권한을 확인해 주세요.');
    if ('mode' in p) {
      if (p.mode !== 'read') throw synaviqueError('지원하지 않는 작업 모드입니다.');
      next.permissions.mode = p.mode;
    }
    if ('web' in p) {
      if (typeof p.web !== 'boolean') throw synaviqueError('웹 도구 설정을 확인해 주세요.');
      next.permissions.web = p.web;
    }
    if ('appApproval' in p) {
      if (!SYNAVIQUE_APP_APPROVAL_MODES.includes(p.appApproval)) throw synaviqueError('AWIW 도구 승인 방식을 확인해 주세요.', 400, 'INVALID_APP_APPROVAL');
      next.permissions.appApproval = p.appApproval;
    }
    for (const key of ['allowedDirectories', 'commands', 'mcpTools']) {
      if (key in p && stringList(p[key], key).length) throw synaviqueError('이 대화에서는 로컬 파일을 수정할 수 없습니다.', 400, 'FILE_WORK_UNAVAILABLE');
    }
  }
  // These three stay as empty lists only because saved AI sessions are matched by the shape of these settings.
  next.permissions.mode = 'read';
  for (const key of ['allowedDirectories', 'commands', 'mcpTools']) next.permissions[key] = [];
  return next;
}

export function settingsFingerprint(settings, provider) {
  // Preserve legacy session fingerprints when the new setting is still ask.
  // Changing an actual grant invalidates Claude's resumed native policy while
  // its complete conversation remains in the application's saved history.
  const { appApproval, ...permissions } = settings.permissions;
  return createHash('sha256').update(JSON.stringify({
    projectPath: settings.projectPath,
    model: settings.models[provider],
    ...(settings.reasoning?.[provider] ? { reasoning: settings.reasoning[provider] } : {}),
    command: settings.commands[provider],
    permissions: appApproval && appApproval !== 'ask' ? { ...permissions, appApproval } : permissions,
  })).digest('hex');
}

const decode = (value, fallback = null) => { try { return JSON.parse(value); } catch { return fallback; } };

export function usesMainSession(execution, kind = 'chat') {
  // Isolated reviewers and automatic editor turns never replace or resume the
  // separately saved main conversation, including a reviewer's first chat row.
  if (execution?.freshSession === true || execution?.sessionMode === 'fresh' || execution?.mainSession === false) return false;
  if (typeof execution?.sessionIdUsed === 'boolean') return execution.sessionIdUsed;
  if (execution?.sessionMode === 'resume') return true;
  if (execution?.sessionMode === 'new') return false;
  if (execution?.mainSession === true) return true;
  // Older rows have no session-use metadata. Infer the isolated roles they did
  // record, while retaining main-chat invalidation for older resumed requests.
  if (execution?.taskAuthorized === true && execution?.canEdit === false) return false;
  const automatic = ['review', 'mention', 'discussion'];
  return !automatic.includes(kind) && !automatic.includes(execution?.origin);
}

export async function createSynaviqueStore({ directory, memoryHistory, appRoot = process.cwd() }) {
  await mkdir(directory, { recursive: true });
  const db = new DatabaseSync(resolve(directory, 'synavique.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
      settings TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
      purpose TEXT NOT NULL DEFAULT 'general', owner_id TEXT, owner_provider TEXT
    );
    CREATE TABLE IF NOT EXISTS room_handoffs (
      room_id TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
      work_key TEXT NOT NULL, enabled INTEGER NOT NULL, token TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
      room_id TEXT NOT NULL REFERENCES rooms(id), role TEXT NOT NULL,
      provider TEXT, kind TEXT NOT NULL, content TEXT NOT NULL, status TEXT NOT NULL,
      parent_id TEXT, usage TEXT, execution TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS messages_room_seq ON messages(room_id, seq);
    CREATE TABLE IF NOT EXISTS sessions (
      room_id TEXT NOT NULL REFERENCES rooms(id), provider TEXT NOT NULL,
      fingerprint TEXT NOT NULL, session_id TEXT NOT NULL, cursor_seq INTEGER NOT NULL,
      updated_at TEXT NOT NULL, PRIMARY KEY(room_id, provider)
    );
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS message_activities (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      event_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL,
      detail TEXT NOT NULL, status TEXT NOT NULL, duration_ms REAL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(message_id,event_id)
    );
    CREATE INDEX IF NOT EXISTS activities_message_seq ON message_activities(message_id,seq);
  `);
  if (!db.prepare('PRAGMA table_info(messages)').all().some(column => column.name === 'execution')) {
    db.exec('ALTER TABLE messages ADD COLUMN execution TEXT');
  }
  if (!db.prepare('PRAGMA table_info(messages)').all().some(column => column.name === 'attachments')) {
    db.exec('ALTER TABLE messages ADD COLUMN attachments TEXT');
  }
  if (!db.prepare('PRAGMA table_info(messages)').all().some(column => column.name === 'media_previews')) {
    db.exec('ALTER TABLE messages ADD COLUMN media_previews TEXT');
  }
  if (!db.prepare('PRAGMA table_info(rooms)').all().some(column => column.name === 'deleted_at')) {
    db.exec('ALTER TABLE rooms ADD COLUMN deleted_at TEXT');
  }
  if (!db.prepare('PRAGMA table_info(rooms)').all().some(column => column.name === 'purpose')) {
    db.exec("ALTER TABLE rooms ADD COLUMN purpose TEXT NOT NULL DEFAULT 'general'");
  }
  if (!db.prepare('PRAGMA table_info(rooms)').all().some(column => column.name === 'owner_id')) {
    db.exec('ALTER TABLE rooms ADD COLUMN owner_id TEXT');
  }
  if (!db.prepare('PRAGMA table_info(rooms)').all().some(column => column.name === 'owner_provider')) {
    db.exec('ALTER TABLE rooms ADD COLUMN owner_provider TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS rooms_deleted_at ON rooms(deleted_at)');
  // Rooms the retired Director pages kept for their films, AI influencers and a test canvas have no screen any more:
  // remove them with their messages, and the owner rules that only those rooms used.
  db.exec(`DROP INDEX IF EXISTS rooms_director_owner; DROP INDEX IF EXISTS rooms_influencer_owner;
    DROP TRIGGER IF EXISTS rooms_owner_binding_immutable; DROP TRIGGER IF EXISTS rooms_owner_provider_immutable;`);
  if (db.prepare("SELECT 1 FROM rooms WHERE purpose<>'general' LIMIT 1").get()) {
    const columns = table => db.prepare(`PRAGMA table_info("${table}")`).all().map(column => column.name);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('rooms','messages','sqlite_sequence')").all().map(row => row.name);
    const retired = "SELECT id FROM rooms WHERE purpose<>'general'", retiredMessages = `SELECT id FROM messages WHERE room_id IN (${retired})`;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const table of tables) {
        const names = columns(table);
        if (names.includes('message_id')) db.exec(`DELETE FROM "${table}" WHERE message_id IN (${retiredMessages})`);
        if (names.includes('room_id')) db.exec(`DELETE FROM "${table}" WHERE room_id IN (${retired})`);
      }
      db.exec(`DELETE FROM messages WHERE room_id IN (${retired})`);
      db.exec(`DELETE FROM rooms WHERE purpose<>'general'`);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  const activityFrom = row => row && ({
    id: row.event_id, kind: row.kind, label: row.label, detail: row.detail, status: row.status,
    ...(Number.isFinite(row.duration_ms) ? { durationMs: row.duration_ms } : {}),
    createdAt: row.created_at, updatedAt: row.updated_at,
  });
  const activitiesFor = id => db.prepare('SELECT * FROM message_activities WHERE message_id=? ORDER BY seq').all(id).map(activityFrom);
  // Read only recorded participation and the latest user's exact run mode.
  const roomSummaryColumns = `(SELECT group_concat(DISTINCT p.provider) FROM messages p WHERE p.room_id=r.id AND p.role='assistant' AND p.provider IN ('codex','claude','grok','gemini')) provider_ids`;
  function roomSummary(row) {
    const present = new Set((row.provider_ids || '').split(','));
    return { providerIds: SYNAVIQUE_PROVIDERS.filter(id => present.has(id)) };
  }
  const roomFrom = row => row && ({
    id: row.id, title: row.title, note: row.note,
    settings: normalizeSettings(decode(row.settings, {}) || {}, defaultSettings(resolve(appRoot))),
    createdAt: row.created_at, updatedAt: row.updated_at, deletedAt: row.deleted_at || null,
    ...('last_message' in row ? { lastMessage: row.last_message || '' } : {}),
    ...('provider_ids' in row && row.purpose === 'general' ? roomSummary(row) : {}),
  });
  const messageFrom = (row, activities = null) => row && ({
    id: row.id, seq: row.seq, roomId: row.room_id, role: row.role,
    provider: row.provider, kind: row.kind, content: row.content,
    status: row.status, parentId: row.parent_id,
    usage: decode(row.usage), execution: decode(row.execution), attachments: decode(row.attachments, []) || [],
    mediaPreviews: (decode(row.media_previews, []) || []).map(normalizeSynaviqueMediaPreview).filter(Boolean).slice(0, 24), activities: activities ?? activitiesFor(row.id),
    createdAt: row.created_at, updatedAt: row.updated_at,
  });
  const touch = id => db.prepare('UPDATE rooms SET updated_at=? WHERE id=?').run(new Date().toISOString(), id);
  function getDefaults() {
    const row = db.prepare("SELECT value FROM app_settings WHERE key='ai-defaults'").get();
    return normalizeSettings(decode(row?.value, {}) || {}, defaultSettings(resolve(appRoot)));
  }
  function updateDefaults(settings) {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)
      || Object.keys(settings).some(key => !['models', 'reasoning', 'commands', 'permissions'].includes(key))
      || 'permissions' in settings && (!settings.permissions || typeof settings.permissions !== 'object' || Array.isArray(settings.permissions)
        || Object.keys(settings.permissions).some(key => key !== 'appApproval'))) {
      throw synaviqueError('기본 AI 설정에는 모델, 추론 단계, CLI 경로와 AWIW 승인 방식만 저장할 수 있습니다.');
    }
    const next = normalizeSettings(settings, getDefaults());
    db.prepare("INSERT INTO app_settings VALUES('ai-defaults',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
      .run(JSON.stringify(next), new Date().toISOString());
    return getDefaults();
  }
  function getRoom(id, { includeDeleted = false } = {}) {
    const room = roomFrom(db.prepare(`SELECT r.*, ${roomSummaryColumns} FROM rooms r WHERE r.id=?${includeDeleted ? '' : ' AND r.deleted_at IS NULL'}`).get(id));
    if (!room) throw synaviqueError('대화방을 찾을 수 없습니다.', 404, 'ROOM_NOT_FOUND');
    return room;
  }
  function createRoom(input = {}) {
    if (input && ['purpose','ownerId','owner_id','provider','owner_provider'].some(key => Object.hasOwn(input, key))) {
      throw synaviqueError('일반 대화방에서 작품 소유 연결을 지정할 수 없습니다.', 400, 'ROOM_OWNER_BINDING_FORBIDDEN');
    }
    const { title = '새로운 대화', settings, note = '' } = input;
    const id = randomUUID(), now = new Date().toISOString();
    const next = normalizeSettings(settings || {}, getDefaults());
    const name = shortString(title, '대화방 이름', 120) || '새로운 대화';
    db.prepare('INSERT INTO rooms(id,title,note,settings,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(id, name, shortString(note, '기억할 내용', 12000), JSON.stringify(next), now, now);
    return getRoom(id);
  }
  const isGeneralRoom = id => Boolean(db.prepare("SELECT 1 FROM rooms WHERE id=? AND purpose='general'").get(id));
  function addMessage(roomId, value) {
    const room=getRoom(roomId);
    const id = randomUUID(), now = new Date().toISOString();
    db.prepare(`INSERT INTO messages(id,room_id,role,provider,kind,content,status,parent_id,usage,execution,created_at,updated_at,attachments)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, roomId, value.role, value.provider || null, value.kind || 'chat',
      value.content || '', value.status || 'complete', value.parentId || null,
      value.usage ? JSON.stringify(value.usage) : null, value.execution ? JSON.stringify(value.execution) : null, now, now,
      value.attachments?.length ? JSON.stringify(value.attachments) : null);
    touch(roomId);
    const message=messageFrom(db.prepare('SELECT * FROM messages WHERE id=?').get(id));
    memoryHistory?.message(message);
    return message;
  }
  function recordActivity(roomId, messageId, value) {
    getRoom(roomId);
    const message = db.prepare('SELECT room_id FROM messages WHERE id=?').get(messageId);
    if (!message || message.room_id !== roomId) throw synaviqueError('메시지를 찾을 수 없습니다.', 404);
    const activity = normalizeActivity(value);
    if (!activity) return null;
    const previous = db.prepare('SELECT * FROM message_activities WHERE message_id=? AND event_id=?').get(messageId, activity.id);
    if (!previous && db.prepare('SELECT COUNT(*) count FROM message_activities WHERE message_id=?').get(messageId).count >= 200) return null;
    if (previous && previous.status !== 'running' && activity.status === 'running') return activityFrom(previous);
    const now = new Date().toISOString();
    const duration = activity.durationMs ?? previous?.duration_ms ?? (previous?.status === 'running' && activity.status !== 'running'
      ? Math.max(0, Date.parse(now) - Date.parse(previous.created_at)) : null);
    db.prepare(`INSERT INTO message_activities(message_id,event_id,kind,label,detail,status,duration_ms,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(message_id,event_id) DO UPDATE SET
      kind=excluded.kind,label=excluded.label,detail=excluded.detail,status=excluded.status,
      duration_ms=excluded.duration_ms,updated_at=excluded.updated_at`).run(messageId, activity.id, activity.kind,
      activity.label, activity.detail || previous?.detail || '', activity.status, duration, previous?.created_at || now, now);
    return activityFrom(db.prepare('SELECT * FROM message_activities WHERE message_id=? AND event_id=?').get(messageId, activity.id));
  }
  function finishActivities(messageId, status) {
    if (!['info', 'error', 'cancelled'].includes(status)) throw synaviqueError('작업 종료 상태를 확인해 주세요.');
    const message = db.prepare('SELECT room_id FROM messages WHERE id=?').get(messageId);
    if (!message) throw synaviqueError('메시지를 찾을 수 없습니다.', 404);
    getRoom(message.room_id);
    return db.prepare("SELECT * FROM message_activities WHERE message_id=? AND status='running' ORDER BY seq").all(messageId)
      .map(row => recordActivity(message.room_id, messageId, { ...activityFrom(row), status }));
  }
  function listMessages(roomId, { includeActivities = true } = {}) {
    getRoom(roomId);
    if (!includeActivities) return db.prepare('SELECT * FROM messages WHERE room_id=? ORDER BY seq').all(roomId).map(row => messageFrom(row, []));
    const activities = new Map();
    for (const row of db.prepare(`SELECT a.* FROM message_activities a JOIN messages m ON m.id=a.message_id
      WHERE m.room_id=? ORDER BY a.seq`).all(roomId)) {
      if (!activities.has(row.message_id)) activities.set(row.message_id, []);
      activities.get(row.message_id).push(activityFrom(row));
    }
    return db.prepare('SELECT * FROM messages WHERE room_id=? ORDER BY seq').all(roomId).map(row => messageFrom(row, activities.get(row.id) || []));
  }
  function getMessage(roomId, messageId) {
    getRoom(roomId);
    const row = db.prepare('SELECT * FROM messages WHERE room_id=? AND id=?').get(roomId, messageId);
    if (!row) throw synaviqueError('메시지를 찾을 수 없습니다.', 404, 'MESSAGE_NOT_FOUND');
    const message = messageFrom(row);
    return { ...message, activityCount: message.activities.length, detailsLoaded: true };
  }
  function listTimeline(roomId, { limit = 40, beforeSeq = null, fromSeq = null, toSeq = null, aroundId = null } = {}) {
    getRoom(roomId);
    const cursorValid = value => value === null || Number.isSafeInteger(value) && value > 0;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !cursorValid(beforeSeq) || !cursorValid(fromSeq) || !cursorValid(toSeq)
      || toSeq !== null && (fromSeq === null || toSeq < fromSeq)
      || aroundId !== null && (typeof aroundId !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(aroundId))
      || [beforeSeq, fromSeq, aroundId].filter(value => value !== null).length > 1) {
      throw synaviqueError('대화 표시 범위를 확인해 주세요.', 400, 'INVALID_TIMELINE_QUERY');
    }
    const select = 'SELECT m.*, (SELECT COUNT(*) FROM message_activities a WHERE a.message_id=m.id) activity_count FROM messages m WHERE m.room_id=?';
    let rows;
    if (fromSeq !== null) {
      // A resync covers the already-loaded contiguous window, including edits
      // to older rows. It is intentionally not capped to one new page.
      rows = toSeq === null ? db.prepare(select + ' AND m.seq>=? ORDER BY m.seq').all(roomId, fromSeq)
        : db.prepare(select + ' AND m.seq>=? AND m.seq<=? ORDER BY m.seq').all(roomId, fromSeq, toSeq);
    } else if (aroundId !== null) {
      const target = db.prepare('SELECT seq FROM messages WHERE room_id=? AND id=?').get(roomId, aroundId);
      if (!target) throw synaviqueError('메시지를 찾을 수 없습니다.', 404, 'MESSAGE_NOT_FOUND');
      const left = db.prepare(select + ' AND m.seq<=? ORDER BY m.seq DESC LIMIT ?').all(roomId, target.seq, Math.floor(limit / 2) + 1).reverse();
      const right = db.prepare(select + ' AND m.seq>? ORDER BY m.seq LIMIT ?').all(roomId, target.seq, limit - left.length);
      rows = [...left, ...right];
      if (rows.length < limit && left.length) {
        const earlier = db.prepare(select + ' AND m.seq<? ORDER BY m.seq DESC LIMIT ?').all(roomId, left[0].seq, limit - rows.length).reverse();
        rows = [...earlier, ...rows];
      }
    } else {
      rows = beforeSeq === null
        ? db.prepare(select + ' ORDER BY m.seq DESC LIMIT ?').all(roomId, limit).reverse()
        : db.prepare(select + ' AND m.seq<? ORDER BY m.seq DESC LIMIT ?').all(roomId, beforeSeq, limit).reverse();
    }
    const firstSeq = rows[0]?.seq ?? null, lastSeq = rows.at(-1)?.seq ?? null;
    const included = new Set(rows.map(row => row.id));
    const parentIds = [...new Set(rows.map(row => row.parent_id).filter(id => id && !included.has(id)))];
    const parents = parentIds.length ? db.prepare('SELECT id,role,provider,substr(content,1,160) content FROM messages WHERE room_id=? AND id IN (' + parentIds.map(() => '?').join(',') + ')')
      .all(roomId, ...parentIds).map(parent => ({ ...parent, partial: true, contextOnly: true })) : [];
    return {
      messages: rows.map(row => ({ ...messageFrom(row, []), activityCount: row.activity_count, detailsLoaded: false })),
      page: { hasMoreBefore: firstSeq !== null && Boolean(db.prepare('SELECT 1 FROM messages WHERE room_id=? AND seq<? LIMIT 1').get(roomId, firstSeq)),
        hasMoreAfter: lastSeq !== null && Boolean(db.prepare('SELECT 1 FROM messages WHERE room_id=? AND seq>? LIMIT 1').get(roomId, lastSeq)),
        firstSeq, lastSeq, totalCount: db.prepare('SELECT COUNT(*) count FROM messages WHERE room_id=?').get(roomId).count },
      parents,
    };
  }
  const choicePurpose=createChoicePurposeReader(db,memoryHistory);
  let referenceCache;
  return {
    reasons:createReasonJournal(db),
    choicePurpose:choicePurpose.read,
    matchChoiceRequests:createRequestMatcher(db),
    getRoom, createRoom, isGeneralRoom, addMessage, getDefaults, updateDefaults, recordActivity, finishActivities,
    // Never put the work link in room settings, exported messages or the transcript.
    handoff(id) {
      getRoom(id);
      return db.prepare('SELECT work_key AS key, enabled, token FROM room_handoffs WHERE room_id=?').get(id);
    },
    setHandoff(id,key,enabled,expected) {
      getRoom(id);
      const token=randomUUID();
      // A native conversation can remember earlier turns even after disconnect.
      // Another work always starts in a separate room.
      const result=expected
        ? db.prepare('UPDATE room_handoffs SET enabled=?,token=? WHERE room_id=? AND work_key=? AND token=?')
          .run(+enabled,token,id,key,expected)
        : db.prepare('INSERT OR IGNORE INTO room_handoffs VALUES(?,?,?,?)').run(id,key,+enabled,token);
      if(!result.changes)throw synaviqueError('작품 연결이 바뀌었어요. 다시 확인해 주세요.',409);
      return token;
    },
    // Only explicit Library references in completed, visible conversations.
    // An uploaded file, a generatedImageId and a Civitai id are different namespaces.
    reminiqueReferences() {
      // Local writes and commits made by another connection invalidate the index.
      const { generation } = db.prepare("SELECT total_changes() || '/' || data_version AS generation FROM pragma_data_version").get();
      if (referenceCache?.generation === generation) return referenceCache.rows;
      const rows = db.prepare(`SELECT DISTINCT
        a.value ->> '$.assetId' AS asset, m.room_id AS owner, m.id AS anchor,
        CASE WHEN m.role='user' THEN 'attachment' ELSE 'preview' END AS kind,
        CASE WHEN m.role='user' THEN a.value ->> '$.revision' END AS revision,
        m.created_at AS at
        FROM messages m JOIN rooms r ON r.id=m.room_id,
          json_each(CASE WHEN m.role='user' AND json_valid(m.attachments) THEN m.attachments
            WHEN m.role='assistant' AND json_valid(m.media_previews) THEN m.media_previews END) a
        WHERE r.deleted_at IS NULL AND r.purpose='general' AND m.status='complete'
          AND a.type='object' AND json_type(a.value,'$.assetId')='text'
          AND COALESCE(a.value ->> '$.kind',a.value ->> '$.mediaType','image') IN ('image','video','audio')
          AND ((m.role='user' AND a.value ->> '$.origin'='asset')
            OR (m.role='assistant' AND a.value ->> '$.source'='asset'))`).all();
      referenceCache = { generation, rows };
      return rows;
    },
    reminiqueExcerpt(owner, anchor) {
      return db.prepare(`SELECT r.title,substr(m.content,1,240) AS label FROM rooms r
        JOIN messages m ON m.room_id=r.id WHERE r.id=? AND m.id=? AND m.status='complete'
        AND r.deleted_at IS NULL AND r.purpose='general'`).get(owner, anchor);
    },
    listRooms() {
      return db.prepare(`SELECT r.*, ${roomSummaryColumns}, (SELECT content FROM messages m WHERE m.room_id=r.id AND m.role!='system' ORDER BY seq DESC LIMIT 1) last_message
        FROM rooms r WHERE r.purpose='general' AND r.deleted_at IS NULL ORDER BY updated_at DESC, id`).all().map(roomFrom);
    },
    listTrash() {
      return db.prepare(`SELECT r.*, ${roomSummaryColumns}, (SELECT content FROM messages m WHERE m.room_id=r.id AND m.role!='system' ORDER BY seq DESC LIMIT 1) last_message
        FROM rooms r WHERE r.purpose='general' AND r.deleted_at IS NOT NULL ORDER BY deleted_at DESC, id`).all().map(roomFrom);
    },
    trashRoom(id) {
      const room = getRoom(id, { includeDeleted: true });
      if (!room.deletedAt) {
        const now = new Date().toISOString();
        db.prepare('UPDATE rooms SET deleted_at=?,updated_at=? WHERE id=?').run(now, now, id);
        choicePurpose.forget(id);
        try { memoryHistory?.modelExperience?.forgetTarget?.('t:'+id); } catch { /* Optional use evidence. */ }
        for(const field of choiceFields){
          const choices=memoryHistory?.[field];
          try { choices?.forgetRoom(id); } catch { /* Optional local history. */ }
        }
      }
      return getRoom(id, { includeDeleted: true });
    },
    restoreRoom(id) {
      const room = getRoom(id, { includeDeleted: true });
      if (room.deletedAt) db.prepare('UPDATE rooms SET deleted_at=NULL,updated_at=? WHERE id=?').run(new Date().toISOString(), id);
      return getRoom(id);
    },
    // Permanent removal: only a general conversation already in the trash.
    purgeRoom(id) {
      const row = db.prepare("SELECT id, title, deleted_at FROM rooms WHERE id=? AND purpose='general'").get(id);
      if (!row) throw synaviqueError('대화방을 찾을 수 없습니다.', 404, 'ROOM_NOT_FOUND');
      if (!row.deleted_at) throw synaviqueError('휴지통으로 옮긴 대화만 완전히 지울 수 있습니다.', 409, 'ROOM_NOT_IN_TRASH');
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM message_activities WHERE message_id IN (SELECT id FROM messages WHERE room_id=?)').run(id);
        db.prepare('DELETE FROM messages WHERE room_id=?').run(id);
        db.prepare('DELETE FROM sessions WHERE room_id=?').run(id);
        db.prepare('DELETE FROM rooms WHERE id=?').run(id);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      choicePurpose.forget(id);
      return { id: row.id, title: row.title };
    },
    listMessages, listTimeline, getMessage,
    listPromptMessages(roomId) { return listMessages(roomId, { includeActivities: false }); },
    hasUserAttachment(roomId, attachmentId) {
      getRoom(roomId);
      return Boolean(db.prepare(`SELECT 1 FROM messages m, json_each(m.attachments) a
        WHERE m.room_id=? AND m.role='user' AND m.status='complete' AND json_extract(a.value,'$.id')=? LIMIT 1`).get(roomId, attachmentId));
    },
    updateMessage(id, patch) {
      const previous = db.prepare('SELECT * FROM messages WHERE id=?').get(id);
      if (!previous) throw synaviqueError('메시지를 찾을 수 없습니다.', 404);
      const room=getRoom(previous.room_id);
      const execution = 'execution' in patch ? (patch.execution ? { ...(decode(previous.execution) || {}), ...patch.execution } : null) : decode(previous.execution);
      db.prepare('UPDATE messages SET content=?,status=?,usage=?,execution=?,updated_at=? WHERE id=?').run(
        patch.content ?? previous.content, patch.status ?? previous.status,
        'usage' in patch ? JSON.stringify(patch.usage) : previous.usage,
        execution ? JSON.stringify(execution) : null,
        new Date().toISOString(), id,
      );
      if(previous.role==='user')choicePurpose.forget(previous.room_id);
      touch(previous.room_id);
      const message=messageFrom(db.prepare('SELECT * FROM messages WHERE id=?').get(id));
      if (previous.status!=='complete') memoryHistory?.message(message);
      return message;
    },
    addMediaPreviews(roomId, messageId, previews) {
      getRoom(roomId);
      const previous = db.prepare('SELECT * FROM messages WHERE id=? AND room_id=?').get(messageId, roomId);
      if (!previous || previous.role !== 'assistant' || previous.status !== 'streaming') throw synaviqueError('미리보기 응답이 이미 종료되었습니다.', 409, 'MEDIA_PREVIEW_EXPIRED');
      const current = new Map((decode(previous.media_previews, []) || []).map(normalizeSynaviqueMediaPreview).filter(Boolean).map(item => [item.id, item]));
      for (const raw of (Array.isArray(previews) ? previews : []).slice(0, 6)) {
        const item = normalizeSynaviqueMediaPreview(raw);
        if (item && (current.has(item.id) || current.size < 24)) current.set(item.id, item);
      }
      db.prepare('UPDATE messages SET media_previews=?,updated_at=? WHERE id=?').run(JSON.stringify([...current.values()]), new Date().toISOString(), messageId);
      touch(roomId);
      return messageFrom(db.prepare('SELECT * FROM messages WHERE id=?').get(messageId));
    },
    updateRoom(id, patch) {
      if (patch && ['purpose','ownerId','owner_id','provider','owner_provider'].some(key => Object.hasOwn(patch, key))) {
        throw synaviqueError('대화방의 작품 소유 연결은 변경할 수 없습니다.', 400, 'ROOM_OWNER_BINDING_IMMUTABLE');
      }
      const room = getRoom(id);
      const title = 'title' in patch ? shortString(patch.title, '대화방 이름', 120) : room.title;
      const note = 'note' in patch ? shortString(patch.note, '기억할 내용', 12000) : room.note;
      const settings = 'settings' in patch ? normalizeSettings(patch.settings, room.settings) : room.settings;
      const changed = JSON.stringify(settings) !== JSON.stringify(room.settings);
      let sessionReset = false;
      db.prepare('UPDATE rooms SET title=?,note=?,settings=?,updated_at=? WHERE id=?').run(
        title || '새로운 대화', note, JSON.stringify(settings), new Date().toISOString(), id,
      );
      if (changed) for (const provider of SYNAVIQUE_PROVIDERS) {
        if (provider !== 'codex' && settingsFingerprint(settings, provider) !== settingsFingerprint(room.settings, provider)) {
          sessionReset = true;
          db.prepare('DELETE FROM sessions WHERE room_id=? AND provider=?').run(id, provider);
        }
      }
      return { room: getRoom(id), sessionReset };
    },
    getSession(roomId, provider, fingerprint) {
      getRoom(roomId);
      const row = db.prepare('SELECT * FROM sessions WHERE room_id=? AND provider=? AND fingerprint=?').get(roomId, provider, fingerprint);
      return row ? { sessionId: row.session_id, cursorSeq: row.cursor_seq } : null;
    },
    saveSession(roomId, provider, fingerprint, sessionId, cursorSeq) {
      getRoom(roomId);
      db.prepare(`INSERT INTO sessions VALUES(?,?,?,?,?,?) ON CONFLICT(room_id,provider)
        DO UPDATE SET fingerprint=excluded.fingerprint,session_id=excluded.session_id,cursor_seq=excluded.cursor_seq,updated_at=excluded.updated_at`)
        .run(roomId, provider, fingerprint, sessionId, cursorSeq, new Date().toISOString());
    },
    clearSession(roomId, provider) {
      getRoom(roomId);
      db.prepare('DELETE FROM sessions WHERE room_id=? AND provider=?').run(roomId, provider);
    },
    recoverInterrupted() {
      const interrupted = db.prepare("SELECT m.* FROM messages m JOIN rooms r ON r.id=m.room_id WHERE m.status='streaming' AND r.deleted_at IS NULL").all();
      const rooms = new Set(interrupted.map(row => row.room_id));
      const now = new Date().toISOString();
      for (const row of interrupted) {
        finishActivities(row.id, 'cancelled');
        const execution = decode(row.execution);
        const elapsed = execution?.startedAt ? Date.parse(now) - Date.parse(execution.startedAt) : NaN;
        const failure = execution?.failure && typeof execution.failure === 'object' && !Array.isArray(execution.failure) ? execution.failure : {
          code: 'APP_INTERRUPTED', message: '앱 실행이 중단되어 이 응답을 종료했습니다. 완료된 변경은 되돌리지 않았습니다.', cancelled: true,
        };
        const recovered = { ...execution, finishedAt: now, failure, ...(Number.isFinite(elapsed) && elapsed >= 0 ? { durationMs: elapsed } : {}) };
        db.prepare('UPDATE messages SET status=?,execution=?,updated_at=? WHERE id=?').run('cancelled', JSON.stringify(recovered), now, row.id);
        if (row.role === 'assistant' && row.provider && row.provider !== 'codex' && usesMainSession(execution, row.kind)) {
          db.prepare('DELETE FROM sessions WHERE room_id=? AND provider=?').run(row.room_id, row.provider);
        }
      }
      for (const roomId of rooms) {
        addMessage(roomId, { role: 'system', kind: 'notice', content: '웹앱이 다시 시작되었습니다. 중단된 응답은 기록에 보관했고, 다음 요청에서는 저장된 대화로 맥락을 복구합니다.' });
      }
      return rooms.size;
    },
    close() { db.close(); },
  };
}
