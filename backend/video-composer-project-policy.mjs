// Public Video Composer authoring is single-video only. The project owner stays
// multi-scene for Music Video, Director and delivery of existing saved works.
const fail = message => Object.assign(new Error(message), { statusCode: 409, code: 'video_arrange_retired' });
const malformed = message => Object.assign(new Error(message), { statusCode: 400 });
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const readOnlyMessage = 'Arrange Clips editing has been retired. This existing work remains available for viewing, playback and export without converting or removing its clips.';

export function videoComposerLegacyReadOnly(project) {
  return Boolean(project && (project.workspace === 'music-video' || project.musicVideo || project.directorVerification
    || project.scenes?.length > 1 || project.timeline?.length > 1 || project.clips?.length > 1
    || project.scenes?.some(scene => scene?.continuation || scene?.renderer)));
}

function assertSingleFields(body, { creating = false } = {}) {
  if (!plain(body)) throw malformed('Provide a video project object.');
  if (body.scenes !== undefined && (!Array.isArray(body.scenes) || body.scenes.some(scene => !plain(scene)))) throw malformed('Provide a single video scene object.');
  if (body.timeline !== undefined && (!Array.isArray(body.timeline) || body.timeline.some(clip => !plain(clip)))) throw malformed('Provide recorded video source objects.');
  if (body.clips !== undefined && (!Array.isArray(body.clips) || body.clips.some(clip => !plain(clip)))) throw malformed('Provide recorded video source objects.');
  if (body.scenes && (!Array.isArray(body.scenes) || body.scenes.length !== 1
    || body.scenes.some(scene => scene?.continuation || scene?.renderer))) throw fail('Video Composer creates one independent video. Multiple scenes and continuation editing are no longer available.');
  if (body.timeline && (!Array.isArray(body.timeline) || body.timeline.length > 1)) throw fail('Video Composer supports one video and its trim/audio settings, not an arranged sequence.');
  if (creating && body.clips && (!Array.isArray(body.clips) || body.clips.length)) throw fail('Create one video directly; an Arrange Clips media bin cannot be created.');
}

export function assertVideoComposerCreate(body = {}) {
  assertSingleFields(body, { creating: true });
}

const clipIdentity = clip => ({ id: clip.id, name: clip.name, source: clip.source, revision: clip.sourceInfo?.revision || '', refreshSource: Boolean(clip.refreshSource) });
const canonical = value => JSON.stringify(value, (key, row) => row && typeof row === 'object' && !Array.isArray(row)
  ? Object.fromEntries(Object.keys(row).sort().map(name => [name, row[name]])) : row);

export function assertVideoComposerAuthoring(project, body = {}, action = 'save') {
  if (!plain(body)) throw malformed('Provide a video project object.');
  if (videoComposerLegacyReadOnly(project)) throw fail(readOnlyMessage);
  if (action === 'save') {
    assertSingleFields(body);
    if (body.clips !== undefined && (!Array.isArray(body.clips)
      || canonical(body.clips.map(clipIdentity)) !== canonical((project.clips || []).map(clipIdentity)))) {
      throw fail('Arrange Clips media-bin editing has been retired. Existing recorded video sources are preserved.');
    }
    if (body.scenes?.length && body.scenes[0].id !== project.scenes?.[0]?.id) throw fail('Keep the existing single-video scene identity when saving its settings.');
  }
  if (action === 'generate' && (body.sceneIds?.length !== 1 || body.sceneIds[0] !== project.scenes?.[0]?.id)) throw fail('Generate only the existing single video scene.');
}

// This bridge is used only by public HTTP. Trusted internal owner methods and
// the owner handle contract remain unchanged for held experimental features.
export async function handleVideoComposerProjects(projects, request) {
  const { method, path, body = {} } = request;
  if (method === 'POST') {
    const match = /^\/api\/comfy\/environments\/([^/]+)\/video\/projects(?:\/([^/]+)(?:\/(save|duplicate|generate|takes\/remove))?)?$/.exec(path);
    if (match && !match[2]) assertVideoComposerCreate(body);
    else if (match?.[3]) {
      const project = await projects.get(match[1], match[2]);
      assertVideoComposerAuthoring(project, body, match[3]);
    }
  }
  return projects.handle(request);
}
