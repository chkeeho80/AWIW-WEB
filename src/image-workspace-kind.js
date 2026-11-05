// Existing Image works retain their IDs and collection. Older snapshots can
// contain both generation and edits; keep both parts reachable in that case.
export function imageWorkSupportsWorkspace(work, workspace = 'create') {
  const value = work?.snapshot || work || {};
  if (value.workspace === 'edit-image') return workspace === 'edit';
  if (value.workspace === 'create-image') return workspace !== 'edit';
  const editor = value.editor || {}, ai = editor.workspaceVersion ? editor.ai : editor;
  const hasEdit = Boolean(value.editorVisible || value.characterEdit || value.pendingImage
    || editor.basic?.source || ai?.source || ai?.candidate || ai?.accepted?.length);
  if (workspace === 'edit') return hasEdit;
  const draft = value.draft || {};
  return !hasEdit || Boolean(value.selectedId || value.jobIds?.length
    || draft.prompt?.trim() || draft.negativePrompt?.trim());
}
