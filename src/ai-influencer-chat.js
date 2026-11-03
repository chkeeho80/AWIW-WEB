import { t } from './i18n.js';
import './locales/ai-influencer-chat.js';
import { createDirectorFilmChat } from './director-film-chat.js';

export function createAiInfluencerChat(options = {}) {
  return createDirectorFilmChat({ ...options, apiBase: '/api/ai-influencer/works',
    translate(key, values) {
      const name = 'aiInfluencerChat.' + key, value = t(name, values);
      return value === name ? t('directorFilmChat.' + key, values) : value;
    },
  });
}
