import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeHTML } from 'entities';
import { parse, TEXT_NODE } from 'ultrahtml';
import { querySelector, querySelectorAll } from 'ultrahtml/selector';
import { copyFor, searchKey } from './archive-search.mjs';

const locales = ['en', 'zh'];
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const space = value => value.replace(/\s+/g, ' ').trim();
const hash = value => createHash('sha256').update(value).digest('hex').slice(0, 12);
const truncate = (value, limit) => value.length > limit ? value.slice(0, limit - 1).trimEnd() + '…' : value;
const compact = values => space(values.filter(Boolean).join(' '));

function textOf(node) {
  if (!node) return '';
  if (node.type === TEXT_NODE) return decodeHTML(node.value);
  if (['script', 'style', 'noscript'].includes(node.name)) return '';
  return compact((node.children ?? []).map(textOf));
}

function pickText(doc, selector) {
  return space(textOf(querySelector(doc, selector)));
}

function editHtml(source, changes) {
  let limit = source.length;
  for (const [start, end, replacement] of changes.sort((a, b) => b[0] - a[0])) {
    if (end > limit || start > end || start < 0) throw new Error('Overlapping search markup changes');
    source = source.slice(0, start) + replacement + source.slice(end);
    limit = start;
  }
  return source;
}

const replace = (node, markup) => [node.loc[0].start, node.loc[1].end, markup];
const before = (node, markup) => [node.loc[0].start, node.loc[0].start, markup];
const insideEnd = (node, markup) => [node.loc[1].start, node.loc[1].start, markup];

function headerSearch(locale, indexUrl) {
  const c = copyFor(locale);
  return `<search class="archive-search" data-locale="${locale}" data-index="${indexUrl}">
    <form action="/${locale}/search/" method="get">
      <label class="archive-visually-hidden" for="archive-search-query">${c.search}</label>
      <input type="search" id="archive-search-query" name="q" placeholder="${c.search}" maxlength="120"
        autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="search"
        aria-controls="archive-search-panel">
      <button class="archive-search-submit" type="submit" aria-label="${c.submit}"></button>
    </form>
    <div class="archive-search-panel" id="archive-search-panel" hidden></div>
    <span class="archive-visually-hidden" role="status"></span>
  </search>`;
}

export function popularTags(locale, cards) {
  const counts = new Map();
  for (const row of cards) {
    const tags = new Map();
    for (const label of row.tags) {
      const key = searchKey(label);
      if (key && !/^reconstructed\b|^incomplete source$|^draft$|^初稿$/.test(key)) tags.set(key, label);
    }
    for (const [key, label] of tags) {
      if (!counts.has(key)) counts.set(key, { count: 0, labels: new Map() });
      const item = counts.get(key);
      item.count++;
      item.labels.set(label, (item.labels.get(label) ?? 0) + 1);
    }
  }
  const values = [...counts.values()].map(entry => {
    const labels = [...entry.labels].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], locale));
    const label = labels[0][0].replaceAll('_', ' ');
    return { label, count: entry.count };
  }).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, locale))
    .slice(0, 16);
  if (!values.length) return '';
  const c = copyFor(locale);
  const list = values.map(({ label, count }) => {
    const href = '/' + locale + '/search/?' + new URLSearchParams({ tag: label });
    return `<li><a href="${escape(href)}" aria-label="${escape(label + ' · ' + c.cardCount(count))}">
      <span class="archive-tag-name">${escape(label)}</span>
      <span class="archive-tag-count" aria-hidden="true">${count}</span>
    </a></li>`;
  }).join('');
  return `<div class="archive-popular-tags"><ul role="list" aria-label="${c.tags}">${list}</ul></div>`;
}

function searchPage(home, locale) {
  const doc = parse(home);
  const c = copyFor(locale);
  const changes = [
    replace(querySelector(doc, 'title'), `<title>${c.results} · ${escape(pickText(doc, '.brand').replace(/\s*\.$/, ''))}</title>`),
    replace(querySelector(doc, 'meta[name="description"]'), `<meta name="description" content="${escape(c.prompt)}">`),
    replace(querySelector(doc, '#main'), `<main id="main"><div class="page-shell detail-page archive-results">
      <h1>${c.results}</h1>
      <p role="status"></p>
      <noscript><p>${c.noScript}</p></noscript>
      <ul class="archive-results-list" role="list"></ul>
      <button type="button" hidden>${c.more}</button>
    </div></main>`),
  ];
  for (const node of querySelectorAll(doc, 'link').filter(link => ['canonical', 'alternate'].includes(link.attributes.rel))) {
    const url = new URL(decodeHTML(node.attributes.href));
    url.pathname += 'search/';
    const lang = node.attributes.hreflang;
    changes.push(replace(node, `<link rel="${node.attributes.rel}"${lang ? ' hreflang="' + escape(lang) + '"' : ''} href="${escape(url.href)}">`));
  }
  const language = querySelector(doc, '.locale-link');
  if (language) {
    const to = '/' + (locale === 'en' ? 'zh' : 'en') + '/search/';
    const start = language.loc[0].start;
    const end = language.loc[0].end;
    const opening = home.slice(start, end).replace(/\bhref="[^"]*"/, 'href="' + to + '"');
    changes.push([start, end, opening]);
  }
  return editHtml(home, changes);
}

function galleryUrls(home, locale, collection) {
  const pattern = new RegExp('^/' + locale + '/' + collection + '/[a-z0-9-]+/$');
  const urls = querySelectorAll(home.doc, '#' + collection + ' a.tile')
    .map(node => node.attributes.href);
  if (urls.some(url => !pattern.test(url))) throw new Error('Unexpected archive gallery route');
  return [...new Set(urls)].sort();
}

async function readPage(path, url) {
  const html = await readFile(path, 'utf8');
  return { path, url, html, doc: parse(html), edits: [] };
}

function indexCard(page) {
  return {
    kind: 'card',
    url: page.url,
    title: pickText(page.doc, 'h1'),
    summary: truncate(pickText(page.doc, '.lead'), 250),
    body: compact([pickText(page.doc, '.lead'), pickText(page.doc, '.prose > p')]),
    tags: querySelectorAll(page.doc, '.card-tags-list li').map(node => space(textOf(node))).filter(Boolean),
  };
}

function indexBook(page) {
  const title = pickText(page.doc, 'h1');
  const rows = [{
    kind: 'book',
    title,
    url: page.url,
    summary: truncate(pickText(page.doc, '.lead'), 250),
    body: pickText(page.doc, 'article.prose'),
    tags: [],
  }];
  const entries = querySelectorAll(page.doc, '.table-wrapper tr').filter(row => row.parent.name === 'tbody');
  for (const [index, row] of entries.entries()) {
    const [uid, code, description, activation, source] = row.children.filter(n => n.name === 'td' || n.name === 'th');
    const body = compact([textOf(description), textOf(source)]);
    const name = pickText(description, 'strong') || truncate(textOf(description), 100);
    if (!name) continue;
    const id = 'entry-' + (index + 1);
    const { start, end } = row.loc[0];
    page.edits.push([start, end, `<tr id="${id}" tabindex="-1">`]);
    const details = space(textOf(description));
    rows.push({
      kind: 'entry', title: name, url: page.url + '#' + id, parent: title,
      summary: truncate(details.startsWith(name) ? details.slice(name.length).trim() : details, 230),
      body: compact([body, textOf(code), textOf(uid), textOf(activation)]),
      tags: [],
    });
  }
  return rows;
}

async function writeHashedAsset(folder, name, extension, content) {
  const filename = name + '.' + hash(content) + '.' + extension;
  await writeFile(join(folder, filename), content);
  return '/_astro/' + filename;
}

export async function buildSiteSearch(dist) {
  const assets = join(dist, '_astro');
  await mkdir(assets, { recursive: true });
  const css = await readFile(new URL('./archive-search.css', import.meta.url));
  const script = await readFile(new URL('./archive-search.mjs', import.meta.url));
  const cssUrl = await writeHashedAsset(assets, 'archive-search', 'css', css);
  const scriptUrl = await writeHashedAsset(assets, 'archive-search', 'mjs', script);

  for (const locale of locales) {
    const directory = join(dist, locale);
    const home = await readPage(join(directory, 'index.html'), '/' + locale + '/');
    const projectUrl = '/' + locale + '/tavernweave-yuri/';
    const project = await readPage(join(directory, 'tavernweave-yuri', 'index.html'), projectUrl);
    const getPage = url => readPage(join(dist, url.slice(1), 'index.html'), url);
    const cardPages = await Promise.all(galleryUrls(home, locale, 'cards').map(getPage));
    const bookPages = await Promise.all(galleryUrls(home, locale, 'worldbooks').map(getPage));

    const cards = cardPages.map(indexCard);
    const rows = [...cards, ...bookPages.flatMap(indexBook), {
      kind: 'project',
      title: pickText(project.doc, 'h1'),
      summary: truncate(pickText(project.doc, '.plugin-prose > p'), 250),
      body: pickText(project.doc, 'article.plugin-prose'),
      url: projectUrl,
      tags: [],
    }];
    if (rows.some(row => !row.title)) throw new Error('Search index includes a page without a title');
    const indexUrl = await writeHashedAsset(assets, 'search-index-' + locale, 'json', JSON.stringify(rows));
    const heading = querySelector(home.doc, '#cards > .section-heading');
    if (heading && cards.length) home.edits.push([heading.loc[1].end, heading.loc[1].end, popularTags(locale, cards)]);

    for (const page of [home, project, ...cardPages, ...bookPages]) {
      const github = querySelector(page.doc, '.site-header .header-link');
      const head = querySelector(page.doc, 'head');
      if (!github || !head || querySelector(page.doc, '.archive-search')) {
        throw new Error('Expected a fresh archive page with a header: ' + page.path);
      }
      page.edits.push(before(github, headerSearch(locale, indexUrl)));
      page.edits.push(insideEnd(head, `<link rel="stylesheet" href="${cssUrl}"><script type="module" src="${scriptUrl}"></script>`));
      const result = editHtml(page.html, page.edits);
      await writeFile(page.path, result);
      if (page === home) {
        const folder = join(directory, 'search');
        await mkdir(folder, { recursive: true });
        await writeFile(join(folder, 'index.html'), searchPage(result, locale));
      }
    }
    console.log(locale + ': ' + rows.length + ' searchable items');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildSiteSearch(resolve(process.argv[2] ?? 'dist'));
}
