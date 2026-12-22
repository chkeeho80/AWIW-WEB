import { createReviewedWorkDeletionDialog } from './director-work-delete-dialog.js';
import { characterDeletion, characterKeepReasons } from '../shared/character-deletion.js';
import '../shared/locales/character-delete.js';


/** The same reviewed-deletion UI as Director; Character owns the exact scope. */
export function createCharacterDeletionDialog({ getRoot, fetcher = (...args) => fetch(...args), isCurrent, escapeHtml } = {}) {
  return createReviewedWorkDeletionDialog({ getRoot, isCurrent, escapeHtml, namespace:'characterDelete',
    className:'character-delete-dialog', deletedField:'characterDeleted', leftNote:'keptLeft',
    extraReasons: characterKeepReasons,
    ...characterDeletion(fetcher),
  });
}
