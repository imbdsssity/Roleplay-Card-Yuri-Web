const copy = {
  en: {
    search: 'Search archive', submit: 'Search', tags: 'Popular tags', recent: 'Recent searches',
    clear: 'Clear history', local: 'Saved in this browser', results: 'Search results',
    all: 'View all results', noResults: 'No results found. Try a different search.',
    prompt: 'Search character cards, World Books, or TavernWeave-Yuri.',
    failed: 'Search could not load. Try again.', busy: 'Loading search…',
    more: 'Show more results', noScript: 'Site search requires JavaScript.',
    card: 'Character Card', book: 'World Book', entry: 'World Book entry', project: 'Project',
    count: n => n === 1 ? '1 result' : n + ' results',
    cardCount: n => n === 1 ? '1 card' : n + ' cards',
  },
  zh: {
    search: '搜索档案', submit: '搜索', tags: '热门标签', recent: '最近搜索',
    clear: '清除记录', local: '仅保存在此浏览器', results: '搜索结果',
    all: '查看全部结果', noResults: '未找到结果。请试试其他关键词。',
    prompt: '搜索角色卡、世界书或 TavernWeave-Yuri。',
    failed: '搜索加载失败，请重试。', busy: '正在加载搜索…',
    more: '显示更多结果', noScript: '网站搜索需要 JavaScript。',
    card: '角色卡', book: '世界书', entry: '世界书条目', project: '项目',
    count: n => n + ' 条结果',
    cardCount: n => n + ' 张角色卡',
  },
};
export const copyFor = locale => copy[locale];
const MAX_QUERY = 120;
const MAX_RECENT = 8;
const PREVIEW_LIMIT = 6;
const RESULT_BATCH = 24;

export function searchKey(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
const tidyQuery = value => value.trim().slice(0, MAX_QUERY);
const searchUrl = (locale, name, value) => '/' + locale + '/search/?' + new URLSearchParams({ [name]: value });

function prepareIndex(rows) {
  return rows.map(row => ({
    ...row,
    titleKey: searchKey(row.title),
    tagKeys: row.tags.map(searchKey),
    summaryKey: searchKey(row.summary),
    bodyKey: searchKey(row.body ?? ''),
  }));
}

function wordScore(field, word, weight) {
  if (!field.includes(word)) return 0;
  return (' ' + field + ' ').includes(' ' + word + ' ') ? weight : Math.ceil(weight / 2);
}

export function findResults(index, { q = '', tag = '' }) {
  if (tag) {
    const key = searchKey(tag);
    return key ? index.filter(row => row.kind === 'card' && row.tagKeys.includes(key)) : [];
  }
  const phrase = searchKey(q);
  if (!phrase) return [];
  const words = [...new Set(phrase.split(' '))];
  return index.flatMap(row => {
    let score = 0;
    for (const word of words) {
      const match = Math.max(
        wordScore(row.titleKey, word, 18),
        ...row.tagKeys.map(field => wordScore(field, word, 12)),
        wordScore(row.summaryKey, word, 7),
        wordScore(row.bodyKey, word, 3),
      );
      if (!match) return [];
      score += match;
    }
    if (row.titleKey === phrase) score += 65;
    else if (row.titleKey.startsWith(phrase)) score += 26;
    else if (row.titleKey.includes(phrase)) score += 16;
    if (row.tagKeys.includes(phrase)) score += 18;
    return [{ row, score }];
  }).sort((a, b) => b.score - a.score || a.row.title.localeCompare(b.row.title))
    .map(result => result.row);
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(label, url, className) {
  const node = element('a', label, className);
  node.href = url;
  return node;
}

function renderItems(rows, labels, withSummary) {
  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const item = element('li', '', 'archive-search-result');
    const anchor = link('', row.url);
    anchor.append(element('span', row.title, 'archive-result-title'));
    anchor.append(element('span', row.parent || labels[row.kind], 'archive-result-type'));
    if (withSummary && row.summary) {
      anchor.append(element('span', row.summary, 'archive-result-summary'));
    }
    item.append(anchor);
    fragment.append(item);
  }
  return fragment;
}

function recentSearches(locale) {
  const key = 'archive-recent-searches-' + locale;
  function read() {
    try {
      const values = JSON.parse(localStorage.getItem(key) ?? '[]');
      return Array.isArray(values) ? values.filter(v => typeof v === 'string' && v.trim()).slice(0, MAX_RECENT) : [];
    } catch {
      return [];
    }
  }
  function remember(q) {
    const value = tidyQuery(q);
    const normalized = searchKey(value);
    if (!normalized) return;
    const entries = read().filter(entry => searchKey(entry) !== normalized);
    try { localStorage.setItem(key, JSON.stringify([value, ...entries].slice(0, MAX_RECENT))); } catch {}
  }
  function clear() {
    try { localStorage.removeItem(key); } catch {}
  }
  return { read, remember, clear };
}

function installHeader(root, locale, labels, loadIndex, recent) {
  const form = root.querySelector('form');
  const field = root.querySelector('input');
  const panel = root.querySelector('.archive-search-panel');
  const status = root.querySelector('[role=status]');
  let generation = 0;
  let timer;
  let composing = false;

  function close() {
    generation++;
    clearTimeout(timer);
    timer = undefined;
    panel.hidden = true;
    status.textContent = '';
  }

  function showRecent() {
    const values = recent.read();
    if (values.length === 0) return close();
    const bar = element('div', '', 'archive-recent-heading');
    const clear = element('button', labels.clear, 'archive-clear-history');
    clear.type = 'button';
    clear.addEventListener('click', () => {
      recent.clear();
      field.focus();
      close();
    });
    bar.append(element('strong', labels.recent), clear);
    const list = element('ul', '', 'archive-preview-list');
    for (const value of values) {
      const item = element('li');
      item.append(link(value, searchUrl(locale, 'q', value)));
      list.append(item);
    }
    panel.replaceChildren(bar, list, element('p', labels.local, 'archive-history-note'));
    panel.hidden = false;
  }

  async function showMatches(q, ticket) {
    try {
      const index = await loadIndex();
      if (ticket !== generation) return;
      const results = findResults(index, { q });
      const list = element('ul', '', 'archive-preview-list');
      list.append(renderItems(results.slice(0, PREVIEW_LIMIT), labels, false));
      const all = link(labels.all + ' (' + results.length + ')', searchUrl(locale, 'q', q), 'archive-all-results');
      panel.replaceChildren(...(results.length ? [list, all] : [element('p', labels.noResults, 'archive-preview-message')]));
      panel.hidden = false;
      status.textContent = results.length ? labels.count(results.length) : labels.noResults;
    } catch {
      if (ticket !== generation) return;
      panel.replaceChildren(element('p', labels.failed, 'archive-preview-message'));
      panel.hidden = false;
      status.textContent = labels.failed;
    }
  }

  function update() {
    close();
    if (composing) return;
    const q = tidyQuery(field.value);
    if (!searchKey(q)) return showRecent();
    const ticket = generation;
    timer = setTimeout(() => {
      timer = undefined;
      showMatches(q, ticket);
    }, 120);
  }

  field.addEventListener('focus', update);
  field.addEventListener('click', () => { if (panel.hidden) update(); });
  field.addEventListener('compositionstart', () => { composing = true; close(); });
  field.addEventListener('compositionend', () => { composing = false; update(); });
  field.addEventListener('input', () => { if (!composing) update(); });
  form.addEventListener('submit', event => {
    if (composing) return event.preventDefault();
    recent.remember(field.value);
  });
  panel.addEventListener('click', event => {
    if (event.target.closest('a')) recent.remember(field.value);
  });
  root.addEventListener('focusout', event => {
    if (!root.contains(event.relatedTarget)) close();
  });
  document.addEventListener('pointerdown', event => {
    if (!root.contains(event.target)) close();
  });

  root.addEventListener('keydown', event => {
    if (event.isComposing || composing) return;
    if (event.key === 'Escape' && (!panel.hidden || timer)) {
      event.preventDefault();
      field.focus();
      close();
      return;
    }
    if (panel.hidden || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const items = [...panel.querySelectorAll('a')];
    if (!items.length) return;
    const current = items.indexOf(document.activeElement);
    const next = event.key === 'ArrowDown' ? current + 1 : (current < 0 ? items.length - 1 : current - 1);
    event.preventDefault();
    if (next >= 0 && next < items.length) items[next].focus();
    else if (next < 0) field.focus();
  });
}

async function showResultPage(root, labels, loadIndex, recent) {
  const params = new URLSearchParams(location.search);
  const tag = tidyQuery(params.get('tag') ?? '');
  const q = tidyQuery(params.get('q') ?? '');
  const field = document.querySelector('.archive-search input');
  const status = root.querySelector('[role=status]');
  const list = root.querySelector('ul');
  const more = root.querySelector('button');
  const heading = root.querySelector('h1');
  if (!q && !tag) {
    status.textContent = labels.prompt;
    return;
  }
  field.value = q || tag;
  heading.textContent = labels.results + ' · ' + (tag || q);
  status.textContent = labels.busy;
  if (!tag) recent.remember(q);
  try {
    const rows = findResults(await loadIndex(), { q, tag });
    status.textContent = rows.length ? labels.count(rows.length) : labels.noResults;
    let shown = 0;
    const append = () => {
      const from = shown;
      const next = rows.slice(shown, shown + RESULT_BATCH);
      list.append(renderItems(next, labels, true));
      shown += next.length;
      more.hidden = shown >= rows.length;
      if (from > 0) list.children[from]?.querySelector('a')?.focus();
    };
    more.addEventListener('click', append);
    append();
  } catch {
    status.textContent = labels.failed;
  }
}

if (typeof document !== 'undefined') {
  const header = document.querySelector('.archive-search');
  if (header) {
    const { locale, index: indexUrl } = header.dataset;
    const labels = copyFor(locale);
    const recent = recentSearches(locale);
    let pending;
    const loadIndex = () => pending ??= fetch(indexUrl).then(response => {
      if (!response.ok) throw new Error('Search index unavailable');
      return response.json();
    }).then(prepareIndex).catch(error => {
      pending = undefined;
      throw error;
    });
    installHeader(header, locale, labels, loadIndex, recent);
    const results = document.querySelector('.archive-results');
    if (results) showResultPage(results, labels, loadIndex, recent);
  }
}
