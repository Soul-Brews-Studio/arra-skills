// sk-form.mjs: the Add skill form: name, description, body. POST add; on `{ ok }` the page refreshes and opens the new skill,
// on `{ error }` the server's text is shown above the buttons and the form keeps what was typed.
import { clear, errText, h, str } from './sk-ui.mjs';

export function createForm(api, { onDone, onCancel, onBack }) {
  const name = h('input', { type: 'text', required: true, placeholder: 'my-skill', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Skill name' });
  const desc = h('input', { type: 'text', required: true, placeholder: 'One line: what it does and when to use it', autocomplete: 'off', 'aria-label': 'Skill description' });
  const text = h('textarea', { required: true, spellcheck: 'false', placeholder: '# my-skill\n\nSteps the agent follows…', 'aria-label': 'SKILL.md body' });
  const msg = h('div', { 'aria-live': 'polite' });
  const save = h('button', { class: 'sk-btn pri', type: 'submit' }, 'Add skill');
  const form = h('form', { class: 'sk-form', novalidate: true },
    h('label', {}, 'Name', name), h('label', {}, 'Description', desc), h('label', {}, 'Body (SKILL.md)', text), msg,
    h('div', { class: 'sk-acts' }, save, h('button', { class: 'sk-btn', type: 'button', onclick: () => onCancel() }, 'Cancel')));
  const head = h('header', { class: 'sk-rhead' }, h('div', { class: 'sk-acts' }, h('button', { class: 'sk-btn sk-back', type: 'button', onclick: () => onBack() }, '‹ Back')),
    h('h2', {}, 'Add a skill'), h('div', { class: 'sk-meta' }, 'Saved to the plugin’s own store; the sources you registered are never written.'));
  const el = h('section', { class: 'sk-colbox sk-readcol', 'aria-label': 'Add a skill' }, head, h('div', { class: 'sk-scroll' }, form));

  const fail = (t) => { clear(msg).append(h('p', { class: 'sk-err', role: 'alert' }, t)); };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = { name: name.value.trim(), description: desc.value.trim(), body: text.value };
    if (!payload.name || !payload.description || !payload.body.trim()) return fail('Name, description and body are all required.');
    save.disabled = true; save.textContent = 'Adding…'; clear(msg);
    try {
      const r = await api.post('add', payload);
      if (r?.ok === false || !r) throw new Error(errText(r?.error ?? 'the server did not confirm the add'));
      const added = str(r.added ?? r.name, payload.name);
      form.reset();
      await onDone(added, r);
    } catch (err) { fail(errText(err)); } finally { save.disabled = false; save.textContent = 'Add skill'; }
  });
  return { el, focus: () => name.focus(), reset: () => { clear(msg); } };
}
