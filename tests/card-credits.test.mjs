import test from 'node:test';
import assert from 'node:assert/strict';
import { cardCredits } from '../src/lib/card-credits.mjs';

test('Original cards receive one consistent creator even with no prior credits or multiple collections', () => {
  for (const slug of ['dragons-and-the-preacher', 'interactive-gilead', 'next-week-if-it-rains', 'she-prays-on-the-mountain']) {
    assert.deepEqual(cardCredits(slug, [], 'en'), ['Card Creator: sszlzzz']);
    assert.deepEqual(cardCredits(slug, ['Creator / 创作者: sszlzzz', '角色卡作者：Yuri Card Workbench'], 'zh'), ['角色卡作者：sszlzzz']);
  }
});

test('Derivative credits preserve the creator, select the page language and insert one adapter before cover', () => {
  const input = ['Archive curation: archive', 'Card creator: DSH / A', '角色卡作者：甲', 'Cover: AI-generated', '封面：AI-generated'];
  for (const slug of ['yi-yiyi', 'unassigned']) {
    const en = cardCredits(slug, input, 'en');
    assert.deepEqual(en, ['Card creator: DSH / A', 'Adapter: sszlzzz', 'Cover: AI-generated']);
    assert.deepEqual(cardCredits(slug, en, 'en'), en);
    assert.deepEqual(cardCredits(slug, input, 'zh'), ['角色卡作者：甲', '改编者：sszlzzz', '封面：AI 生成']);
  }
});

test('Bilingual fallback text and cover provenance stay in their respective languages', () => {
  const input = [
    'Card creator / 角色卡作者：Uncredited in the supplied card / 所提供的角色卡未标注作者。',
    'Cover / 封面：Image supplied by the archive owner; the source bears a Grok watermark / 档案维护者提供的图片，原图带有 Grok 水印。',
  ];
  assert.deepEqual(cardCredits('xiaoxiao-and-little-leaf', input, 'en'), [
    'Card Creator: sszlzzz', 'Cover: Image supplied by the archive owner; the source bears a Grok watermark',
  ]);
  assert.deepEqual(cardCredits('xiaoxiao-and-little-leaf', input, 'zh'), [
    '角色卡作者：sszlzzz', '封面：档案维护者提供的图片，原图带有 Grok 水印。',
  ]);
  assert.deepEqual(cardCredits('christina', input, 'zh').slice(0, 2), ['角色卡作者：所提供的角色卡未标注作者。', '改编者：sszlzzz']);
});

test('Original source notes survive, and a superseded uncredited adapter note is removed', () => {
  const basedOn = 'Based on / 原著: Margaret Atwood, The Handmaid’s Tale and The Testaments';
  assert.deepEqual(cardCredits('interactive-gilead', [basedOn], 'zh'), [
    '角色卡作者：sszlzzz', '原著：玛格丽特·阿特伍德《使女的故事》和《证言》',
  ]);
  const maria = ['Original card / 原卡：Jinshanghuan（锦上欢）, Maria 001 / 《玛丽亚001》。', 'Cover: PNG',
    'Yuri adaptation / 百合改编：Adapter uncredited in the supplied card / 所提供的角色卡未标注改编者。'];
  assert.deepEqual(cardCredits('maria-001', maria, 'en'), ['Card creator: Jinshanghuan (Maria 001)', 'Adapter: sszlzzz', 'Cover: PNG']);
});
