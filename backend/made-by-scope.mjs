// Which feature asked for the generation running now (madeBy, 2026-12-02). Kept apart from comfy.mjs so the services it
// starts (video, music, edits) can ask too without importing the whole ComfyUI module.
import { AsyncLocalStorage } from 'node:async_hooks';
export const madeByScope = new AsyncLocalStorage();
