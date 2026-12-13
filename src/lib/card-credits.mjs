import { coverCredit } from './card-covers.mjs';
import collections from '../../scripts/card-collections.json' with { type: 'json' };

// The collection builder assigns all remaining cards to Derivative.
const originals = new Set([
  ...collections.original.other,
  ...collections.original.collections.flatMap(group => group.cards),
]);

// These older entries combine titles, names and notes in a single string.
// Treat them separately so slashes inside names and credits stay intact.
const legacy = new Map([
  ['Source / 来源：Integrated from SillyTavern card files; original creator uncredited / 由 SillyTavern 角色卡整合，来源未标注原作者。', {
    en: 'Source: Compiled from SillyTavern card files that carried no author credit.', zh: '来源：根据未署名的 SillyTavern 角色卡整理。',
  }],
  ['Original card / 原卡：Jinshanghuan（锦上欢）, Maria 001 / 《玛丽亚001》。', {
    en: 'Card creator: Jinshanghuan (Maria 001)', zh: '角色卡作者：锦上欢（《玛丽亚001》）',
  }],
  ['Card credit as listed in source / 源卡署名：sszlzzz。', {
    en: 'Card creator: sszlzzz (as credited on the supplied card)', zh: '角色卡作者：sszlzzz（原卡署名）',
  }],
  ['Adapted from / 改编自：Stray Dog / 《丧家犬》 (BL original / BL 原卡); original creator uncredited / 来源未标注原作者。', {
    en: 'Adapted from: Stray Dog (BL). The original creator is uncredited.', zh: '改编自：《丧家犬》（BL 原卡），原作者未署名。',
  }],
  ['Based on / 原著: Margaret Atwood, The Handmaid’s Tale and The Testaments', {
    en: 'Based on: Margaret Atwood, The Handmaid’s Tale and The Testaments', zh: '原著：玛格丽特·阿特伍德《使女的故事》和《证言》',
  }],
  ['Setting / 世界观: Frank Herbert’s Dune', {
    en: 'Setting: Frank Herbert’s Dune', zh: '世界观：弗兰克·赫伯特《沙丘》',
  }],
]);

function localize(line, locale) {
  const translation = legacy.get(line);
  if (translation) return translation[locale];
  const creator = line.match(/^Creator \/ 创作者[：:]\s*(.+)$/i);
  if (creator) return locale === 'en' ? 'Card creator: ' + creator[1] : '角色卡作者：' + creator[1];
  const paired = line.match(/^(Card creator|Cover|Source) \/ (角色卡作者|封面|来源)[：:]\s*(.+) \/ (.+)$/i);
  if (paired) return locale === 'en' ? paired[1] + ': ' + paired[3] : paired[2] + '：' + paired[4];
  if (locale === 'zh') {
    if (/^(Card creator|Cover|Source|Creator|Setting|Based on):/i.test(line)) return '';
    return line.replace(/^封面：AI-generated/, '封面：AI 生成').replace(' (original card)', '（原卡）');
  }
  return /^(角色卡作者|封面|来源|创作者|世界观|原著)：/.test(line) ? '' : line;
}

export function cardCredits(slug, attribution, locale) {
  const original = originals.has(slug);
  const lines = attribution.map(line => line.trim())
    .filter(line => !/^(?:Archive curation\b|档案整理(?=[：:\s/])|Adapter:|改编者：)/i.test(line))
    .filter(line => !line.startsWith('Yuri adaptation / 百合改编：Adapter uncredited in the supplied card / '))
    .map(line => localize(line, locale)).filter(Boolean);
  const isCreator = line => /^(?:Card creator:|角色卡作者：|Creator:|创作者：)/i.test(line);
  const result = [];
  if (original) {
    result.push(locale === 'en' ? 'Card Creator: sszlzzz' : '角色卡作者：sszlzzz');
  } else {
    result.push(...lines.filter(isCreator));
    result.push(locale === 'en' ? 'Adapter: sszlzzz' : '改编者：sszlzzz');
  }
  const isCover = line => /^(?:Cover:|封面：)/i.test(line);
  for (const line of lines) {
    if (isCreator(line) || isCover(line)) continue;
    if (slug === 'next-week-if-it-rains' && /^(Source:|来源：)/.test(line)) continue;
    if (slug === 'stray-dog' && /^(Adapted from:|改编自：)/.test(line)) continue;
    result.push(line);
    if (slug === 'bene-gesserit-the-counterfoil' && /^(Setting:|世界观：)/.test(line)) {
      result.push(locale === 'en'
        ? { label: 'Sources: ', books: ['Chapterhouse: Dune', 'Heretics of Dune', 'Dune'] }
        : { label: '参考书目：', books: ['《圣殿沙丘》', '《沙丘异端》', '《沙丘》'] });
    }
  }
  const cover = coverCredit(slug, locale, lines.find(isCover));
  if (cover) result.push(cover);
  return result;
}
