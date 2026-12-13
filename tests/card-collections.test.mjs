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
