// A yes-or-no question, in the app's own style. Returns a promise that resolves true only when they agree.

import { h } from './dom.js';
import { button } from './ui.js';

export function confirm(question, detail = '', yes = 'Delete') {
  return new Promise((resolve) => {
    const answer = (value) => { bg.remove(); document.removeEventListener('keydown', onKey); resolve(value); };
    const onKey = (e) => { if (e.key === 'Escape') answer(false); };
    const bg = h('div', { class: 'overlay-bg', onClick: (e) => e.target === bg && answer(false) },
      h('div', { class: 'dialog small', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': question },
        h('div', { class: 'dialog-body' }, h('h2', null, question), detail ? h('p', { class: 'muted' }, detail) : null,
          h('div', { class: 'dialog-foot' }, button({ label: 'Cancel', onClick: () => answer(false) }),
            button({ label: yes, variant: 'danger', onClick: () => answer(true) })))));
    document.addEventListener('keydown', onKey);
    document.body.append(bg);
    bg.querySelector('.btn.danger').focus();
  });
}
