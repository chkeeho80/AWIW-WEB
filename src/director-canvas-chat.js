import { t } from './i18n.js';
import './locales/director-canvas-chat.js';
import { createDirectorFilmChat } from './director-film-chat.js';

// The conversation of one Director canvas. It is the same chat as Film's and
// the AI Influencer's, bound to a canvas: what the AI does appears as cards.
export function createDirectorCanvasChat(options = {}) {
  return createDirectorFilmChat({ ...options, apiBase: '/api/canvas/boards',
    translate(key, values) {
      const name = 'directorCanvasChat.' + key, value = t(name, values);
      return value === name ? t('directorFilmChat.' + key, values) : value;
    },
  });
}
