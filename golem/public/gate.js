// The door: sign in or carve a new name.
import { api, h } from './net.js';
import { onAuthed, wordmark } from './app.js';

let mode = 'login';

export function renderGate(root) {
  const error = h('div.error-line', { role: 'alert' });
  const name = h('input.field', {
    placeholder: 'your name', autocomplete: 'username', maxLength: 24, required: true,
  });
  const pass = h('input.field', {
    placeholder: mode === 'signup' ? 'a passphrase (8+ characters)' : 'your passphrase',
    type: 'password',
    autocomplete: mode === 'signup' ? 'new-password' : 'current-password',
    required: true,
  });
  const submit = h('button.btn.ember', { type: 'submit' },
    mode === 'signup' ? 'carve your name' : 'step inside');

  const form = h('form', {
    onsubmit: async e => {
      e.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      try {
        const out = await api('POST', `/api/${mode}`, { name: name.value.trim(), pass: pass.value });
        await onAuthed(out.user);
      } catch (err) {
        error.textContent = err.message;
        submit.disabled = false;
      }
    },
  }, name, pass, error, submit);

  const flip = h('div.gate-flip', {},
    mode === 'signup' ? 'already on the wall? ' : 'new to the workshop? ',
    h('button', {
      type: 'button',
      onclick: () => { mode = mode === 'signup' ? 'login' : 'signup'; renderGate(root); },
    }, mode === 'signup' ? 'step inside' : 'carve your name'),
  );

  root.replaceChildren(h('div.gate', {},
    h('div.gate-stack', {},
      h('div.gate-note.peek-a', { 'aria-hidden': 'true' }),
      h('div.gate-note.peek-b', { 'aria-hidden': 'true' }),
      h('div.gate-card', {},
        h('span.gate-tape', { 'aria-hidden': 'true' }),
        wordmark(),
        h('p.gate-tagline', {}, 'write it a note. it does the work.'),
        form,
        flip,
      ),
    ),
  ));
  name.focus();
}
