import { readdir, readFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { COMPOSER_WORK_LIMIT } from '../shared/composer-work-merge.js';

const list = value => Array.isArray(value) ? value : [];
const date = value => { const time = Date.parse(value); return Number.isFinite(time) ? new Date(time).toISOString() : undefined; };

// Create > Video makes one video per work. Until 2026-12-23 each work was a project file of its own that could also line up
// many clips; that is the Canvas's job now. A project with one scene and at most one clip becomes an ordinary saved work.
export function videoWorkFromProject(project) {
  const scene = project?.scenes?.[0], placed = list(project?.timeline);
  if (!scene?.settings || project.scenes.length !== 1 || placed.length > 1 || list(project.clips).length > 1 || project.deletedAt) return null;
  const owner = project.environmentId, takes = list(scene.candidates).filter(take => typeof take?.promptId === 'string');
  const jobIds = [...new Set(takes.map(take => take.promptId))], first = placed[0] || list(project.clips)[0], source = first?.source;
  const picked = source?.kind === 'job' && jobIds.includes(source.promptId) ? source.promptId : '';
  const names = list(project.clipNames).filter(row => row?.source?.kind === 'job' && jobIds.includes(row.source.promptId));
  const other = source && !picked ? { source, name: String(first.name || project.name || '').slice(0, 160) } : null;
  const title = String(project.name || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 160) || 'Untitled video';
  const updatedAt = date(project.updatedAt) || date(project.createdAt) || new Date().toISOString();
  return { id: project.id, title, updatedAt, saveKind: project.saveKind === 'manual' ? 'manual' : 'auto', ...(date(project.savedAt) ? { savedAt: date(project.savedAt) } : {}),
    snapshot: { environmentId: owner, sourceEnvironmentId: owner, draft: scene.settings, random: scene.random !== false, moves: scene.moves || null,
      jobIds, jobEnvironments: Object.fromEntries(takes.map(take => [take.promptId, take.environmentId || owner])),
      selectedJobId: picked || (other ? '' : jobIds.includes(scene.selectedCandidateId) ? scene.selectedCandidateId : ''),
      takeNames: Object.fromEntries(names.map(row => [row.source.promptId, String(row.name || '').slice(0, 160)])), hiddenJobIds: list(project.hiddenJobIds),
      clip: other,
      trim: placed[0] ? { start: placed[0].trimStart || 0, end: placed[0].trimEnd ?? null } : null, audioTrack: project.audioTrack || null } };
}

/** Reads the old project files. Nothing is written: the caller stores the works, reads them back and then sets the folder aside. */
export async function readVideoProjects(directory) {
  let names;
  try { names = await readdir(directory); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const items = [], left = [];
  for (const name of names.filter(name => name.endsWith('.json'))) {
    let project; try { project = JSON.parse(await readFile(path.join(directory, name), 'utf8')); } catch { left.push(name); continue; }
    const work = videoWorkFromProject(project);
    if (work) items.push(work); else left.push(project?.name || name);
  }
  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const work of items.splice(COMPOSER_WORK_LIMIT)) left.push(work.title);
  // Works are listed oldest first, like the other kinds; the screen shows the newest first by date.
  return { items: items.reverse(), left };
}
export const setVideoProjectsAside = directory => rename(directory, directory + '.moved-' + new Date().toISOString().replace(/[:.]/g, '-'));

// Reminique reads a saved video as a project: one scene, its takes and what was placed for finishing.
export function videoWorkProject(item, findJob) {
  if (!item) return null;
  const s = item.snapshot || {}, owner = s.sourceEnvironmentId || s.environmentId || '';
  const candidates = list(s.jobIds).flatMap(promptId => {
    const environmentId = s.jobEnvironments?.[promptId] || s.environmentId, job = findJob(environmentId, promptId);
    return job ? [{ promptId, environmentId, status: job.status, files: job.files || [], settings: job.settings }] : [];
  });
  const source = s.clip?.source && !s.selectedJobId ? s.clip.source
    : s.trim && s.selectedJobId ? { kind: 'job', promptId: s.selectedJobId, environmentId: s.jobEnvironments?.[s.selectedJobId] || s.environmentId, fileIndex: 0 } : null;
  return { id: item.id, name: item.title, updatedAt: item.updatedAt, deletedAt: item.deletedAt || null, environmentId: owner, clips: [],
    timeline: source ? [{ id: 'clip', source, trimStart: s.trim?.start || 0, trimEnd: s.trim?.end ?? null }] : [], audioTrack: s.audioTrack || null,
    scenes: [{ id: item.id, name: item.title, settings: s.draft || {}, random: s.random !== false, candidates }] };
}
