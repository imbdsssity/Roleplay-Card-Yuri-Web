import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeHTML } from 'entities';
import { parse } from 'ultrahtml';
import { querySelector, querySelectorAll } from 'ultrahtml/selector';

const copy = {
  en: { original: 'Original', derivative: 'Derivative', other: 'Other', cards: 'Character Cards', empty: 'No cards in this category yet.', n: n => n + (n === 1 ? ' card' : ' cards') },
  zh: { original: '原创', derivative: '衍生', other: '其他', cards: '角色卡', empty: '此分类暂无角色卡。', n: n => n + ' 张角色卡' },
};
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const start = node => node.loc[0].start;
const end = node => node.loc[1].end;
const change = (node, markup) => [start(node), end(node), markup];
const categoryPath = (locale, category) => '/' + locale + '/collections/' + category + '/';

function edit(html, changes) {
  let boundary = html.length;
  for (const [a,b,value] of changes.sort((x,y) => y[0]-x[0])) {
    if (a > b || b > boundary || a < 0) throw new Error('Overlapping collection edits');
    html = html.slice(0,a) + value + html.slice(b);
    boundary = a;
  }
  return html;
}

function readTiles(source, doc, locale) {
  const tiles = new Map();
  for (const node of querySelectorAll(doc, '#cards a.tile')) {
    const href = node.attributes.href;
    const match = href?.match(new RegExp('^/' + locale + '/cards/([a-z0-9-]+)/$'));
    const image = querySelector(node, 'img');
    if (!match || !image?.attributes.src || tiles.has(match[1])) throw new Error('Invalid collection tile: ' + href);
    tiles.set(match[1], { html:source.slice(start(node),end(node)), thumb:decodeHTML(image.attributes.src) });
  }
  return tiles;
}

export function getGroups(config, tiles) {
  const assigned = new Set();
  const claim = slugs => {
    const members = new Set();
    return slugs.flatMap(slug => {
      if (members.has(slug)) throw new Error('Duplicate card in one collection: ' + slug);
      members.add(slug);
      assigned.add(slug);
      return tiles.has(slug) ? [tiles.get(slug)] : [];
    });
  };
  const named = category => config[category].collections.map(group => ({ ...group, tiles:claim(group.cards) })).filter(x=>x.tiles.length);
  const original = named('original');
  const originalOther = claim(config.original.other);
  const derivative = named('derivative');
  const derivativeOther = [...tiles].filter(([slug])=>!assigned.has(slug)).map(([,tile])=>tile);
  if (originalOther.length) original.push({slug:'other',tiles:originalOther});
  if (derivativeOther.length) derivative.push({slug:'other',tiles:derivativeOther});
  return { original, derivative };
}

function folder(group, href, label, count) {
  const images = group.tiles.slice(0,4).map(tile => `<img src="${escape(tile.thumb)}" alt="" loading="lazy" decoding="async" width="600" height="750">`).join('');
  return `<a class="collection-folder" href="${href}"><article>
    <div class="collection-folder-preview" aria-hidden="true">${images}</div>
    <h2 class="collection-folder-title">${escape(label)}</h2>
    <p class="collection-folder-count">${count}</p>
  </article></a>`;
}

function pageTemplate(source, doc, locale, path, title, back, backLabel, content, css) {
  const counterpart = path.replace(/^\/(en|zh)\//, locale==='en'?'/zh/':'/en/');
  const canonical = querySelector(doc, 'link[rel="canonical"]');
  const site = new URL(decodeHTML(canonical.attributes.href)).origin;
  const existingTitle = source.slice(start(querySelector(doc,'title')), end(querySelector(doc,'title'))).replace(/^<title>|<\/title>$/g,'');
  const changes = [
    change(querySelector(doc,'title'),`<title>${escape(title)} · ${existingTitle}</title>`),
    change(querySelector(doc,'#main'),`<main id="main"><div class="page-shell detail-page">
      <a class="back" href="${back}">${escape(backLabel)}</a>
      <h1>${escape(title)}</h1>${content}
    </div></main>`),
    change(canonical,`<link rel="canonical" href="${site+path}">`),
  ];
  const head = querySelector(doc,'head');
  changes.push([head.loc[1].start,head.loc[1].start,`<link rel="stylesheet" href="${css}">`]);
  for (const node of querySelectorAll(doc,'link[rel="alternate"]')) {
    const lang = node.attributes.hreflang;
    const dest = lang===(locale==='en'?'en':'zh-Hans') ? path : counterpart;
    changes.push(change(node,`<link rel="alternate" hreflang="${escape(lang)}" href="${site+dest}">`));
  }
  const lang = querySelector(doc,'.locale-link');
  if (lang) {
    const offset=lang.loc[0];
    const opening=source.slice(offset.start,offset.end).replace(/\bhref="[^"]*"/g,`href="${counterpart}"`);
    changes.push([offset.start,offset.end,opening]);
  }
  return edit(source,changes);
}

async function writePage(dist, path, markup) {
  const directory = join(dist,path.slice(1));
  await mkdir(directory,{recursive:true});
  await writeFile(join(directory,'index.html'),markup);
}

export async function buildCardCollections(dist) {
  const config=JSON.parse(await readFile(new URL('./card-collections.json',import.meta.url),'utf8'));
  const css=await readFile(new URL('./card-collections.css',import.meta.url));
  const hash=createHash('sha256').update(css).digest('hex').slice(0,12);
  const cssPath='/_astro/card-collections.'+hash+'.css';
  await mkdir(join(dist,'_astro'),{recursive:true});
  await writeFile(join(dist,cssPath.slice(1)),css);
  const added=[];
  for (const locale of ['en','zh']) {
    const file=join(dist,locale,'index.html');
    const source=await readFile(file,'utf8');
    const doc=parse(source);
    const section=querySelector(doc,'#cards');
    const heading=querySelector(section,'.section-heading');
    const popular=querySelector(section,'.archive-popular-tags');
    const tiles=readTiles(source,doc,locale);
    const groups=getGroups(config,tiles);
    const t=copy[locale];
    const buttons=['original','derivative'].map(category => `<a class="card-category-link" href="${categoryPath(locale,category)}">${t[category]}</a>`).join('');
    const head=querySelector(doc,'head');
    const editHome=[
      [end(popular ?? heading), section.loc[1].start, `<div class="card-categories">${buttons}</div>`],
      [head.loc[1].start,head.loc[1].start,`<link rel="stylesheet" href="${cssPath}">`],
    ];
    await writeFile(file,edit(source,editHome));
    for (const [category, collections] of Object.entries(groups)) {
      const path=categoryPath(locale,category);
      const folders=collections.map(group=>folder(group,path+group.slug+'/',group.title?.[locale] ?? t.other,t.n(group.tiles.length))).join('');
      await writePage(dist,path,pageTemplate(source,doc,locale,path,t[category],'/'+locale+'/#cards',t.cards,folders?`<div class="collection-folders">${folders}</div>`:`<p>${t.empty}</p>`,cssPath));
      added.push(path);
      for (const group of collections) {
        const child=path+group.slug+'/';
        const title=group.title?.[locale] ?? t.other;
        await writePage(dist,child,pageTemplate(source,doc,locale,child,title,path,t[category],`<div class="gallery collection-card-grid">${group.tiles.map(tile=>tile.html).join('')}</div>`,cssPath));
        added.push(child);
      }
    }
    console.log(locale+': '+tiles.size+' cards in '+(groups.original.length+groups.derivative.length)+' collections');
  }
  return added;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const dist=resolve(process.argv[2] ?? 'dist');
  const paths=await buildCardCollections(dist);
  const sitemap=join(dist,'sitemap.xml');
  const raw=await readFile(sitemap,'utf8');
  const first=raw.match(/<loc>(https?:\/\/[^/<]+)\//)?.[1];
  if (!first || !raw.includes('</urlset>')) throw new Error('Archive sitemap could not be updated');
  await writeFile(sitemap,raw.replace('</urlset>',paths.map(p=>'<url><loc>'+first+p+'</loc></url>').join('')+'</urlset>'));
}
