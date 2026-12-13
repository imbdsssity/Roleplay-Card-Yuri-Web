import config from '../../scripts/card-collections.json' with { type: 'json' };

// Only named collections supply tags. The Other folders are fallback lists.
const groups = [...config.original.collections, ...config.derivative.collections];

export function cardTagsFor(slug, locale, tags) {
  const labels = new Set(tags);
  for (const group of groups) {
    if (group.slug !== 'other' && group.cards.includes(slug)) labels.add(group.title[locale]);
  }
  return [...labels];
}
