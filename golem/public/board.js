// The bench: lanes of paper slips, the drag hand, the crew drawer.
import { api, h } from './net.js';
import { state, topbar, toast, sync, render } from './app.js';
import { thread } from './thread.js';

const RANK = { visitor: 0, artisan: 1, foreman: 2 };
const myRank = () => state.board.you.isKeeper ? 2 : (RANK[state.board.you.role] ?? -1);
const canWork = () => myRank() >= 1;
const isForeman = () => myRank() >= 2;

function tilt(id) {
  let n = 0;
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) | 0;
  return [-1.2, -0.6, 0, 0.6, 1.2][Math.abs(n) % 5];
}

async function act(promise) {
  try { await promise; } catch (err) { toast(err.message); sync(); }
}

// ---------- slips ----------

function stateBits(slip) {
  const bits = [];
  if (slip.runState === 'firing') bits.push(h('span.slip-state.firing', {}, 'firing…'));
  else if (slip.runState === 'queued') bits.push(h('span.slip-state.queued', {}, 'queued'));
  else {
    if (slip.runState === 'cooled') bits.push(h('span.slip-state.cooled', {}, '✓ cooled'));
    if (slip.runState === 'cracked') bits.push(h('span.slip-state.cracked', {}, '✕ cracked'));
    if (canWork()) {
      bits.push(h('button.slip-feed', {
        onclick: e => {
          e.stopPropagation();
          act(api('POST', `/api/slips/${slip.id}/fire`));
        },
      }, slip.runState === 'idle' ? 'feed the golem' : 'fire again'));
    }
  }
  return bits;
}

function slipCard(slip) {
  const classes = ['slip', `hue-${slip.hue}`];
  if (slip.runState === 'firing') classes.push('firing');
  if (slip.runState === 'queued') classes.push('queued');
  const card = h('article', {
    className: classes.join(' '),
    dataset: { id: slip.id, lane: slip.laneId },
    style: `--tilt:${tilt(slip.id)}deg`,
    tabIndex: 0,
    'aria-label': `slip: ${slip.text.slice(0, 60)}`,
    onkeydown: e => { if (e.key === 'Enter') thread.open(slip.id); },
  },
    h('div.slip-text', {}, slip.text),
    h('div.slip-foot', {},
      h('span.slip-author', {}, slip.authorName ?? '—'),
      slip.artifacts.length ? h('span.slip-files', {}, `${slip.artifacts.length} file${slip.artifacts.length > 1 ? 's' : ''}`) : null,
      h('span.spacer'),
      ...stateBits(slip),
    ),
  );
  attachPointer(card, slip);
  return card;
}

// drag to move (artisan+), or click to open the firing log
function attachPointer(card, slip) {
  card.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('button, a, textarea, input, [contenteditable="true"]')) return;
    e.preventDefault();
    try { card.setPointerCapture(e.pointerId); } catch { /* stale pointer — drag still works via bubbling */ }
    const start = { x: e.clientX, y: e.clientY };
    let ghost = null;
    const marker = h('div.drop-marker');
    let target = null; // {laneId, index}

    const indexAt = (container) => {
      let i = 0;
      for (const child of container.children) {
        if (child === marker) return i;
        if (child.classList?.contains('slip') && !child.classList.contains('dragging')) i++;
      }
      return i;
    };

    const onMove = ev => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
        if (!canWork()) return;
        ghost = card.cloneNode(true);
        ghost.classList.add('drag-ghost');
        ghost.style.width = `${card.offsetWidth}px`;
        document.body.append(ghost);
        card.classList.add('dragging');
      }
      ghost.style.left = `${ev.clientX - 24}px`;
      ghost.style.top = `${ev.clientY - 18}px`;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const overSlip = under?.closest('.slip:not(.dragging):not(.drag-ghost)');
      const laneEl = under?.closest('.lane[data-id]');
      marker.remove();
      target = null;
      if (overSlip?.dataset.id) {
        const rect = overSlip.getBoundingClientRect();
        const before = ev.clientY < rect.top + rect.height / 2;
        overSlip.parentNode.insertBefore(marker, before ? overSlip : overSlip.nextSibling);
        target = { laneId: overSlip.dataset.lane, index: indexAt(overSlip.parentNode) };
      } else if (laneEl) {
        const container = laneEl.querySelector('.lane-slips');
        container.append(marker);
        target = { laneId: laneEl.dataset.id, index: indexAt(container) };
      }
    };

    const cleanup = () => {
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerup', onUp);
      card.removeEventListener('pointercancel', cleanup);
      card.classList.remove('dragging');
      ghost?.remove();
      marker.remove();
    };

    const onUp = () => {
      const dragged = !!ghost;
      cleanup();
      if (!dragged) { thread.open(slip.id); return; }
      if (!target) return;
      // optimistic: splice locally, then tell the server
      const lanes = state.board.lanes;
      const from = lanes.find(l => l.id === slip.laneId);
      const to = lanes.find(l => l.id === target.laneId);
      if (!from || !to) return;
      const at = from.slips.findIndex(s => s.id === slip.id);
      if (at !== -1) from.slips.splice(at, 1);
      to.slips.splice(Math.min(target.index, to.slips.length), 0, slip);
      slip.laneId = to.id;
      render();
      act(api('PATCH', `/api/slips/${slip.id}`, { laneId: target.laneId, index: target.index }));
    };

    card.addEventListener('pointermove', onMove);
    card.addEventListener('pointerup', onUp);
    card.addEventListener('pointercancel', cleanup);
  });
}

// ---------- lanes ----------

function composer(lane) {
  let hue = lane.slips.length % 5;
  const dots = h('div.hues', {}, ...[0, 1, 2, 3, 4].map(i =>
    h('button', {
      className: `hue-dot hue-${i}${i === hue ? ' picked' : ''}`,
      'aria-label': `paper ${i + 1}`,
      onclick: e => {
        hue = i;
        dots.querySelectorAll('.hue-dot').forEach((d, j) => d.classList.toggle('picked', j === i));
        e.preventDefault();
      },
    })));
  const text = h('textarea', {
    placeholder: 'what needs doing?',
    maxLength: 2000,
    rows: 3,
    onkeydown: e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
      if (e.key === 'Escape') { state.composerLane = null; render(); }
    },
  });
  const submit = async () => {
    const value = text.value.trim();
    if (!value) return;
    try {
      await api('POST', `/api/workshops/${state.board.workshop.id}/slips`, { laneId: lane.id, text: value, hue });
      state.composerLane = null;
    } catch (err) { toast(err.message); }
  };
  const el = h('div.composer', {},
    text,
    h('div.composer-row', {},
      dots,
      h('button.btn.ghost', { onclick: () => { state.composerLane = null; render(); } }, 'drop it'),
      h('button.btn.ember', { onclick: submit }, 'pin it'),
    ),
  );
  queueMicrotask(() => text.focus());
  return el;
}

function laneColumn(lane) {
  const title = h('span.stamp.lane-title', {}, lane.title);
  if (isForeman()) {
    title.title = 'double-click to rename';
    title.addEventListener('dblclick', () => {
      title.contentEditable = 'true';
      title.focus();
      document.getSelection()?.selectAllChildren(title);
      const finish = save => {
        title.contentEditable = 'false';
        const value = title.textContent.trim();
        if (save && value && value !== lane.title) {
          act(api('PATCH', `/api/lanes/${lane.id}`, { title: value }));
        } else title.textContent = lane.title;
      };
      title.addEventListener('blur', () => finish(true), { once: true });
      title.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); title.blur(); }
        if (e.key === 'Escape') { e.preventDefault(); finish(false); title.blur(); }
      });
    });
  }

  return h('section.lane', { dataset: { id: lane.id } },
    h('div.lane-head', {},
      title,
      h('span.lane-count', {}, String(lane.slips.length)),
      isForeman() && h('button.lane-x', {
        'aria-label': `remove lane ${lane.title}`,
        onclick: () => {
          if (confirm(`Tear down "${lane.title}"? Its slips go with it.`)) {
            act(api('DELETE', `/api/lanes/${lane.id}`));
          }
        },
      }, '✕'),
    ),
    h('div.lane-slips', {},
      ...lane.slips.map(slipCard),
      !lane.slips.length && state.composerLane !== lane.id
        ? h('div.empty-note', {}, 'the shelf is bare') : null,
    ),
    state.composerLane === lane.id
      ? composer(lane)
      : (canWork() ? h('button.btn.ghost.lane-add', {
          onclick: () => { state.composerLane = lane.id; render(); },
        }, '+ slip') : null),
  );
}

function newLaneColumn() {
  const input = h('input.field', { placeholder: 'new lane', maxLength: 30 });
  return h('div.lane-new', {},
    h('form', {
      onsubmit: e => {
        e.preventDefault();
        const title = input.value.trim();
        if (!title) return;
        act(api('POST', `/api/workshops/${state.board.workshop.id}/lanes`, { title }));
        input.value = '';
      },
    }, input),
  );
}

// ---------- crew drawer ----------

function drawer() {
  const board = state.board;
  const wid = board.workshop.id;
  const invite = h('input.field', { placeholder: 'name someone', maxLength: 24 });
  const inviteRole = h('select', {},
    h('option', { value: 'artisan' }, 'artisan'),
    h('option', { value: 'visitor' }, 'visitor'),
    h('option', { value: 'foreman' }, 'foreman'),
  );

  return h('aside.drawer', {},
    h('div.drawer-section', {},
      h('h3.stamp', {}, 'the crew'),
      ...board.members.map(m => h('div.member-row', {},
        h('span.member-name', {}, m.name),
        isForeman() && m.userId !== state.me.id
          ? h('select', {
              value: m.role,
              onchange: e => act(api('PUT', `/api/workshops/${wid}/members/${encodeURIComponent(m.name)}`, { role: e.target.value })),
            },
              ...['foreman', 'artisan', 'visitor'].map(r =>
                h('option', { value: r, selected: r === m.role }, r)),
            )
          : h('span', { className: `tag role-${m.role}` }, m.role),
        isForeman() && m.userId !== state.me.id && h('button.btn.ghost.danger', {
          'aria-label': `remove ${m.name}`,
          onclick: () => {
            if (confirm(`Send ${m.name} home?`)) {
              act(api('DELETE', `/api/workshops/${wid}/members/${encodeURIComponent(m.name)}`));
            }
          },
        }, '✕'),
      )),
      isForeman() && h('form.drawer-row', {
        onsubmit: e => {
          e.preventDefault();
          const name = invite.value.trim();
          if (!name) return;
          act(api('PUT', `/api/workshops/${wid}/members/${encodeURIComponent(name)}`, { role: inviteRole.value }));
          invite.value = '';
        },
      }, invite, inviteRole, h('button.btn', { type: 'submit' }, 'invite')),
    ),
    isForeman() && h('div.drawer-section', {},
      h('h3.stamp', {}, 'the bench'),
      h('div.drawer-row', {},
        h('input.field', {
          value: board.workshop.name, maxLength: 40, id: 'bench-name',
          onkeydown: e => { if (e.key === 'Enter') e.target.blur(); },
          onblur: e => {
            const name = e.target.value.trim();
            if (name && name !== board.workshop.name) act(api('PATCH', `/api/workshops/${wid}`, { name }));
          },
        }),
      ),
      h('label.switch-row', {},
        h('input', {
          type: 'checkbox', checked: board.workshop.open,
          onchange: e => act(api('PATCH', `/api/workshops/${wid}`, { open: e.target.checked })),
        }),
        'open door — anyone may join as artisan',
      ),
      h('button.btn.danger', {
        onclick: () => {
          if (confirm(`Burn down "${board.workshop.name}"? Every lane, slip and log goes with it.`)) {
            act(api('DELETE', `/api/workshops/${wid}`).then(() => { location.hash = '#/'; }));
          }
        },
      }, 'burn it down'),
    ),
  );
}

// ---------- the board ----------

export function renderBoard(root) {
  const board = state.board;
  const inKiln = board.lanes.flatMap(l => l.slips)
    .filter(s => s.runState === 'firing' || s.runState === 'queued').length;

  root.append(
    topbar(
      [h('span.topbar-title', {}, board.workshop.name)],
      [
        inKiln ? h('span.kiln-count.stamp', {}, h('span.dot'), `kiln · ${inKiln}`) : null,
        h('button.btn.ghost', {
          onclick: () => { state.drawerOpen = !state.drawerOpen; render(); },
          'aria-expanded': String(state.drawerOpen),
        }, `crew · ${board.members.length}`),
      ],
    ),
    h('main.board', {},
      h('div.lanes', {},
        ...board.lanes.map(laneColumn),
        isForeman() ? newLaneColumn() : null,
      ),
    ),
    state.drawerOpen ? drawer() : null,
  );
}
