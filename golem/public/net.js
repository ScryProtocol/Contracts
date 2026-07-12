// Wire + DOM utilities shared by every view.

export async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: {
      'x-golem': '1',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const err = new Error(data?.error ?? `request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// every named event the server can send
export const EVENTS = [
  'hello',
  'workshop.created', 'workshop.updated', 'workshop.deleted',
  'member.set', 'member.removed',
  'lane.created', 'lane.updated', 'lane.deleted',
  'slip.created', 'slip.updated', 'slip.moved', 'slip.deleted',
  'run.queued', 'run.started', 'run.finished', 'run.delta',
  'log.entry', 'artifact.added',
];

export function openFeed(onEvent) {
  const source = new EventSource('/api/events');
  for (const name of EVENTS) {
    source.addEventListener(name, e => {
      let data = null;
      try { data = JSON.parse(e.data); } catch { return; }
      onEvent(name, data);
    });
  }
  return source;
}

// h('div.slip.hue-2', {onclick}, child, …) — small, honest DOM building.
export function h(tag, attrs = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2), value);
    } else if (key === 'dataset') {
      Object.assign(el.dataset, value);
    } else if (key === 'style') {
      el.style.cssText = value;
    } else if (key in el && key !== 'list' && key !== 'form') {
      el[key] = value;
    } else {
      el.setAttribute(key, value);
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function timeAgo(ts) {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
