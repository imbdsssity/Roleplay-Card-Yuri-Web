import assert from 'node:assert/strict';
import test from 'node:test';
import { getGroups } from '../scripts/build-card-collections.mjs';

test('keeps a card in multiple named collections and its explicit Other collection', () => {
  const tiles = new Map(['shared', 'unassigned'].map(slug => [slug, slug]));
  const config = {
    original: {
      other: ['shared'],
      collections: [
        { slug: 'first', cards: ['shared'] },
        { slug: 'second', cards: ['shared'] },
      ],
    },
    derivative: { collections: [] },
  };
  const groups = getGroups(config, tiles);
  assert.deepEqual(groups.original.map(({ slug, tiles }) => [slug, tiles]), [
    ['first', ['shared']],
    ['second', ['shared']],
    ['other', ['shared']],
  ]);
  assert.deepEqual(groups.derivative, [{ slug: 'other', tiles: ['unassigned'] }]);
});

test('rejects repeating a card inside a collection', () => {
  const config = {
    original: { other: [], collections: [{ slug: 'first', cards: ['shared', 'shared'] }] },
    derivative: { collections: [] },
  };
  assert.throws(() => getGroups(config, new Map([['shared', 'shared']])), /Duplicate card in one collection/);
});

import { cardTagsFor } from '../src/lib/card-collection-tags.mjs';
import config from '../scripts/card-collections.json' with { type: 'json' };
import tags from '../src/content/card-tags.json' with { type: 'json' };

test('all named memberships supply one localized tag, excluding Other', () => {
  for (const category of Object.values(config)) {
    for (const group of category.collections) {
      for (const slug of group.cards) {
        for (const lang of ['en', 'zh']) {
          const result = cardTagsFor(slug, lang, tags[slug][lang]);
          assert.equal(result.filter(label => label === group.title[lang]).length, 1);
          assert.ok(!result.includes(lang === 'en' ? 'Other' : '其他'));
        }
      }
    }
  }
  for (const slug of config.original.other) assert.deepEqual(cardTagsFor(slug, 'en', []), []);
  assert.ok(!config.original.other.includes('dragons-and-the-preacher'));
  assert.deepEqual(cardTagsFor('dragons-and-the-preacher', 'en', ['Sisterhood']), ['Sisterhood']);
});

test('all published derivative cards have a named collection and no empty Other folder', () => {
  const tiles = new Map(Object.keys(tags).filter(slug => slug !== 'hong-kong-circle-chronicles').map(slug => [slug, slug]));
  const groups = getGroups(config, tiles);
  assert.ok(groups.derivative.every(group => group.slug !== 'other' && group.tiles.length >= 2 && group.tiles.length <= 10));
  assert.deepEqual(new Set([...groups.original, ...groups.derivative].flatMap(group => group.tiles)), new Set(tiles.keys()));
});
