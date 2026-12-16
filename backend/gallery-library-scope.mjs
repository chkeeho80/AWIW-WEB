// The one rule for which pictures stand in a listing (2026-12-16): the general library leaves out what a feature made
// while working (sections, a canvas's results, the Canvas output folder) and what characters use. Every listing that
// shows the general library — the Images table, the lists, a model's related pictures — asks here, so none can let
// a canvas or test picture back in. (A section of its own — a canvas's, the Set studio's — is listed whole; asked for
// everything, working results included, the sections are not taken out either.)
import { galleryProductionScope } from './gallery-production-links.mjs';
import { galleryOriginScope } from './gallery-origins.mjs';
import { galleryCharacterScope } from './gallery-character-links.mjs';

export function galleryLibraryScope(query = {}, prefix = 'i.') {
  const everything = query.productionScope === 'all' || query.productionScope === 'production';
  const origin = everything && !query.origin ? { sql: '', args: [], own: false } : galleryOriginScope(query, prefix);
  const production = galleryProductionScope(origin.own ? 'all' : query.productionScope, prefix), character = galleryCharacterScope(query.characterScope, prefix);
  return { sql: [production.sql, origin.sql, character.sql].filter(Boolean).join(' AND '), args: [...production.args, ...origin.args, ...character.args] };
}
