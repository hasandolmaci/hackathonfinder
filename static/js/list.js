import { api, isMock } from './mock.js?v=2';
import { favorites, setFavorite } from './favorites.js';
import {
  shortId,
  sourceLabel,
  dateRange,
  prizeLabel,
  initQueue,
  setSourceNames,
  skeletonRows,
} from './queue.js?v=9';
import {
  kinds,
  kindLabels,
  kindGroups,
  kindToggleHtml,
  kindsFrom,
  hiddenKinds,
  sourceInfo,
  safeURL,
  esc,
  favicon,
  formatName,
  number,
  timeAgo,
  preserveMockLinks,
  categoryNames,
  typeNames,
  savedInterests,
  regionNames,
  flagEmoji,
} from './shared.js?v=icons1';
const $ = (id) => document.getElementById(id),
  allKinds = [...Object.keys(kinds), ...hiddenKinds],
  perFetch = 500;
let hintSeq = 0,
  loaded = [],
  total = 0,
  sources = new Map(sourceInfo.map((s) => [s.id, { ...s }])),
  updatedAt = null,
  page = window.HF_PAGE || 1,
  pageSize = 25,
  loading = true,
  ssrRows = !!document.querySelector('#events-body [data-ssr]'),
  seq = 0,
  timer = null,
  facets = null,
  regionFacets = null,
  showAllTopics = false,
  showAllSponsors = false,
  facetSeq = 0;
function readState() {
  const p = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(window.HF_PRESET || {})) if (!p.has(k)) p.set(k, v);
  return {
    source: /^[a-z0-9_-]{1,80}$/.test(p.get('source') || '') ? p.get('source') : '',
    phase: ['upcoming', 'running', 'closing'].includes(p.get('phase')) ? p.get('phase') : '',
    min_prize:
      /^[0-9]{1,10}$/.test(p.get('min_prize')) && +p.get('min_prize') <= 1e9 ? p.get('min_prize') : '',
    month: /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(p.get('month')) ? p.get('month') : '',
    days: ['7', '30', 'all'].includes(p.get('days')) ? p.get('days') : 'all',
    kinds: p.has('kinds')
      ? p
          .get('kinds')
          .split(',')
          .filter((k) => allKinds.includes(k))
      : ['hackathon'],
    format: ['online', 'in-person', 'hybrid'].includes(p.get('format')) ? p.get('format') : '',
    q: p.get('q') || '',
    categories: (p.get('categories') || '').split(',').filter((c) => c in categoryNames),
    types: (p.get('types') || '').split(',').filter((t) => t in typeNames),
    regions: (p.get('region') || '').split(',').filter((r) => r in regionNames),
    countries: (p.get('country') || '')
      .split(',')
      .map((c) => c.trim().toUpperCase())
      .filter((c) => /^[A-Z]{2}$/.test(c)),
    sponsors: (p.get('sponsors') || '').split(',').filter((s) => /^[a-z0-9]+$/.test(s)),
    interests: p.get('interests')
      ? p
          .get('interests')
          .split(',')
          .filter((c) => c in categoryNames)
      : savedInterests(),
    sort: [
      'start',
      'title',
      'source',
      'format',
      'deadline',
      'prize',
      'participants',
      'score',
      'new',
      'foryou',
    ].includes(p.get('sort'))
      ? p.get('sort')
      : 'start',
    min_score: ['0', '40', '60', '80'].includes(p.get('min_score')) ? p.get('min_score') : '',
    order: p.has('order')
      ? p.get('order') === 'desc'
        ? 'desc'
        : 'asc'
      : ['score', 'new', 'foryou'].includes(p.get('sort'))
        ? 'desc'
        : 'asc',
  };
}
let state = readState();
if (state.sort === 'foryou' && !state.interests.length) ((state.sort = 'start'), (state.order = 'asc'));
$('kind-filters').innerHTML = kindToggleHtml();
function syncControls() {
  document
    .querySelectorAll('#kind-filters input')
    .forEach(
      (input) => (input.checked = input.dataset.kinds.split(',').every((k) => state.kinds.includes(k))),
    );
  pick('min-score', state.min_score);
  syncDashboard();
  pick('days-filter', state.days);
  pick('format-filter', state.format);
  $('search').value = state.q;
  refreshPickers();
  renderFacets();
  renderRegions();
  $('order').innerHTML =
    `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${state.order === 'asc' ? 'M8 13V3M4 7l4-4 4 4' : 'M8 3v10M4 9l4 4 4-4'}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  $('order').append(state.order === 'asc' ? 'Asc' : 'Desc');
  $('order').setAttribute('aria-label', `Sort ${state.order === 'asc' ? 'descending' : 'ascending'}`);
  $('order').title = `Currently ${state.order === 'asc' ? 'ascending' : 'descending'}; click to reverse`;
  $('order').hidden = state.sort === 'foryou';
  const n =
    +!!state.source +
    !!state.phase +
    !!state.min_prize +
    state.regions.length +
    state.countries.length +
    state.categories.length +
    state.types.length +
    state.sponsors.length +
    !!state.format +
    !!state.min_score +
    (state.days !== 'all') +
    (state.kinds.join() !== 'hackathon');
  $('filters-open').classList.toggle('filtered', n > 0);
  $('filters-label').textContent = n ? `Filters (${n})` : 'Filters';
}
function pick(id, value) {
  $(id)
    .querySelectorAll('input')
    .forEach((i) => (i.checked = i.value === value));
}
function params() {
  const p = new URLSearchParams({
    days: state.days,
    kinds: state.kinds.join(','),
    q: state.q,
    sort: state.sort,
    order: state.order,
  });
  if (state.min_score !== '') p.set('min_score', state.min_score);
  if (state.format) p.set('format', state.format);
  if (state.categories.length) p.set('categories', state.categories.join(','));
  if (state.types.length) p.set('types', state.types.join(','));
  if (state.regions.length) p.set('region', state.regions.join(','));
  if (state.countries.length) p.set('country', state.countries.join(','));
  if (state.sponsors.length) p.set('sponsors', state.sponsors.join(','));
  if (state.sort === 'foryou') p.set('interests', state.interests.join(','));
  if (isMock) p.set('mock', '1');
  for (const k of ['source', 'phase', 'min_prize', 'month']) if (state[k]) p.set(k, state[k]);
  return p;
}
function updateURL() {
  history.replaceState(null, '', '/hackathons?' + params());
}
function change() {
  document.querySelector('.q-table-wrap').scrollTop = 0;
  page = 1;
  updateURL();
  syncControls();
  load();
}
document.querySelectorAll('#kind-filters input').forEach((input) =>
  input.addEventListener('change', () => {
    state.kinds = kindsFrom('#kind-filters input');
    loadFacets();
    change();
  }),
);
for (const [id, key] of [
  ['days-filter', 'days'],
  ['format-filter', 'format'],
  ['min-score', 'min_score'],
])
  $(id).addEventListener('change', (e) => {
    state[key] = e.target.value;
    if (key === 'days' || key === 'format') loadFacets();
    change();
  });
$('search').addEventListener('input', (e) => {
  state.q = e.target.value;
  page = 1;
  seq++;
  $('export').disabled = true;
  document.querySelector('.q-table-wrap').scrollTop = 0;
  updateURL();
  clearTimeout(timer);
  timer = setTimeout(load, 300);
});
$('order').addEventListener('click', () => {
  state.order = state.order === 'asc' ? 'desc' : 'asc';
  change();
});
function reset() {
  state = {
    source: '',
    min_prize: '',
    phase: '',
    month: '',
    days: 'all',
    kinds: ['hackathon'],
    format: '',
    q: '',
    min_score: '',
    categories: [],
    types: [],
    regions: [],
    countries: [],
    sponsors: [],
    interests: state.interests,
    sort: 'start',
    order: 'asc',
  };
  loadFacets();
  change();
}
$('reset-filters').addEventListener('click', reset);
$('empty-reset').addEventListener('click', reset);
$('refresh').addEventListener('click', () => load({ manual: true }));
$('page-size').onchange = () => {
  pageSize = Number($('page-size').value);
  change();
};
$('previous').onclick = () => move(-1);
$('next').onclick = () => move(1);
function move(step) {
  document.querySelector('.q-table-wrap').scrollTop = 0;
  page += step;
  load();
  if (matchMedia('(max-width:760px)').matches) window.scrollTo(0, 0);
}
function toggle(list, id) {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}
function renderRegions() {
  const counts = new Map((regionFacets?.regions || []).map((r) => [r.id, r.count])),
    cnt = (id) => (counts.has(id) ? `<span class="count">${number(counts.get(id))}</span>` : '');
  $('region-filters').innerHTML = Object.entries(regionNames)
    .map(
      ([id, name]) =>
        `<button type="button" class="chip" data-region="${esc(id)}" aria-pressed="${state.regions.includes(id)}">${esc(name)}${cnt(id)}</button>`,
    )
    .join('');
  const q = $('country-search').value.trim().toLowerCase(),
    all = regionFacets?.countries || [],
    byCode = new Map(all.map((c) => [c.code, c])),
    list = all.filter(
      (c) =>
        state.countries.includes(c.code) ||
        ((!state.regions.length || state.regions.includes(c.region)) &&
          (!q || c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q)),
    ),
    extra = state.countries.filter((c) => !byCode.has(c)).map((code) => ({ code, name: code, count: 0 })),
    rows = [...extra, ...list].sort(
      (a, b) =>
        state.countries.includes(b.code) - state.countries.includes(a.code) ||
        b.count - a.count ||
        a.name.localeCompare(b.name),
    );
  $('country-filters').innerHTML =
    rows
      .map(
        (c) =>
          `<label class="kind-option"><input type="checkbox" value="${esc(c.code)}"${state.countries.includes(c.code) ? ' checked' : ''}><span aria-hidden="true">${flagEmoji(c.code)}</span>${esc(c.name)}<span class="count">${number(c.count)}</span></label>`,
      )
      .join('') || `<span class="muted small">${regionFacets ? 'No matching countries' : 'Loading…'}</span>`;
}
$('region-filters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-region]');
  if (!b) return;
  const id = b.dataset.region;
  state.regions = toggle(state.regions, id);
  change();
  $('region-filters').querySelector(`[data-region="${id}"]`)?.focus();
});
$('country-filters').addEventListener('change', (e) => {
  const id = e.target.value;
  state.countries = toggle(state.countries, id);
  change();
  [...$('country-filters').querySelectorAll('input')].find((i) => i.value === id)?.focus();
});
$('country-search').addEventListener('input', renderRegions);
function renderFacets() {
  const cats =
      facets?.categories || Object.entries(categoryNames).map(([id, name]) => ({ id, name, count: null })),
    types = Object.keys(typeNames).map((id) => ({
      id,
      name: typeNames[id],
      count: facets?.types?.find((t) => t.id === id)?.count,
    })),
    shown = cats.filter((c, i) => showAllTopics || i < 8 || state.categories.includes(c.id)),
    cnt = (n) => (n == null ? '' : `<span class="count">${number(n)}</span>`);
  $('topic-filters').innerHTML = shown
    .map(
      (c) =>
        `<button type="button" class="chip" data-category="${esc(c.id)}" aria-pressed="${state.categories.includes(c.id)}">${esc(categoryNames[c.id] || c.name)}${cnt(c.count)}</button>`,
    )
    .join('');
  $('topics-more').hidden = cats.length <= 8;
  $('topics-more').textContent = showAllTopics ? 'Fewer topics' : `More topics (${cats.length - 8})`;
  renderSponsors();
  $('type-filters').innerHTML = types
    .map(
      (t) =>
        `<label class="kind-option"><input type="checkbox" value="${esc(t.id)}"${state.types.includes(t.id) ? ' checked' : ''}>${esc(t.name)}${cnt(t.count)}</label>`,
    )
    .join('');
}
$('topic-filters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-category]');
  if (!b) return;
  const id = b.dataset.category;
  state.categories = toggle(state.categories, id);
  change();
  $('topic-filters').querySelector(`[data-category="${id}"]`)?.focus();
});
$('topics-more').addEventListener('click', () => {
  showAllTopics = !showAllTopics;
  renderFacets();
});
const sponsorName = (id) => facets?.sponsors?.find((s) => s.id === id)?.name || id;
function renderSponsors() {
  const all = (facets?.sponsors || []).filter((s) => s.count > 0 || state.sponsors.includes(s.id)),
    shown = all.filter((s, i) => showAllSponsors || i < 8 || state.sponsors.includes(s.id));
  $('sponsor-filters').innerHTML =
    shown
      .map(
        (s) =>
          `<button type="button" class="chip" data-sponsor="${esc(s.id)}" aria-pressed="${state.sponsors.includes(s.id)}">${esc(s.name)}<span class="count">${number(s.count)}</span></button>`,
      )
      .join('') || `<span class="muted small">${facets ? 'No sponsors found' : 'Loading…'}</span>`;
  $('sponsors-more').hidden = all.length <= 8;
  $('sponsors-more').textContent = showAllSponsors ? 'Fewer sponsors' : `More sponsors (${all.length - 8})`;
}
$('sponsor-filters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sponsor]');
  if (!b) return;
  const id = b.dataset.sponsor;
  state.sponsors = toggle(state.sponsors, id);
  change();
  $('sponsor-filters').querySelector(`[data-sponsor="${id}"]`)?.focus();
});
$('sponsors-more').addEventListener('click', () => {
  showAllSponsors = !showAllSponsors;
  renderSponsors();
});
$('type-filters').addEventListener('change', (e) => {
  const id = e.target.value;
  state.types = toggle(state.types, id);
  change();
  [...$('type-filters').querySelectorAll('input')].find((i) => i.value === id)?.focus();
});
async function loadFacets() {
  const id = ++facetSeq,
    p = new URLSearchParams({ kinds: state.kinds.join(','), days: state.days });
  try {
    const r = await api(`/api/categories?${p}`);
    if (id !== facetSeq) return;
    facets = r;
  } catch {
    if (id !== facetSeq) return;
    facets = null;
  }
  try {
    const r = await api(
      `/api/regions?${new URLSearchParams({ kinds: state.kinds.join(','), days: state.days, ...(state.format && { format: state.format }) })}`,
    );
    if (id !== facetSeq) return;
    regionFacets = r;
  } catch {
    if (id !== facetSeq) return;
    regionFacets = null;
  }
  renderFacets();
  renderRegions();
}
function renderSources() {
  const values = [...sources.values()];
  setSourceNames(values);
  const t = updatedAt ? new Date(updatedAt) : null;
  $('sync-readout').textContent =
    (t ? 'Updated ' + timeAgo(updatedAt) : 'Waiting for updates') + ' · ' + values.length + ' sources';
  sourceOptions();
  $('sync-readout').title = updatedAt ? `Data updated ${timeAgo(updatedAt)}` : 'No data updates yet';
  $('source-list').innerHTML = values
    .map(
      (s) =>
        `<div class="source-item" title="${esc(s.error || s.status)}">${favicon(s.id, null, s.name)}<span>${esc(s.name)}</span><span class="count">${s.status === 'never' ? '' : number(s.count)}</span><i class="status-dot ${esc(s.status)}"></i><span class="sr-only">${esc(s.status)}</span></div>`,
    )
    .join('');
}
function render() {
  $('main').setAttribute('aria-busy', loading);
  if (loading && loaded.length && !ssrRows) {
    for (const id of ['previous', 'first', 'last', 'next', 'export']) $(id).disabled = true;
    $('done').textContent = 'Updating…';
    return;
  }
  ssrRows = false;
  const pages = Math.max(1, Math.ceil(total / pageSize)),
    offset = (page - 1) * pageSize;
  $('result-count').textContent = loading ? '…' : number(total);

  $('events-body').innerHTML = loading
    ? skeletonRows(columns.length)
    : state.month
      ? ''
      : loaded.map(databaseRow).join('');
  if (state.month) renderCalendar();
  $('empty-state').hidden = loading || total > 0 || !$('error-message').hidden;
  $('page-summary').textContent = loading
    ? 'Loading…'
    : total
      ? `Showing ${offset + 1}–${offset + loaded.length} of ${number(total)}`
      : '0 events';
  $('page-number').textContent = `${page} / ${pages}`;
  $('first').disabled = loading || page === 1;
  $('last').disabled = loading || page >= pages;
  $('done').textContent = loading ? 'Updating…' : 'Show ' + number(total) + ' results';
  $('previous').disabled = loading || page === 1;
  $('next').disabled = loading || page >= pages;
  $('export').disabled = loading || !loaded.length;
  $('export').title = 'Download all matches as CSV';
}
const query = (n, size) =>
  '/api/hackathons?' + new URLSearchParams({ ...Object.fromEntries(params()), page: n, per_page: size });
async function allMatches(id, first, options) {
  const rows = [...first.events];
  for (let n = 2; rows.length < first.total; n++) {
    if (id !== seq) return [];
    const batch = await api(query(n, perFetch), options);
    if (batch.total !== first.total || !batch.events.length) throw Error('Results changed');
    rows.push(...batch.events);
  }
  if (rows.length !== first.total || new Set(rows.map((e) => e.url)).size !== rows.length)
    throw Error('Results changed');
  return rows;
}
function hint() {
  const el = $('hidden-hint'),
    off = kindGroups.filter(([, ids]) => !ids.every((k) => state.kinds.includes(k))),
    id = ++hintSeq;
  el.hidden = true;
  if (!off.length) return;
  const p = params();
  p.set('kinds', off.flatMap((g) => g[1]).join(','));
  p.set('per_page', 1);
  api('/api/hackathons?' + p)
    .then((r) => {
      if (id !== hintSeq || !r.total) return;
      el.hidden = false;
      el.innerHTML =
        number(r.total) +
        ' ' +
        esc(off.map((g) => g[0].toLowerCase()).join(' & ')) +
        ' hidden · <button type="button" class="text-button" id="show-hidden">show</button>';
    })
    .catch(() => {});
}
$('hidden-hint').addEventListener('click', (e) => {
  if (!e.target.closest('#show-hidden')) return;
  state.kinds = [...new Set([...state.kinds, ...kindGroups.flatMap((g) => g[1])])];
  loadFacets();
  change();
});
function error(message) {
  $('error-message').textContent = message;
  $('error-message').hidden = !message;
}
function setRefresh(busy, text = 'Refresh') {
  $('refresh').disabled = busy;
  $('refresh').querySelector('.spinner').hidden = !busy;
  $('refresh-label').textContent = text;
}
async function load({ manual = false } = {}) {
  clearTimeout(timer);
  const id = ++seq,
    options = manual ? { cache: 'no-store' } : {};
  loading = true;
  setRefresh(true, manual ? 'Refreshing…' : 'Refresh');
  render();
  try {
    const result = await api(query(page, state.month ? perFetch : pageSize), options);
    if (id !== seq) return;
    const rows = state.month ? await allMatches(id, result, options) : result.events;
    if (id !== seq) return;
    if (page > 1 && !rows.length) {
      page = 1;
      return load();
    }
    loaded = rows;
    total = result.total;
    updatedAt = result.updated_at;
    if (result.sources?.length) sources = new Map(result.sources.map((s) => [s.id, s]));
    error('');
  } catch (e) {
    if (id !== seq) return;
    loaded = [];
    total = 0;
    error('Unable to load events. Try Refresh.');
  }
  loading = false;
  setRefresh(false);
  renderSources();
  render();
  hint();
}
$('export').addEventListener('click', async () => {
  const id = seq;
  $('export').disabled = true;
  try {
    const first = await api(query(1, perFetch));
    if (id !== seq) return;
    const rows = await allMatches(id, first, {});
    if (id !== seq) return;
    const fields = [
      'title',
      'url',
      'source',
      'kind',
      'format',
      'start',
      'end',
      'registration_deadline',
      'first_seen',
      'location',
      'country_code',
      'region',
      'participants',
      'prize',
      'prize_usd',
      'score',
      'score_confidence',
      'categories',
      'flags',
      'sponsors',
    ];
    const cell = (value) =>
      '"' +
      String(value ?? '')
        .replace(/^[=+@\-\t\r]/, "'$&")
        .replaceAll('"', '""') +
      '"';
    const csv =
      '\uFEFF' +
      [fields.map(cell).join(','), ...rows.map((e) => fields.map((f) => cell(e[f])).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hackfinder-events.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    error('Could not export all results. Refresh and retry.');
  } finally {
    if (id === seq) $('export').disabled = false;
  }
});
// Queue rows, detail panel, bottom sheet and filter drawer live in queue.js (shared with /near).
const q = initQueue({
  find: (url) => loaded.find((e) => e.url === url),
  sponsorName,
  empty: () => (loading ? 'Loading events' : 'No event selected'),
});

const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const columns = [
  ['src', 'Platform', 82, 'source'],
  ['ev', 'Title', 240, 'title'],
  ['fm', 'Format', 120, 'format'],
  ['dt', 'Start date', 143, 'start'],
  ['people', 'Participants', 120, 'participants'],
  ['pz', 'Prize pool', 138, 'prize'],
  ['sc', 'Score', 83, 'score'],
  ['site', 'Website', 80],
  ['pl', 'Location', 155],
  ['sponsors', 'Sponsors', 160],
  ['travel', 'Travel support', 128],
  ['deadline', 'Apply by', 116, 'deadline'],
  ['added', 'Added', 110, 'new'],
  ['id', 'ID', 90],
];
const header = document.querySelector('.q-table thead tr');
header.innerHTML = columns
  .map(
    ([key, label, width, sort]) =>
      `<th scope="col" class="c-${key}" ${key === 'ev' ? '' : `style="width:${width}px"`}>${sort ? `<button class="q-th-btn" data-sort="${sort}">${label}</button>` : label}</th>`,
  )
  .join('');
const headers = [...header.children];
const day = (value) =>
  value
    ? new Date(value).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : '—';
function databaseRow(e) {
  const src = sourceLabel(e.source),
    start = day(e.start),
    format = formatName(e.format),
    prize = prizeLabel(e) || '—';
  const sponsor = e.sponsors?.map(sponsorName).join(', ') || '—';
  const fields = {
    src: `<span class="platform-mark" role="img" aria-label="${esc(src)}">${favicon(e.source, e.url, src)}</span>`,
    ev: `<span class="q-ev" title="${esc(e.title)}">${esc(e.title)}</span><span class="q-sub">${esc([start, e.location || format, prize === '—' ? '' : prize].filter(Boolean).join(' · '))}</span>`,
    fm: `<span class="mode">${icon(e.format === 'online' ? 'globe' : 'pin')}${esc(format)}</span>`,
    dt: e.start ? `<span class="datum" title="${esc(dateRange(e))}">${icon('calendar')}${start}</span>` : '—',
    people:
      e.participants == null ? '—' : `<span class="datum">${icon('people')}${number(e.participants)}</span>`,
    pz: `<span title="${esc(prize)}">${esc(prize)}</span>`,
    sc:
      e.score == null
        ? '—'
        : `<span class="rating ${e.score >= 70 ? 'high' : ''}" title="Score out of 100 · ${esc(e.score_confidence || 'low')} confidence">${e.score_confidence === 'low' ? '~' : ''}${esc(e.score)}</span>`,
    site: `<a href="${esc(safeURL(e.url))}" target="_blank" rel="noopener noreferrer" title="Open website" aria-label="Open ${esc(e.title)} website">${icon('out')}</a>`,
    pl: esc(e.location || '—'),
    sponsors: `<span title="${esc(sponsor)}">${esc(sponsor)}</span>`,
    travel: e.flags?.includes('travel') ? 'Covered' : '—',
    deadline: day(e.registration_deadline),
    added: day(e.first_seen),
    id: shortId(e),
  };
  return `<tr tabindex="0" data-url="${esc(e.url)}" aria-controls="detail">${columns.map(([key]) => `<td class="c-${key}">${fields[key]}</td>`).join('')}</tr>`;
}
function sourceOptions() {
  const items = [...sources.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (state.source && !sources.has(state.source)) items.unshift({ id: state.source, name: state.source });
  $('source').replaceChildren(new Option('All platforms', ''), ...items.map((s) => new Option(s.name, s.id)));
  $('source').value = state.source;
}
const shortcuts = [...document.querySelectorAll('[data-quick]')];
function syncDashboard() {
  sourceOptions();

  $('min_prize').value = state.min_prize;
  $('phase').value = state.phase;
  $('table-view').setAttribute('aria-pressed', !state.month);
  $('calendar-view').setAttribute('aria-pressed', !!state.month);
  $('calendar').hidden = !state.month;
  for (const el of document.querySelectorAll('.q-table-wrap,.pagination,#columns')) el.hidden = !!state.month;
  for (const btn of shortcuts) btn.setAttribute('aria-pressed', state.types.includes(btn.dataset.quick));
  for (const btn of document.querySelectorAll('[data-sort]')) {
    btn
      .closest('th')
      .setAttribute(
        'aria-sort',
        state.sort !== btn.dataset.sort ? 'none' : state.order === 'desc' ? 'descending' : 'ascending',
      );
  }
  const box = $('active');
  box.replaceChildren();
  function chip(label, remove) {
    const button = document.createElement('button');
    button.textContent = label + ' ×';
    button.setAttribute('aria-label', 'Remove ' + label);
    button.onclick = () => {
      remove();
      change();
      loadFacets();
    };
    box.append(button);
  }
  for (const [key, labels] of Object.entries({
    categories: categoryNames,
    types: typeNames,
    regions: regionNames,
    countries: {},
    sponsors: {},
  })) {
    for (const id of state[key])
      chip(
        key === 'sponsors' ? sponsorName(id) : labels[id] || id,
        () => (state[key] = toggle(state[key], id)),
      );
  }

  if (state.kinds.join() !== 'hackathon')
    chip(
      state.kinds.map((k) => kindLabels[k]).join(', ') || 'No event kinds',
      () => (state.kinds = ['hackathon']),
    );
  if (state.min_score) chip('Score ≥ ' + state.min_score, () => (state.min_score = ''));
  if (state.min_prize) chip('≥ $' + number(+state.min_prize), () => (state.min_prize = ''));
  if (state.format) chip(formatName(state.format), () => (state.format = ''));
  if (state.phase && state.days !== 'all') chip(periods[state.days], () => (state.days = 'all'));
  if (state.phase) chip($('phase').selectedOptions[0].text, () => (state.phase = ''));
  if (state.source) chip($('source').selectedOptions[0].text, () => (state.source = ''));
}
for (const btn of shortcuts)
  btn.onclick = () => {
    if (section !== 'events') switchSection('events', false);
    state.types = toggle(state.types, btn.dataset.quick);
    change();
  };
for (const key of ['source', 'phase', 'min_prize'])
  $(key).onchange = (e) => {
    if (!e.target.reportValidity()) {
      e.target.value = state[key];
      return;
    }
    state[key] = e.target.value === '' ? '' : key === 'min_prize' ? String(+e.target.value) : e.target.value;
    change();
  };
for (const btn of document.querySelectorAll('[data-sort]'))
  btn.onclick = () => {
    const key = btn.dataset.sort;
    state.order =
      state.sort === key
        ? state.order === 'desc'
          ? 'asc'
          : 'desc'
        : ascendingFirst.includes(key)
          ? 'asc'
          : 'desc';
    state.sort = key;
    change();
  };
function setMonth(value) {
  state.month = value;
  change();
}
function thisMonth() {
  setMonth(new Date().toISOString().slice(0, 7));
}
$('table-view').onclick = () => setMonth('');
$('calendar-view').onclick = () => {
  if (!state.month) thisMonth();
};
$('today').onclick = thisMonth;
function shiftMonth(delta) {
  const d = new Date(state.month + '-01T00:00Z');
  d.setUTCMonth(d.getUTCMonth() + delta);
  if (d.getUTCFullYear() >= 1000 && d.getUTCFullYear() <= 9999) setMonth(d.toISOString().slice(0, 7));
}
$('prev-month').onclick = () => shiftMonth(-1);
$('next-month').onclick = () => shiftMonth(1);
function renderCalendar() {
  const start = new Date(state.month + '-01T00:00Z');
  $('month-label').textContent = start.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const grid = $('grid');
  grid.replaceChildren();
  if (loading) {
    grid.textContent = 'Loading dates…';
    return;
  }
  if (!loaded.length) return;
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  for (const label of weekdays) {
    const el = document.createElement('b');
    el.textContent = label;
    grid.append(el);
  }
  const today = new Date().toISOString().slice(0, 10);
  const groups = new Map();
  for (const event of loaded) {
    if (!event.start) continue;
    const key = new Date(event.start).toISOString().slice(0, 10);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(event);
  }
  for (let d = start; d.toISOString().slice(0, 7) === state.month; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10),
      items = groups.get(key) || [],
      cell = document.createElement('section');
    const index = (d.getUTCDay() + 6) % 7;
    if (d.getUTCDate() === 1) cell.style.gridColumnStart = index + 1;
    cell.classList.toggle('no-events', !items.length);
    if (today === key) cell.classList.add('today');
    cell.innerHTML = `<strong><span>${weekdays[index]} </span>${d.getUTCDate()}</strong>`;
    for (const event of items) {
      const b = document.createElement('button');
      b.textContent = event.title;
      b.title = event.title;
      b.onclick = () => q.select(event, true);
      cell.append(b);
    }
    if (items.length > 3) {
      const more = document.createElement('button');
      more.className = 'expand';
      more.textContent = '+' + (items.length - 3) + ' more';
      more.onclick = () => {
        more.textContent = cell.classList.toggle('expanded')
          ? 'Show fewer'
          : '+' + (items.length - 3) + ' more';
      };
      cell.append(more);
    }
    grid.append(cell);
  }
}
function readLocal(key, fallback) {
  try {
    const a = JSON.parse(localStorage.getItem('hf:' + key));
    if (Array.isArray(a)) return a;
  } catch {}
  return fallback;
}
function saveLocal(key, value) {
  try {
    localStorage.setItem('hf:' + key, JSON.stringify(value));
    return true;
  } catch {
    error('Browser storage is unavailable. Changes apply to this tab only.');
    return false;
  }
}
const hidden = new Set(
  readLocal('columns', ['c-id', 'c-deadline', 'c-added', 'c-sponsors', 'c-travel', 'c-pl']),
);
const columnStyle = document.createElement('style');
document.head.append(columnStyle);
function applyColumns() {
  const cols = headers.filter((h) => h.className !== 'c-ev' && hidden.has(h.className));
  columnStyle.textContent = cols.map((h) => '.database .q-table .' + h.className + '{display:none}').join('');
  const width = columns.reduce(
    (sum, [key, , width]) => sum + (key !== 'ev' && hidden.has('c-' + key) ? 0 : width),
    0,
  );
  document.querySelector('.q-table').style.minWidth = width + 'px';
}
for (const h of headers) {
  const name = h.className;
  if (['c-st', 'c-ev'].includes(name)) continue;
  const label = document.createElement('label'),
    input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = !hidden.has(name);
  input.onchange = () => {
    if (input.checked) hidden.delete(name);
    else hidden.add(name);
    applyColumns();
    saveLocal('columns', [...hidden]);
  };
  label.append(input, h.textContent);
  $('column-options').append(label);
}
applyColumns();
let views = readLocal('searches', []);
function renderSaved() {
  $('saved-list').replaceChildren();
  if (!views.length) $('saved-list').textContent = 'No saved searches yet.';
  for (const item of views) {
    const row = document.createElement('div'),
      link = document.createElement('a'),
      remove = document.createElement('button');
    link.href = '/hackathons?' + new URLSearchParams(item.query);
    link.textContent = item.name;
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Delete ' + item.name);
    remove.onclick = () => {
      views = views.filter((v) => v !== item);
      saveLocal('searches', views);
      renderSaved();
    };
    row.append(link, remove);
    $('saved-list').append(row);
  }
}
$('save-form').onsubmit = (e) => {
  e.preventDefault();
  const name = $('view-name').value.trim();
  if (!name) return;
  views = [{ name, query: params().toString() }, ...views.filter((v) => v.name !== name)];
  saveLocal('searches', views);
  $('view-name').value = '';
  $('saved').close();
  renderSaved();
};
document.addEventListener('click', (e) => {
  for (const menu of document.querySelectorAll('.tools details'))
    if (!menu.contains(e.target)) menu.open = false;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape')
    for (const menu of document.querySelectorAll('.tools details[open]')) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
});
$('detail').onclose = () =>
  document.querySelectorAll('tr[aria-current]').forEach((tr) => tr.removeAttribute('aria-current'));
$('first').onclick = () => move(1 - page);
$('last').onclick = () => move(Math.ceil(total / pageSize) - page);
$('done').onclick = () => q.drawer(false);
$('filter-drawer').onclose = () => $('filters-open').setAttribute('aria-expanded', 'false');
function nav(open) {
  const hadFocus = $('rail').classList.contains('visible');
  $('nav-open').setAttribute('aria-expanded', open);
  $('rail').classList.toggle('visible', open);
  $('nav-shade').hidden = !open;
  $('main').inert = open;
  if (open) $('nav-close').focus();
  else if (hadFocus && matchMedia('(max-width:900px)').matches) $('nav-open').focus();
}
$('nav-open').onclick = () => nav(true);
$('nav-shade').onclick = $('nav-close').onclick = () => nav(false);
matchMedia('(max-width:900px)').onchange = () => nav(false);
for (const button of shortcuts) button.addEventListener('click', () => nav(false));
$('open-saved').onclick = $('save-current').onclick = () => {
  nav(false);
  $('saved').showModal();
  $('view-name').focus();
};
function renderFavorites() {
  const box = $('favorite-items');
  box.replaceChildren();
  $('favorite-status').textContent = '';
  let items;
  try {
    items = favorites();
  } catch {
    box.textContent = 'Favorites are unavailable. Check browser storage.';
    return;
  }
  if (!items.length) {
    box.textContent = 'Open an event and choose Save to add it here.';
    return;
  }
  for (const event of items) {
    const row = document.createElement('div');
    const link = document.createElement('a');
    link.href = safeURL(event.url);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = event.title;
    const meta = document.createElement('small');
    meta.textContent = [dateRange(event), event.location || formatName(event.format)]
      .filter(Boolean)
      .join(' · ');
    link.append(meta);
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', 'Remove ' + event.title);
    remove.onclick = () => {
      try {
        setFavorite(event, false);
      } catch {
        $('favorite-status').textContent = 'Could not remove favorite. Check browser storage.';
      }
    };
    row.append(link, remove);
    box.append(row);
  }
}
$('open-favorites').onclick = () => {
  nav(false);
  renderFavorites();
  $('favorites').showModal();
};
$('favorites-close').onclick = () => $('favorites').close();
for (const name of ['storage', 'favoriteschange'])
  window.addEventListener(name, () => {
    if ($('favorites').open) renderFavorites();
  });
$('saved-close').onclick = () => $('saved').close();
for (const dialog of document.querySelectorAll('dialog'))
  dialog.onclick = (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close();
  };
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('rail').classList.contains('visible')) nav(false);
  if (
    e.key === '/' &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.altKey &&
    !document.querySelector('dialog[open]') &&
    !e.target.matches('input,textarea,select') &&
    !$('main').inert
  ) {
    e.preventDefault();
    $(section === 'events' ? 'search' : 'directory-search').focus();
  }
});
const compact = matchMedia('(max-width:760px)');
function positionActions() {
  const parent = document.querySelector(compact.matches ? '.q-head' : '.tools');
  parent.append($('export'), $('save-current'));
}
compact.onchange = positionActions;
positionActions();
// Keep section, date and sort choices anchored to their triggers, even in a short viewport.
const ascendingFirst = ['title', 'start', 'deadline', 'source', 'format'];
const sortNames = {
  start: 'Start date',
  title: 'Title',
  source: 'Platform',
  format: 'Format',
  participants: 'Participants',
  prize: 'Prize pool',
  score: 'Score',
  deadline: 'Apply by',
  new: 'Date added',
};
if (state.interests.length) sortNames.foryou = 'For you';
const periods = {
  all: 'All events',
  7: 'Next 7 days',
  30: 'Next 30 days',
  upcoming: 'Upcoming',
  running: 'Ongoing',
  closing: 'Closing soon',
};
const sections = { events: 'Hackathons', categories: 'Topics', sponsors: 'Sponsors' };
const heading = document.querySelector('.q-head h1');
const initialHeading = heading.textContent;
const sectionButton = document.createElement('button');
sectionButton.id = 'section-picker';
sectionButton.className = 'picker';
heading.replaceChildren(sectionButton);
let section = 'events';
const periodKey = () => state.phase || state.days;
function refreshPickers() {
  sectionButton.textContent =
    section === 'events' && location.pathname.startsWith('/hackathons/') ? initialHeading : sections[section];
  $('range').textContent = periods[periodKey()];
  $('range').setAttribute('aria-label', 'Date range: ' + $('range').textContent);
  $('sort').innerHTML = icon('sort') + '<span>' + esc(sortNames[state.sort]) + '</span>';
  $('sort').setAttribute('aria-label', 'Sort by ' + sortNames[state.sort]);
}
function picker(trigger, items, current, choose) {
  const menu = document.createElement('div');
  menu.className = 'picker-list';
  menu.id = trigger.id + '-menu';
  menu.popover = 'auto';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-labelledby', trigger.id);
  document.body.append(menu);
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-controls', menu.id);
  trigger.setAttribute('aria-expanded', 'false');
  for (const [key, label] of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitemradio');
    button.tabIndex = -1;
    button.textContent = label;
    button.value = key;
    button.onclick = () => {
      menu.hidePopover();
      trigger.focus({ preventScroll: true });
      if (key !== current() || (trigger.id === 'range' && state.days !== 'all' && state.phase)) choose(key);
    };
    menu.append(button);
  }
  function place() {
    const r = trigger.getBoundingClientRect();
    const below = innerHeight - r.bottom - 12,
      above = r.top - 12;
    const up = below < menu.scrollHeight && above > below;
    menu.style.maxHeight = Math.max(80, up ? above : below) + 'px';
    menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, r.left)) + 'px';
    menu.style.top = (up ? r.top - menu.offsetHeight - 5 : r.bottom + 5) + 'px';
  }
  const buttons = [...menu.children];
  function show() {
    if (menu.matches(':popover-open')) {
      menu.hidePopover();
      return;
    }
    for (const btn of buttons) btn.setAttribute('aria-checked', btn.value === current());
    menu.showPopover();
    place();
    trigger.setAttribute('aria-expanded', 'true');
    (buttons.find((b) => b.value === current()) || buttons[0]).focus({ preventScroll: true });
  }
  trigger.onclick = show;
  trigger.onkeydown = (e) => {
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      show();
    }
  };
  menu.ontoggle = () => trigger.setAttribute('aria-expanded', menu.matches(':popover-open'));
  menu.onkeydown = (e) => {
    const index = buttons.indexOf(document.activeElement);
    const target = {
      Home: 0,
      End: buttons.length - 1,
      ArrowDown: (index + 1) % buttons.length,
      ArrowUp: (index + buttons.length - 1) % buttons.length,
    }[e.key];
    if (target != null) {
      e.preventDefault();
      buttons[target].focus();
    }
    if (e.key === 'Tab' || e.key === 'Escape') {
      menu.hidePopover();
      trigger.focus({ preventScroll: true });
    }
  };
  window.addEventListener('resize', () => {
    if (menu.matches(':popover-open')) place();
  });
  window.addEventListener('scroll', () => {
    if (menu.matches(':popover-open')) menu.hidePopover();
  });
}
picker(
  $('range'),
  ['all', '7', '30', 'upcoming', 'running', 'closing'].map((k) => [k, periods[k]]),
  periodKey,
  (key) => {
    state.days = ['7', '30'].includes(key) ? key : 'all';
    state.phase = ['upcoming', 'running', 'closing'].includes(key) ? key : '';
    if (state.month && key !== 'all') state.month = '';
    loadFacets();
    change();
  },
);
picker(
  $('sort'),
  Object.entries(sortNames),
  () => state.sort,
  (key) => {
    state.sort = key;
    state.order = ascendingFirst.includes(key) ? 'asc' : 'desc';
    change();
  },
);
picker(
  sectionButton,
  Object.entries(sections),
  () => section,
  (key) => switchSection(key),
);

// These directories count all listed hackathons. The originating list stays mounted underneath.
let directoryData = null,
  byCount = true,
  requestId = 0;
function renderDirectory() {
  if (!directoryData || section === 'events') return;
  const term = $('directory-search').value.trim().toLowerCase();
  const rows = directoryData[section].filter(
    (item) => item.count > 0 && item.name.toLowerCase().includes(term),
  );
  rows.sort((a, b) => (byCount ? b.count - a.count : 0) || a.name.localeCompare(b.name));
  const root = $('directory-rows');
  root.replaceChildren();
  for (const item of rows) {
    const link = document.createElement('a');
    const search = new URLSearchParams({ [section]: item.id });
    if (isMock) search.set('mock', '1');
    link.href = '/hackathons?' + search;
    link.innerHTML = `<span>${section === 'categories' ? icon('layers') : favicon(item.id, null, item.name)}${esc(item.name)}</span><span>${number(item.count)}${icon('arrow')}</span>`;
    root.append(link);
  }
  if (!rows.length)
    root.textContent = term ? 'No matches. Try a shorter search.' : 'No entries for current hackathons.';
}
async function loadDirectory() {
  const id = ++requestId;
  $('directory-rows').textContent = 'Loading…';
  try {
    const result = await api('/api/categories?kinds=hackathon&days=all');
    if (id !== requestId) return;
    directoryData = result;
    renderDirectory();
  } catch {
    if (id !== requestId) return;
    const retry = document.createElement('button');
    retry.textContent = 'Retry loading directory';
    retry.onclick = loadDirectory;
    $('directory-rows').replaceChildren(retry);
  }
}
function switchSection(key, record = true) {
  nav(false);
  section = key;
  const browsing = key === 'events';
  $('main').classList.toggle('directory-mode', !browsing);
  $('columns').open = false;
  $('directory').hidden = browsing;
  for (const btn of document.querySelectorAll('#browse,[data-section]')) {
    if ((btn.dataset.section || 'events') === key) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
  refreshPickers();
  if (record && location.hash !== (browsing ? '' : '#' + key))
    history.pushState(null, '', location.pathname + location.search + (browsing ? '' : '#' + key));
  if (!browsing) {
    $('directory-title').textContent = sections[key];
    $('directory-search').value = '';
    $('directory-search').placeholder = 'Search ' + sections[key].toLowerCase();
    $('directory-search').setAttribute('aria-label', $('directory-search').placeholder);
    document.querySelector('.directory-table').scrollTop = 0;
    if (directoryData) renderDirectory();
    else loadDirectory();
  }
}
for (const button of document.querySelectorAll('[data-section]'))
  button.onclick = () => switchSection(button.dataset.section);
$('browse').onclick = (e) => {
  if (!e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    switchSection('events');
  }
};
$('back-list').onclick = () => switchSection('events');
$('directory-search').oninput = renderDirectory;
$('dir-sort').onclick = () => {
  byCount = !byCount;
  $('dir-sort').textContent = byCount ? 'Most events ↓' : 'Name A–Z';
  renderDirectory();
};
$('refresh').addEventListener('click', () => {
  directoryData = null;
  if (section !== 'events') loadDirectory();
});
function fromHash() {
  const key = location.hash.slice(1);
  switchSection(['categories', 'sponsors'].includes(key) ? key : 'events', false);
}
window.addEventListener('popstate', fromHash);
fromHash();

const tips = [
  'Press / to search by city or event name.',
  'Click a column heading twice to reverse the order.',
  'Use Closing soon to see deadlines in the next 7 days.',
  'Save a search to reuse your filters on this device.',
];
let tipIndex = 0;
function tip(step) {
  tipIndex = (tipIndex + step + tips.length) % tips.length;
  $('tip-copy').textContent = tips[tipIndex];
}
$('tip-prev').onclick = () => tip(-1);
$('tip-next').onclick = () => tip(1);
tip(0);

document.getElementById('ssr-pages')?.remove();
renderSaved();
syncControls();
preserveMockLinks();
renderSources();
loadFacets();
load();
setInterval(() => {
  if (updatedAt)
    $('sync-readout').textContent = 'Updated ' + timeAgo(updatedAt) + ' · ' + sources.size + ' sources';
}, 60000);
