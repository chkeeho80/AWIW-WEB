import { randomUUID } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import { environmentIdentifier, environmentDigest, environmentRequestId, environmentName, environmentPort,
  environmentInput, localInstallationPath, environmentEndpoint, installationSummary, installationReviewDigest,
  systemSummary } from './comfy-environment-mcp-projections.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const REVIEW_TTL_MS = 10 * 60 * 1000, MAX_REVIEWS = 24;
async function inspectionIdentity(value) {
  try {
    const root = localInstallationPath(await realpath(localInstallationPath(value.root)));
    const rootInfo = await stat(root, { bigint: true });
    if (!rootInfo.isDirectory()) throw fail(409, 'The inspected installation folder changed. Inspect it again.');
    const identity = info => ({ dev: String(info.dev), ino: String(info.ino), mode: String(info.mode), birthtime: String(info.birthtimeNs) });
    let python = null;
    if (value.python?.exists === true) {
      const path = localInstallationPath(await realpath(localInstallationPath(value.python.path)));
      const info = await stat(path, { bigint: true });
      if (!info.isFile()) throw fail(409, 'The inspected Python executable changed. Inspect it again.');
      python = { path, ...identity(info), size: String(info.size), mtime: String(info.mtimeNs), ctime: String(info.ctimeNs) };
    }
    return { root: { path: root, ...identity(rootInfo) }, python };
  } catch (error) {
    if ([400, 409].includes(error.statusCode)) throw error;
    // A file may disappear after inspection; filesystem diagnostics contain
    // private paths and must not become a bounded API error response.
    throw fail(409, 'The inspected installation became unavailable. Inspect it again.');
  }
}

// These bounded adapters reuse the catalog's reservations and atomic commit.
// Reviews are volatile, limited and consumed only by a successful registration.
export function createComfyEnvironmentMcpActions({ ready, rows, find, identityOf, revision, detail,
  admittedRead, admittedMutation, currentTarget, mutationGuard, saveCandidate, commit, disconnect,
  checkEnvironment, setupInstallationInspector, setupSystemInspector, now = Date.now }) {
  const reviews = new Map();
  const prune = () => { for (const [id, review] of reviews) if (review.expires <= now()) reviews.delete(id); };
  const currentRevision = id => detail(find(id)).revision;
  function selected(body, fields) {
    ready();
    const input = environmentInput(body, fields);
    if (!environmentIdentifier(input.environmentId)) throw fail(400, 'Choose a valid ComfyUI environment.');
    if (fields.includes('expectedRevision') && !environmentDigest(input.expectedRevision))
      throw fail(400, 'Use the current ComfyUI environment revision.');
    const item = find(input.environmentId);
    if (fields.includes('expectedRevision') && currentRevision(item.id) !== input.expectedRevision)
      throw fail(409, 'The ComfyUI environment changed. Read it again before editing.');
    return { input, item, identity: identityOf(item) };
  }
  function expected(id, digest) {
    if (currentRevision(id) !== digest) throw fail(409, 'The ComfyUI environment changed. Read it again before editing.');
  }
  async function getSummary(body) {
    const { item } = selected(body, ['environmentId']);
    return detail(item);
  }
  async function checkSummary(body) {
    const { input, item, identity } = selected(body, ['environmentId', 'expectedRevision']);
    return admittedRead(async () => {
      expected(item.id, input.expectedRevision); currentTarget(item.id, identity);
      await checkEnvironment(structuredClone(item));
      expected(item.id, input.expectedRevision); currentTarget(item.id, identity);
      return detail(find(item.id));
    });
  }
  async function updateSummary(body) {
    const { input, item, identity } = selected(body, ['environmentId', 'expectedRevision', 'settings']);
    const settings = environmentInput(input.settings, ['name', 'port']);
    if (!Object.keys(settings).length) throw fail(400, 'Choose a name or local port to change.');
    if (Object.hasOwn(settings, 'name')) settings.name = environmentName(settings.name);
    if (Object.hasOwn(settings, 'port')) settings.port = environmentPort(settings.port);
    return admittedMutation(item.id, async () => {
      expected(item.id, input.expectedRevision); currentTarget(item.id, identity);
      const patch = Object.hasOwn(settings, 'name') ? { name: settings.name } : {};
      if (Object.hasOwn(settings, 'port')) {
        const endpoint = environmentEndpoint(item.url);
        if (!endpoint.local) throw fail(400, 'Only an exact local ComfyUI endpoint can change its port.');
        endpoint.url.port = String(settings.port); patch.url = endpoint.url.href;
      }
      await saveCandidate(patch, item.id, identity);
      return detail(find(item.id));
    });
  }
  async function removeSummary(body) {
    const { input, item, identity } = selected(body, ['environmentId', 'expectedRevision']);
    return admittedMutation(item.id, async () => {
      expected(item.id, input.expectedRevision); currentTarget(item.id, identity);
      const guard = mutationGuard(item.id, identity, revision());
      await commit(rows().filter(row => row.id !== item.id), guard); disconnect(item.id);
      return { environmentId: item.id, removed: true, catalogRevision: revision() };
    });
  }
  async function inspectSummary(body) {
    ready();
    const input = environmentInput(body, ['path', 'python']);
    input.path = localInstallationPath(input.path);
    if (Object.hasOwn(input, 'python')) input.python = localInstallationPath(input.python);
    return admittedRead(async () => {
      const inspected = await setupInstallationInspector({ ...input, localOnly: true }), installation = installationSummary(inspected);
      const identity = await inspectionIdentity(inspected);
      const reviewDigest = installationReviewDigest(installation, identity);
      prune();
      if (reviews.size >= MAX_REVIEWS) throw fail(429, 'Too many installation reviews are pending. Finish one or wait for a review to expire.');
      const reviewId = randomUUID(), expires = now() + REVIEW_TTL_MS, catalogRevision = revision();
      reviews.set(reviewId, { input, identity, installation, reviewDigest, expires, catalogRevision });
      return { reviewId, reviewDigest, expiresAt: new Date(expires).toISOString(), catalogRevision, installation };
    });
  }
  async function registerSummary(body) {
    ready();
    const mode = Object.getOwnPropertyDescriptor(body ?? {}, 'mode')?.value;
    const input = environmentInput(body, mode === 'create'
      ? ['mode', 'reviewId', 'reviewDigest', 'expectedCatalogRevision', 'requestId', 'name', 'port']
      : ['mode', 'reviewId', 'reviewDigest', 'expectedCatalogRevision', 'environmentId', 'expectedRevision', 'name', 'port']);
    if (!['create', 'update'].includes(mode) || !environmentRequestId(input.reviewId)
      || !environmentDigest(input.reviewDigest) || !environmentDigest(input.expectedCatalogRevision))
      throw fail(400, 'Use an exact current ComfyUI installation review.');
    input.name = environmentName(input.name); input.port = environmentPort(input.port);
    if (mode === 'create' ? !environmentRequestId(input.requestId)
      : !environmentIdentifier(input.environmentId) || !environmentDigest(input.expectedRevision))
      throw fail(400, 'Use a stable registration request ID or the current environment revision.');
    const id = mode === 'create' ? input.requestId : input.environmentId;
    if (mode === 'create' && rows().some(row => row.id === id))
      throw fail(409, 'This registration request ID is already saved. Read that environment before repeating.');
    const identity = mode === 'update' ? identityOf(find(id)) : null;
    if (mode === 'update') expected(id, input.expectedRevision);
    return admittedMutation(id, async () => {
      currentTarget(id, identity); prune();
      const review = reviews.get(input.reviewId);
      if (!review || review.reviewDigest !== input.reviewDigest)
        throw fail(409, 'The installation review is unavailable or expired. Inspect the installation again.');
      if (revision() !== input.expectedCatalogRevision || review.catalogRevision !== input.expectedCatalogRevision)
        throw fail(409, 'The environment catalog changed. Inspect the installation again.');
      if (mode === 'update') expected(id, input.expectedRevision);
      const guard = mutationGuard(id, identity, revision());
      const inspected = await setupInstallationInspector({ ...review.input, localOnly: true }), installation = installationSummary(inspected);
      const checkedIdentity = await inspectionIdentity(inspected);
      if (installationReviewDigest(installation, checkedIdentity) !== review.reviewDigest)
        throw fail(409, 'The inspected installation changed. Inspect it again before registering.');
      if (!installation.hasPython || !checkedIdentity.python)
        throw fail(400, 'Choose the Python executable used by the ComfyUI installation and inspect it again.');
      for (const other of rows()) {
        if (other.id === id || !other.root) continue;
        const root = await realpath(other.root).catch(() => other.root);
        const key = value => process.platform === 'win32' ? value.toLowerCase() : value;
        if (key(root) === key(checkedIdentity.root.path))
          throw fail(409, 'This ComfyUI folder is already registered. Select its environment to edit it.');
      }
      const reviewGuard = () => {
        if (review.expires <= now() || reviews.get(input.reviewId) !== review)
          throw fail(409, 'The installation review expired. Inspect the installation again.');
      };
      reviewGuard();
      guard();
      await saveCandidate({ name: input.name, root: checkedIdentity.root.path, python: checkedIdentity.python.path,
        url: `http://127.0.0.1:${input.port}/` }, id, identity, { additionalGuard: reviewGuard });
      reviews.delete(input.reviewId);
      return detail(find(id));
    });
  }
  async function readSystemSummary(body) {
    ready(); environmentInput(body, []);
    return admittedRead(async () => systemSummary(await setupSystemInspector({})));
  }
  return { getSummary, checkSummary, updateSummary, removeSummary, inspectSummary, registerSummary,
    systemSummary: readSystemSummary };
}
