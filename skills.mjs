// skills.mjs: the skills page module (/skills, menu Tools > Skills). Search the skills of this machine, read one, add one,
// remove one from the writable store. Mounted by Studio's PluginScene with { el, host, api, options }; it draws DOM only and
// never sets innerHTML. Server side: index.ts (GET /api/plugins/skills/{list,search,get,file,sources}, POST add, remove).
import { CSS } from './sk-css.mjs';
import { createForm } from './sk-form.mjs';
import { byName, createList } from './sk-list.mjs';
import { createReader } from './sk-reader.mjs';
import { ICON, arr, chip, clear, createApi, errText, h, plural, str } from './sk-ui.mjs';

export function mountSkills(ctx) {
  const api = createApi(ctx), host = ctx.host;
  let disposed = false, all = [], sources = [], shadowed = [], total = 0, q = '', open = null, token = 0, searchToken = 0, loadErr = null;
  const url = new URL(location.href);

  const list = createList({ onQuery: (v) => setQuery(v), onOpen: (n) => openSkill(n), onRetry: () => (q ? setQuery(q) : load()) });
  const reader = createReader(api, { onBack: () => back(), onRemoved: async (name) => { open = null; writeUrl(); await load(); } });
  const form = createForm(api, { onBack: () => back(), onCancel: () => { slot.replaceChildren(reader.el); back(); },
    onDone: async (name) => { await load(); slot.replaceChildren(reader.el); await openSkill(name); } });
  const slot = h('div', { style: 'display:contents' }, reader.el);
  const main = h('div', { class: 'sk-main', 'data-open': 'false' }, list.el, slot);
  const count = h('span', { class: 'sk-count', 'aria-live': 'polite' });
  const chips = h('div', { class: 'sk-chips' });
  const addBtn = h('button', { class: 'sk-btn pri', type: 'button', onclick: () => openAdd() }, '+ Add skill');
  const title = host?.title ? null : h('h1', {}, 'Skills');
  const root = h('div', { class: 'sk', 'data-view': 'skills' }, h('style', {}, CSS), h('div', { class: 'sk-head' }, title, count, chips, addBtn), main);
  ctx.el.append(root);
  host?.title?.({ title: 'Skills', meta: 'loading…', icon: ICON });

  function writeUrl() {
    const p = new URLSearchParams(location.search);
    if (open) p.set('skill', open); else p.delete('skill');
    history.replaceState(history.state, '', `${location.pathname}${p.toString() ? `?${p}` : ''}${location.hash}`);
  }
  function paintHead() {
    const n = loadErr ? 0 : total || all.length;
    count.textContent = loadErr ? 'could not load' : plural(n, 'skill');
    host?.title?.({ title: 'Skills', meta: loadErr ? 'could not load' : `${plural(n, 'skill')} · ${plural(sources.length, 'source')}`, icon: ICON });
    clear(chips).append(...sources.map((s) => {
      const ro = s.writable !== true;
      return chip(`${str(s.id, '?')} ${s.skills ?? s.count ?? ''}${ro ? ' · read-only' : ''}`.trim(), ro ? 'ro' : 'rw', `${str(s.path)}${ro ? ' (read-only)' : ' (writable)'}`);
    }));
    if (shadowed.length) chips.append(chip(`${shadowed.length} shadowed`, 'warn', shadowed.map((x) => (typeof x === 'string' ? x : `${str(x?.name)}${x?.source ? ` (${x.source})` : ''}`)).join('\n')));
  }
  const paintList = (m) => list.render({ q, ...m }, open);

  async function load() {
    const mine = ++token;
    if (!all.length) paintList({ status: 'loading', items: [] });
    const [lr, sr] = await Promise.allSettled([api.get('list'), api.get('sources')]);
    if (mine !== token || disposed) return;
    if (lr.status === 'rejected') {
      loadErr = errText(lr.reason); all = []; sources = []; paintHead();
      return paintList({ status: 'error', items: [], error: loadErr });
    }
    loadErr = null;
    all = arr(lr.value?.skills).slice().sort(byName);
    total = Number(lr.value?.count) || all.length;
    shadowed = arr(lr.value?.shadowed);
    sources = arr(sr.status === 'fulfilled' ? sr.value?.sources : null);
    if (!sources.length) sources = arr(lr.value?.sources).map((s) => (typeof s === 'string' ? { id: s } : s));
    if (lr.value?.skills === undefined) loadErr = 'the server answered without a skills field';
    paintHead();
    if (loadErr) return paintList({ status: 'error', items: [], error: loadErr });
    q ? await setQuery(q) : paintList({ status: 'ok', items: all });
  }

  async function setQuery(v) {
    q = v;
    const mine = ++searchToken;
    if (!q) return paintList({ status: 'ok', items: all });
    paintList({ status: 'loading', items: [] });
    try {
      const r = await api.get('search', { q, k: 50 });
      if (mine !== searchToken || disposed) return;
      const hits = Array.isArray(r?.results) ? r.results : r?.hits;
      if (!Array.isArray(hits)) throw new Error('the server answered without a results field');
      const known = new Map(all.map((s) => [s.name, s]));
      paintList({ status: 'ok', items: hits.map((x) => ({ ...known.get(x.name), ...x, warnings: known.get(x.name)?.warnings ?? x.warnings })) });
    } catch (e) { if (mine === searchToken && !disposed) paintList({ status: 'error', items: [], error: errText(e) }); }
  }

  async function openSkill(name) {
    open = name; slot.replaceChildren(reader.el); main.dataset.open = 'true'; list.mark(name); writeUrl();
    await reader.open(name, all.find((s) => s.name === name));
  }
  function openAdd() {
    slot.replaceChildren(form.el); main.dataset.open = 'true'; form.reset(); form.focus();
  }
  function back() { main.dataset.open = 'false'; }

  load().then(() => { const want = url.searchParams.get('skill'); if (want && !disposed) openSkill(want); });
  return { dispose() { disposed = true; token++; searchToken++; list.dispose(); reader.dispose(); root.remove(); } };
}

export default { name: 'skills', mount: (ctx) => mountSkills(ctx) };
