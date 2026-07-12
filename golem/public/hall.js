// The hall: every bench you may work at, and open doors you may join.
import { api, h } from './net.js';
import { state, topbar, toast, sync } from './app.js';
import { wallOf, hash } from './board.js';

// three tiny lanes of tiny slips — the board, seen through its door
function miniBoard(card) {
  const seed = hash(card.id);
  return h('span.mini-board', { 'aria-hidden': 'true' },
    ...[0, 1, 2].map(c => {
      const n = Math.max(1, Math.min(4, Math.ceil(card.slips / 3) + (seed >> c) % 2));
      return h('span.mini-lane', {},
        ...Array.from({ length: n }, (_, i) =>
          h('span', { className: `mini-slip hue-${(seed + c * 7 + i * 3) % 5}` })));
    }));
}

function door(card, { joinable = false } = {}) {
  const enter = () => { location.hash = `#/w/${card.id}`; };
  return h('div', {
    className: `door ${wallOf(card.id)}`,
    tabIndex: joinable ? -1 : 0,
    role: joinable ? undefined : 'link',
    onclick: joinable ? undefined : enter,
    onkeydown: joinable ? undefined : e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); enter(); }
    },
  },
    h('div.door-band', {}, miniBoard(card), h('span.door-name', {}, card.name)),
    h('div.door-body', {},
      card.role && h('span', { className: `tag role-${card.role}` }, card.role),
      h('span.stamp', {}, `${card.members} ${card.members === 1 ? 'soul' : 'souls'} · ${card.slips} slips`),
      card.open && !card.role && h('span.tag', {}, 'open'),
      joinable && h('button.btn', {
        onclick: async e => {
          e.stopPropagation();
          try {
            await api('POST', `/api/workshops/${card.id}/join`);
            location.hash = `#/w/${card.id}`;
          } catch (err) { toast(err.message); }
        },
      }, 'join as artisan'),
    ),
  );
}

export function renderHall(root) {
  const { mine = [], open = [] } = state.hall ?? {};

  const nameInput = h('input.field', { placeholder: 'name a new workshop', maxLength: 40 });
  const createForm = h('form.hall-new', {
    onsubmit: async e => {
      e.preventDefault();
      const name = nameInput.value.trim();
      if (!name) return;
      try {
        const board = await api('POST', '/api/workshops', { name });
        location.hash = `#/w/${board.workshop.id}`;
      } catch (err) { toast(err.message); }
    },
  }, nameInput, h('button.btn.ember', { type: 'submit' }, 'raise it'));

  root.append(
    topbar([h('span.topbar-title', {}, 'the hall')]),
    h('main.hall', {},
      h('h2.stamp', {}, 'your benches'),
      mine.length
        ? h('div.hall-grid', {}, ...mine.map(c => door(c)))
        : h('p.hall-empty', {}, 'no bench yet — raise a workshop below and write the first slip.'),
      createForm,
      open.length ? h('h2.stamp', {}, 'open doors') : null,
      open.length ? h('div.hall-grid', {}, ...open.map(c => door(c, { joinable: true }))) : null,
    ),
  );
}
