// What the person chose for the app, kept here so every browser shows the same (shared/app-choices.js names them).
import { readFileSync } from 'node:fs';
import { APP_CHOICES } from '../shared/app-choices.js';
import { fail } from './app-error.mjs';
import { createAtomicStateStore } from './atomic-state-store.mjs';

const LONGEST = 4000;
const fits = ([key, value]) => APP_CHOICES.includes(key) && typeof value === 'string' && value.length <= LONGEST;

export function createAppChoices({ file }) {
  let choices = {};
  try { choices = Object.fromEntries(Object.entries(JSON.parse(readFileSync(file, 'utf8'))).filter(fits)); } catch { /* nothing chosen yet */ }
  const store = createAtomicStateStore({ path: file, initialState: choices });
  return {
    read: () => ({ choices }),
    async save({ choices: changed }) {
      if (!changed || typeof changed !== 'object' || Array.isArray(changed) || !Object.entries(changed).every(fits)) throw fail(400, 'Use plain settings values.');
      choices = { ...choices, ...changed };
      await store.save(choices);
      return { choices };
    },
  };
}
