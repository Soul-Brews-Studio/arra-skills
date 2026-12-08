// sk-reader.mjs: the right column: one skill's SKILL.md as readable text (prose wraps, code fences are monospace blocks), its
// files (click one to read it), the short sha256 and the size, and Remove for a skill in a writable source (asks first, then
// shows the tombstone path the server returns). All text goes in as text nodes.
import { arr, bytes, chip, clear, errText, h, shortSha, state, str } from './sk-ui.mjs';

export const MAX_CHARS = 200_000;

/** Split a body into [{ code: boolean, text }] on lines that start with three backticks; an unclosed fence runs to the end. */
export function blocks(body) {
  const out = [];
  let cur = null;
  for (const line of String(body).split('\n')) {
    if (/^\s*```/.test(line)) { if (cur?.code) { out.push(cur); cur = null; } else { if (cur) out.push(cur); cur = { code: true, text: '' }; } continue; }
    if (!cur) cur = { code: false, text: '' };
    cur.text += `${cur.text ? '\n' : ''}${line}`;
  }
  if (cur) out.push(cur);
  return out.filter((b) => b.text.trim() !== '' || b.code);
}
const view = (text) => {
  const t = str(text);
  const shown = t.length > MAX_CHARS ? `${t.slice(0, MAX_CHARS)}\n\n… cut at ${MAX_CHARS.toLocaleString('en-US')} of ${t.length.toLocaleString('en-US')} characters` : t;
  return blocks(shown).map((b) => h(b.code ? 'pre' : 'div', { class: b.code ? 'sk-code' : 'sk-prose' }, b.text));
};

export function createReader(api, { onRemoved, onBack }) {
  let token = 0, cur = null, confirming = false, openFile = null, entry = null;
  const head = h('header', { class: 'sk-rhead' });
  const body = h('div', { class: 'sk-scroll' });
  const el = h('section', { class: 'sk-colbox sk-readcol', 'aria-label': 'Skill' }, head, body);
  const back = () => h('button', { class: 'sk-btn sk-back', type: 'button', onclick: () => onBack() }, '‹ Back');

  function empty() {
    clear(head); clear(body).append(state('empty', 'Pick a skill', 'Click a skill on the left to read it.'));
  }
  function paintHead() {
    const d = cur, warns = arr(entry?.warnings);
    const sha = entry?.sha256 ?? d.files?.[0]?.sha256, size = entry?.size ?? arr(d.files).reduce((s, f) => s + (Number(f.size) || 0), 0);
    const acts = h('div', { class: 'sk-acts' }, back());
    if ((d.writable ?? d.source === 'store') === true) {
      if (!confirming) acts.append(h('button', { class: 'sk-btn bad', type: 'button', onclick: () => { confirming = true; paintHead(); } }, 'Remove'));
      else acts.append(h('span', { class: 'sk-meta' }, `Remove ${str(d.name)}? It is moved to the tombstones, not deleted.`),
        h('button', { class: 'sk-btn bad', type: 'button', onclick: (e) => remove(e.currentTarget) }, 'Yes, remove'), h('button', { class: 'sk-btn', type: 'button', onclick: () => { confirming = false; paintHead(); } }, 'Cancel'));
    }
    clear(head).append(acts, h('h2', {}, str(d.name, '(no name)')),
      h('div', { class: 'sk-meta' }, chip(str(d.source, 'unknown'), 'src'), chip((d.writable ?? d.source === 'store') === true ? 'writable' : 'read-only', (d.writable ?? d.source === 'store') === true ? 'rw' : 'ro'),
        warns.length ? chip(`⚠ ${warns.length}`, 'warn', warns.map(str).join('\n')) : null,
        sha ? h('span', { title: str(sha) }, `sha256 ${shortSha(sha)}`) : null, size ? h('span', {}, bytes(size)) : null));
  }
  async function remove(btn) {
    btn.disabled = true;
    try {
      const r = await api.post('remove', { name: cur.name });
      if (!r || r.ok === false) throw new Error(errText(r?.error ?? 'the server did not confirm the remove'));
      const name = cur.name;
      cur = null; confirming = false; token++;
      clear(head).append(h('div', { class: 'sk-acts' }, back()), h('h2', {}, `Removed ${name}`));
      clear(body).append(h('p', { class: 'sk-ok', role: 'status' }, `Moved to the tombstone: ${str(r.tombstone, '(the server gave no path)')}`));
      await onRemoved(name, r.tombstone);
    } catch (e) { btn.disabled = false; body.prepend(h('p', { class: 'sk-err', role: 'alert' }, `Could not remove: ${errText(e)}`)); }
  }

  function paintBody() {
    const d = cur, fm = (d.meta ?? d.frontmatter) && typeof (d.meta ?? d.frontmatter) === 'object' ? (d.meta ?? d.frontmatter) : {};
    const raw = d.content ?? d.body;
    const text = typeof raw === 'string' ? raw.replace(/^---\n[\s\S]*?\n---\n?/, '') : raw; // frontmatter is shown above
    clear(body);
    const desc = str(d.description ?? fm.description);
    if (desc) body.append(h('p', { class: 'sk-lead' }, desc));
    const warns = arr(entry?.warnings);
    if (warns.length) body.append(h('div', { class: 'sk-card' }, h('h3', {}, 'Warnings'), ...warns.map((w) => h('div', { class: 'sk-prose' }, `⚠ ${str(w)}`))));
    const files = arr(d.files);
    if (files.length) {
      body.append(h('div', { class: 'sk-card' }, h('h3', {}, `Files (${files.length})`), ...files.map((f) =>
        h('button', { class: 'sk-file', type: 'button', title: `sha256 ${str(f.sha256)}`, 'aria-current': String(openFile === f.path), onclick: () => showFile(f.path) },
          h('span', { class: 'p' }, str(f.path)), h('span', { class: 'm' }, `${shortSha(f.sha256)} · ${bytes(f.size)}`)))));
    }
    if (openFile) return void body.append(h('div', { class: 'sk-meta' }, h('button', { class: 'sk-btn', type: 'button', onclick: () => { openFile = null; paintBody(); } }, '‹ SKILL.md'), h('span', {}, openFile)), fileBox);
    if (text === undefined || text === null) body.append(state('error', 'This skill has no text', 'The server answered without a content field.'));
    else body.append(...view(text));
    body.scrollTop = 0;
  }
  const fileBox = h('div', {});
  async function showFile(path) {
    const mine = ++token, name = cur.name;
    openFile = path; paintBody(); clear(fileBox).append(state('loading', 'Reading the file…'));
    try {
      const r = await api.get('file', { skill: name, path });
      if (mine !== token) return;
      clear(fileBox).append(...((r?.content ?? r?.text) === undefined ? [state('error', 'No text for this file', 'The server answered without a content field.')] : view(r.content ?? r.text)));
    } catch (e) { if (mine === token) clear(fileBox).append(state('error', 'Could not read this file', errText(e), () => showFile(path))); }
  }

  async function open(name, item) {
    const mine = ++token;
    entry = item ?? null; confirming = false; openFile = null; cur = null;
    clear(head).append(h('div', { class: 'sk-acts' }, back()), h('h2', {}, str(name)));
    clear(body).append(state('loading', 'Reading the skill…'));
    try {
      const d = await api.get('get', { skill: name });
      if (mine !== token) return;
      cur = { ...d, name: str(d?.name, name) };
      paintHead(); paintBody();
    } catch (e) { if (mine === token) clear(body).append(state('error', `Could not read ${name}`, errText(e), () => open(name, item))); }
  }
  empty();
  return { el, open, empty, get name() { return cur?.name ?? null; }, dispose: () => { token++; } };
}
