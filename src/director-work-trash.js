const identifier = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;

// Both work views use the existing revision-checked Director owner. Moving a
// work to Trash never calls any asset or media-file deletion endpoint.
export async function mutateDirectorWorkTrash({ request, id, revision, deleted } = {}) {
  if (typeof request !== 'function' || !identifier.test(id || '') || !Number.isSafeInteger(revision) || revision < 0 || typeof deleted !== 'boolean')
    throw new TypeError('Choose a saved work and its current revision.');
  const result = await request(`/api/director/projects/${encodeURIComponent(id)}/${deleted ? 'delete' : 'restore'}`, { revision });
  const project = result?.project || result;
  if (project?.id !== id || !Number.isSafeInteger(project.revision) || project.revision < revision
    || (deleted ? typeof project.deletedAt !== 'string' || !Number.isFinite(Date.parse(project.deletedAt)) : project.deletedAt !== null)) {
    const error = new Error('The work change was not confirmed. Refresh its saved state before trying again.');
    error.code = 'director_work_trash_unconfirmed';
    throw error;
  }
  return project;
}
