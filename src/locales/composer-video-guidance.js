import { registerMessages } from '../../shared/i18n.js';

// Only the duration field's validity message remains; the length guidance panel was never shown.
export const composerVideoGuidanceMessages = {
  en: { 'status_outside-preset': 'Outside current input limits' },
  ko: { 'status_outside-preset': '현재 입력 범위 밖' },
};

registerMessages('composerVideoGuidance', composerVideoGuidanceMessages);
