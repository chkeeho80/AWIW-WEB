import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const MAX_PACKAGE_BYTES = 256 * 1024;
const MAX_SCRIPTS = 100;
const MAX_SCRIPT_BYTES = 16 * 1024;
const npmLocks = ['package-lock.json', 'npm-shrinkwrap.json'];
const otherLocks = ['pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'];
const scriptName = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,79}$/;
const relevantScript = /^(test|lint|typecheck|type-check|type_check|check)(?:[:._-][A-Za-z0-9][A-Za-z0-9:._-]*)?$/i;
const npmWarning = '스크립트 이름만으로 읽기 전용을 보장하지 않습니다. npm run은 스크립트 본문과 pre/post 작업을 실행할 수 있으므로 내용을 확인한 뒤 필요한 명령만 선택하세요.';

function projectError() {
  return Object.assign(new Error('명령 후보를 확인할 실제 프로젝트 폴더를 선택해 주세요.'), { statusCode: 400, code: 'INVALID_COMMAND_PROJECT_PATH' });
}

function contained(root, file) {
  const local = relative(root, file);
  return !isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep);
}

async function metadata(file) {
  try { return await lstat(file); }
  catch (error) { return error.code === 'ENOENT' ? null : { unavailable: true }; }
}

async function readPackage(root, warnings) {
  const file = join(root, 'package.json'), initial = await metadata(file);
  if (!initial) return null;
  if (initial.unavailable || initial.isSymbolicLink() || !initial.isFile()) {
    warnings.push('package.json이 일반 파일이 아니거나 안전하게 접근할 수 없어 npm 후보를 만들지 않았습니다.');
    return null;
  }
  if (initial.size > MAX_PACKAGE_BYTES) {
    warnings.push('package.json이 크기 제한을 초과해 npm 후보를 만들지 않았습니다.');
    return null;
  }
  let handle;
  try {
    const actual = await realpath(file);
    if (!contained(root, actual)) throw new Error();
    handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const current = await handle.stat();
    // A path swapped for a link between discovery and open must not disclose
    // another file. Read from the verified handle with a strict byte bound.
    if (!current.isFile() || current.dev !== initial.dev || current.ino !== initial.ino || current.size > MAX_PACKAGE_BYTES) throw new Error();
    const afterOpen = await lstat(file);
    if (afterOpen.isSymbolicLink() || afterOpen.dev !== current.dev || afterOpen.ino !== current.ino || !contained(root, await realpath(file))) throw new Error();
    const buffer = Buffer.alloc(MAX_PACKAGE_BYTES + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const result = await handle.read(buffer, bytes, buffer.length - bytes, bytes);
      if (!result.bytesRead) break;
      bytes += result.bytesRead;
    }
    if (bytes > MAX_PACKAGE_BYTES) throw new Error();
    const value = JSON.parse(buffer.toString('utf8', 0, bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    warnings.push('package.json을 안전하게 읽거나 해석하지 못해 npm 후보를 만들지 않았습니다.');
    return null;
  } finally { await handle?.close(); }
}

async function permitsNpm(root, manifest, warnings) {
  const lockInfo = await Promise.all([...npmLocks, ...otherLocks].map(async name => ({ name, info: await metadata(join(root, name)) })));
  const usable = lockInfo.filter(item => item.info && !item.info.unavailable && !item.info.isSymbolicLink() && item.info.isFile()).map(item => item.name);
  if (lockInfo.some(item => item.info && (item.info.unavailable || item.info.isSymbolicLink() || !item.info.isFile()))) {
    warnings.push('일부 잠금 파일의 상태가 모호해 패키지 관리자를 자동으로 확정하지 않습니다.');
    return false;
  }
  const declared = manifest.packageManager;
  if (declared !== undefined) {
    if (typeof declared !== 'string' || declared.length > 200 || !/^npm(?:@[A-Za-z0-9][A-Za-z0-9.+_-]{0,99})?$/.test(declared)) {
      warnings.push('packageManager가 npm으로 확인되지 않아 다른 패키지 관리자를 npm 명령으로 바꾸지 않았습니다.');
      return false;
    }
    if (usable.some(name => otherLocks.includes(name))) warnings.push('npm 지정과 다른 패키지 관리자의 잠금 파일이 함께 있습니다. 프로젝트의 실제 실행 방법을 먼저 확인하세요.');
    return true;
  }
  if (usable.some(name => otherLocks.includes(name))) {
    warnings.push('다른 패키지 관리자의 잠금 파일이 있어 npm 후보를 만들지 않았습니다. 프로젝트의 패키지 관리자를 확인하세요.');
    return false;
  }
  if (!usable.some(name => npmLocks.includes(name))) warnings.push('패키지 관리자가 지정되지 않았습니다. 아래 npm run 후보는 실제 스크립트 이름을 기준으로 하며 npm 설치나 실행 성공을 보장하지 않습니다.');
  return true;
}

function npmCandidates(manifest, warnings) {
  const scripts = manifest.scripts;
  if (scripts === undefined) return [];
  if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts) || Object.keys(scripts).length > MAX_SCRIPTS) {
    warnings.push('scripts 목록이 올바르지 않거나 개수 제한을 초과해 npm 후보를 만들지 않았습니다.');
    return [];
  }
  const candidates = [];
  let skipped = false;
  for (const [script, body] of Object.entries(scripts)) {
    if (!relevantScript.test(script)) continue;
    if (!scriptName.test(script) || typeof body !== 'string' || !body.trim() || Buffer.byteLength(body) > MAX_SCRIPT_BYTES) { skipped = true; continue; }
    const group = script.match(relevantScript)[1].toLowerCase();
    const purpose = group === 'test' ? '프로젝트 테스트 스크립트' : group === 'lint' ? '프로젝트 린트 검사' : group.startsWith('type') ? '프로젝트 타입 검사' : '프로젝트 종합 검사 스크립트';
    candidates.push({ id: `npm:${script}`, command: `npm run ${script}`, purpose, source: 'package.json', script,
      description: 'package.json에 실제 정의된 스크립트입니다. 본문과 pre/post 작업은 실행 전에 직접 확인하세요.' });
  }
  if (skipped) warnings.push('일부 검사 스크립트는 이름·본문 형식 또는 크기 제한 때문에 후보에서 제외했습니다.');
  if (candidates.length) warnings.push(npmWarning);
  return candidates.sort((a, b) => a.command.localeCompare(b.command, 'en'));
}

async function hasGitMetadata(root, warnings) {
  let directory = root;
  for (let depth = 0; depth < 64; depth++) {
    const info = await metadata(join(directory, '.git'));
    if (info) {
      if (!info.unavailable && !info.isSymbolicLink() && (info.isDirectory() || info.isFile())) return true;
      warnings.push('Git 메타데이터가 연결 경로이거나 접근할 수 없어 Git 후보를 만들지 않았습니다.');
      return false;
    }
    const parent = dirname(directory);
    if (parent === directory) return false;
    directory = parent;
  }
  warnings.push('상위 폴더 탐색 한도에 도달해 Git 후보를 만들지 않았습니다.');
  return false;
}

/** Discover command text only. Never invokes commands, installs packages, or grants permissions. */
export async function discoverProjectCommands(projectPath) {
  if (typeof projectPath !== 'string' || projectPath.length > 2000 || !isAbsolute(projectPath) || /[\u0000-\u001f\u007f]/.test(projectPath)) throw projectError();
  const selected = resolve(projectPath);
  let root;
  try {
    root = await realpath(selected);
    const info = await lstat(root);
    if (!info.isDirectory()) throw projectError();
  } catch { throw projectError(); }
  const warnings = [], candidates = [];
  const manifest = await readPackage(root, warnings);
  if (manifest && await permitsNpm(root, manifest, warnings)) candidates.push(...npmCandidates(manifest, warnings));
  if (await hasGitMetadata(root, warnings)) {
    candidates.push(
      { id: 'git:status-short', command: 'git status --short', purpose: '작업 트리 변경 목록 확인', source: '.git' },
      { id: 'git:diff-stat', command: 'git diff --stat', purpose: '변경 파일별 규모 확인', source: '.git' },
      { id: 'git:diff-check', command: 'git diff --check', purpose: '변경 내용의 공백 오류 확인', source: '.git' },
    );
  }
  return { projectPath: selected, candidates, warnings: [...new Set(warnings)], providerNotes: {
    claude: '후보 선택은 기존 명령 허용 목록에 텍스트를 추가할 뿐입니다. 자동 실행·설치·권한 승격은 하지 않으며, 원본 CLI의 승인·거부 규칙이 계속 적용됩니다.',
  } };
}
