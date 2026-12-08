// sk-list.mjs: the left column: the search box and the list of skills (or of search hits). The search is debounced 150 ms; an
// empty query lists everything by name. One row per skill: name, source chip, a warning mark, a description of two lines.
import { arr, chip, clear, h, plural, state, str } from './sk-ui.mjs';

export const DEBOUNCE_MS = 150;
export const byName = (a, b) => str(a.name).localeCompare(str(b.name));

/** model: { status: 'loading'|'error'|'ok', items: [{name, description, source, warnings, score?, matched?}], q, error } */
export function createList({ onQuery, onOpen, onRetry }) {
  let timer = null;
  const input = h('input', { type: 'search', placeholder: 'Search skills (name, description, body)…', 'aria-label': 'Search skills', autocomplete: 'off', spellcheck: 'false' });
  const sub = h('div', { class: 'sk-sub', 'aria-live': 'polite' });
  const body = h('div', { class: 'sk-scroll' });
  const el = h('section', { class: 'sk-colbox sk-listcol', 'aria-label': 'Skills' }, h('label', { class: 'sk-search' }, input), sub, body);
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => onQuery(input.value.trim()), DEBOUNCE_MS); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); onQuery(input.value.trim()); } });

  function row(it, openName) {
    const warns = arr(it.warnings);
    const tip = [it.score !== undefined ? `score ${it.score}` : '', arr(it.matched).length ? `matched: ${arr(it.matched).join(', ')}` : ''].filter(Boolean).join(' · ');
    return h('button', { class: 'sk-row', type: 'button', 'data-name': it.name, title: tip || null, 'aria-current': it.name === openName ? 'true' : null, onclick: () => onOpen(it.name) },
      h('div', { class: 'sk-top' }, h('span', { class: 'sk-name' }, str(it.name, '(no name)')),
        warns.length ? h('span', { class: 'sk-warn', title: warns.map(str).join('\n'), 'aria-label': `${plural(warns.length, 'warning')}: ${warns.map(str).join('; ')}` }, '⚠') : null,
        chip(str(it.source, 'unknown'), 'src')),
      h('div', { class: 'sk-desc' }, str(it.description) || '(no description)'));
  }

  function render(m, openName) {
    clear(body);
    sub.textContent = m.status === 'ok' ? (m.q ? `${plural(m.items.length, 'hit')} for “${m.q}”` : plural(m.items.length, 'skill')) : '';
    if (m.status === 'loading') return body.append(state('loading', 'Reading the skills…'));
    if (m.status === 'error') return body.append(state('error', m.q ? 'Search failed' : 'Could not read the skills', m.error, onRetry));
    if (!m.items.length) return body.append(state('empty', m.q ? `Nothing matches “${m.q}”` : 'No skills yet', m.q ? 'Try another word, in Thai or English.' : 'Add one with the Add skill button.'));
    body.append(...m.items.map((it) => row(it, openName)));
  }
  const mark = (name) => { for (const b of body.querySelectorAll('[data-name]')) b.setAttribute('aria-current', String(b.dataset.name === name)); };
  return { el, render, mark, input, dispose: () => clearTimeout(timer) };
}
