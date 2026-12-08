// sk-ui.mjs: DOM helpers and the API caller of the skills page. Nothing here sets innerHTML: every string that came from a
// skill goes in as a text node. Every call throws an Error whose message is the server's own error text.
export const BASE = '/api/plugins/skills';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...kids.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
export const arr = (v) => (Array.isArray(v) ? v : []);
export const str = (v, fallback = '') => (v === null || v === undefined ? fallback : String(v));
export const shortSha = (s) => str(s).slice(0, 8);
export const plural = (n, word) => `${Number(n).toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
export function bytes(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  if (v < 1024) return `${v} B`;
  return v < 1048576 ? `${(v / 1024).toFixed(1)} KB` : `${(v / 1048576).toFixed(1)} MB`;
}
/** The readable text of anything thrown or returned as `error`. */
export function errText(e) {
  if (e === null || e === undefined) return 'unknown error';
  if (typeof e === 'string') return e;
  if (e.message) return String(e.message);
  if (e.error) return errText(e.error);
  try { return JSON.stringify(e); } catch { return String(e); }
}

/** A small chip: text, a modifier class (src, ro, rw, warn) and a title. */
export const chip = (text, cls = '', title = '') => h('span', { class: `sk-chip ${cls}`.trim(), title: title || null }, text);

/** A panel state: loading (skeleton rows), empty, or error (with a retry button when `retry` is given). */
export function state(kind, title, detail, retry) {
  if (kind === 'loading') return h('div', { class: 'sk-wrap', role: 'status' }, h('div', { class: 'sk-skel', 'aria-hidden': 'true' }, ...Array.from({ length: 6 }, () => h('i'))), h('div', { class: 'sk-note' }, title));
  return h('div', { class: `sk-state ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, h('b', {}, title), detail ? h('span', {}, detail) : null,
    retry ? h('button', { class: 'sk-btn', type: 'button', onclick: retry }, 'Try again') : null);
}

/** The caller: get(path) and post(path, body). GETs go through Studio's host.fetchJson when it exists; a POST uses fetch.
 *  A `{ error }` answer, even with status 200, is thrown. A `{ data }` envelope is unwrapped. */
export function createApi(ctx) {
  const host = ctx.host;
  const url = (p) => (typeof ctx.api === 'function' ? ctx.api(p) : p);
  const unwrap = (b) => {
    if (b && typeof b === 'object' && !Array.isArray(b) && b.error) throw new Error(errText(b.error));
    return b && typeof b === 'object' && Object.keys(b).length === 1 && b.data && typeof b.data === 'object' ? b.data : b;
  };
  async function raw(path, init) {
    const res = await fetch(url(path), init);
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { /* not JSON: reported below */ }
    if (!res.ok) throw new Error(body?.error ? errText(body.error) : `${res.status} ${res.statusText}${text && !body ? `: ${text.slice(0, 200)}` : ''}`);
    if (body === null) throw new Error(`the server answered something that is not JSON (${path})`);
    return body;
  }
  const qs = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return {
    async get(path, params = {}) {
      const p = `${BASE}/${path}${Object.keys(params).length ? `?${qs(params)}` : ''}`;
      return unwrap(typeof host?.fetchJson === 'function' ? await host.fetchJson(p) : await raw(p));
    },
    async post(path, body) {
      return unwrap(await raw(`${BASE}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    },
  };
}
export const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v14H4z"/><path d="M8 9h8M8 13h5"/></svg>';
