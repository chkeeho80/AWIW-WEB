// Shared by browser authoring and server-side Director compilation. Recipe
// identity is exact: filenames and unknown similarly named profiles do not
// establish compatibility with a native model family.
const recipeFamilies = Object.freeze({
  'wan22-i2v': 'wan22',
  wan22: 'wan22', // Retained legacy family alias.
  ltx23: 'ltx23',
  'minimax-h3': 'h3',
  'minimax-h3-ref2va': 'h3',
  'fasth3-omni': 'h3',
});
const knownFamily = id => typeof id === 'string' && Object.hasOwn(recipeFamilies, id) ? recipeFamilies[id] : '';

export function videoRecipeFamily(value) {
  if (typeof value === 'string') return knownFamily(value);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  // A live catalog declaration takes precedence over an older ID fallback,
  // including when a future catalog explicitly declares another family.
  if (typeof value.family === 'string' && value.family) return value.family;
  return knownFamily(value.id) || knownFamily(value.recipeId);
}

export const isH3VideoRecipe = value => videoRecipeFamily(value) === 'h3';
