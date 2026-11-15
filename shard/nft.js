// Finds and shows the NFTs in a basket.
//
// On a live network a token's name and picture come from its own contract:
// tokenURI points at a small JSON file, and that file points at an image. Both
// are written by whoever made the NFT, so nothing in them is trusted. Text is
// escaped before it reaches the page, pictures are only ever shown through an
// <img> (which cannot run scripts), and only https, IPFS, Arweave and inline
// data are followed. In the demo the pieces are drawn locally by demo-art.js.

import { Contract } from './vendor/ethers.min.js';
import { escapeHTML as esc } from './model.js';
import { demoPiece, demoCollection } from './demo-art.js';

/** Where pieces come from right now. app.js keeps this up to date. */
export const source = { demo: true, provider: null, chainId: 0 };

const NFT_ABI = ['function tokenURI(uint256) view returns (string)', 'function name() view returns (string)'];
const IPFS_GATEWAYS = ['https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/', 'https://gateway.pinata.cloud/ipfs/', 'https://4everland.io/ipfs/'];
const IMAGE_DATA = /^data:image\/(png|jpeg|gif|webp|avif|svg\+xml)[;,]/i;
const CID = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|baf[a-z2-7]{50,})(\/.*)?$/;
const MAX_JSON = 2_000_000; // characters; on-chain art can be large, but not this large
const MAX_INLINE = 3_000_000;

const pieces = new Map(); // key -> {state: 'loading' | 'ready' | 'missing', name, collection, description, images, traits}
const assets = new Map(); // key -> the asset, so a tile can be redrawn when its piece arrives
const collections = new Map(); // chain:address -> Promise of the collection's name
const arrived = new Set(); // pictures that have loaded once, so drawing them again does not show a placeholder first
const waiting = [];
let active = 0;
let changed = () => {};

const scope = () => (source.demo ? 'demo' : String(source.chainId));
/** The name a token is filed under: its network, contract and number. */
export const keyOf = asset => `${scope()}:${String(asset.address).toLowerCase()}:${asset.id}`;
const text = (value, limit) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, limit) : '');

/** A token ID short enough to read. Some are 78 digits long. */
export const tokenLabel = id => (String(id).length > 12 ? `#${String(id).slice(0, 6)}…${String(id).slice(-4)}` : `#${id}`);

/** Calls `listener(key)` whenever a piece finishes loading. */
export function onPiece(listener) {
  changed = listener;
}

// ---------------------------------------------------------------- addresses

function encodePath(path) {
  const [route, query] = path.split('?');
  const clean = route
    .split('/')
    .map(part => {
      try {
        return encodeURIComponent(decodeURIComponent(part));
      } catch {
        return encodeURIComponent(part);
      }
    })
    .join('/');
  return query === undefined ? clean : `${clean}?${query}`;
}

/** Every place worth trying for something an NFT points at, best first. Empty if it cannot be followed safely. */
export function locations(uri) {
  const value = String(uri ?? '').trim();
  if (!value) return [];
  if (/^data:/i.test(value)) return value.length <= MAX_INLINE ? [value] : [];
  const ipfs = value.match(/^ipfs:\/\/(?:ipfs\/)?(.+)$/i);
  if (ipfs) return IPFS_GATEWAYS.map(gateway => gateway + encodePath(ipfs[1]));
  if (CID.test(value)) return IPFS_GATEWAYS.map(gateway => gateway + encodePath(value));
  const arweave = value.match(/^ar:\/\/(.+)$/i);
  if (arweave) return [`https://arweave.net/${encodePath(arweave[1])}`];
  if (/^https:\/\//i.test(value)) {
    let url;
    try {
      url = new URL(value);
    } catch {
      return [];
    }
    // A link to one IPFS gateway can be read from any of them, which matters when the first has shut down.
    const pinned = url.pathname.match(/\/ipfs\/((?:Qm[1-9A-HJ-NP-Za-km-z]{44}|baf[a-z2-7]{50,}).*)$/);
    const others = pinned ? IPFS_GATEWAYS.map(gateway => gateway + pinned[1] + url.search).filter(other => other !== url.href) : [];
    return [url.href, ...others];
  }
  return [];
}

/** The places a picture can be loaded from. Inline data must be an image type a browser draws without running anything. */
function pictures(json) {
  for (const field of ['image', 'image_url', 'imageUrl', 'image_data']) {
    const value = typeof json[field] === 'string' ? json[field].trim() : '';
    if (!value) continue;
    if (/^<svg[\s>]/i.test(value)) return value.length <= MAX_INLINE ? [`data:image/svg+xml,${encodeURIComponent(value)}`] : [];
    const found = locations(value).filter(url => !/^data:/i.test(url) || IMAGE_DATA.test(url));
    if (found.length) return found;
  }
  return [];
}

// ----------------------------------------------------------------- metadata

function inlineJSON(uri) {
  const comma = uri.indexOf(',');
  if (comma < 0 || !/^data:application\/json/i.test(uri)) throw Error('Unsupported inline metadata.');
  const head = uri.slice(0, comma);
  const body = uri.slice(comma + 1);
  if (/;base64/i.test(head)) return new TextDecoder().decode(Uint8Array.from(atob(body), c => c.charCodeAt(0)));
  try {
    return decodeURIComponent(body);
  } catch {
    return body;
  }
}

async function readJSON(uri) {
  if (/^data:/i.test(uri)) return JSON.parse(inlineJSON(uri));
  let failure = Error('No readable metadata.');
  for (const url of locations(uri)) {
    try {
      const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12_000) });
      if (!response.ok) throw Error(`Metadata request failed (${response.status}).`);
      if (Number(response.headers.get('content-length')) > MAX_JSON) throw Error('Metadata is too large.');
      const body = await response.text();
      if (body.length > MAX_JSON) throw Error('Metadata is too large.');
      return JSON.parse(body);
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

/** The name an NFT contract gives itself, or '' if it has none. Asked once per contract. */
export function collectionName(address) {
  if (source.demo) return Promise.resolve(demoCollection(address));
  const key = `${scope()}:${String(address).toLowerCase()}`;
  if (!collections.has(key)) {
    const request = new Contract(address, NFT_ABI, source.provider).name().then(
      name => text(name, 60),
      () => {
        collections.delete(key); // a failed read is worth asking again later
        return '';
      },
    );
    collections.set(key, request);
  }
  return collections.get(key);
}

async function fetchPiece(asset) {
  const contract = new Contract(asset.address, NFT_ABI, source.provider);
  const [uri, collection] = await Promise.all([
    contract.tokenURI(asset.id).catch(error => {
      console.warn(`Token ${asset.id} could not be read:`, error);
      return null;
    }),
    collectionName(asset.address),
  ]);
  const empty = { state: 'missing', name: '', collection, description: '', images: [], traits: [] };
  if (uri === null) return empty;
  // Some contracts hand back one address for every token, with {id} standing in for the token's number.
  const filled = String(uri).replace(/\{id\}/g, BigInt(asset.id).toString(16).padStart(64, '0'));
  let json;
  try {
    json = await readJSON(filled);
  } catch (error) {
    console.warn(`Metadata for token ${asset.id} could not be read:`, error);
  }
  if (!json || typeof json !== 'object') return empty;
  const traits = (Array.isArray(json.attributes) ? json.attributes : [])
    .map(entry => [text(entry?.trait_type, 40), text(entry?.value, 60)])
    .filter(([, value]) => value)
    .slice(0, 12);
  return { state: 'ready', name: text(json.name, 120), collection, description: text(json.description, 600), images: pictures(json), traits };
}

function pump() {
  while (active < 4 && waiting.length) {
    const { key, asset, origin } = waiting.shift();
    active++;
    fetchPiece(asset)
      .catch(error => {
        console.warn(`Token ${asset.id} could not be read:`, error);
        return { state: 'missing', name: '', collection: '', description: '', images: [], traits: [] };
      })
      .then(piece => {
        active--;
        // A piece that was asked for on another network is dropped rather than shown here.
        if (origin === scope()) {
          pieces.set(key, piece);
          changed(key);
        } else pieces.delete(key);
        pump();
      });
  }
}

/**
 * What is known about a token right now. Asking for one that has not been
 * read yet starts reading it; `onPiece` hears about it when it arrives.
 * @param {{address: string, id: string}} asset
 */
export function piece(asset) {
  if (source.demo) return { ...demoPiece(asset), state: 'ready' };
  const key = keyOf(asset);
  const known = pieces.get(key);
  if (known) return known;
  const loading = { state: 'loading', name: '', collection: '', description: '', images: [], traits: [] };
  pieces.set(key, loading);
  if (source.provider) {
    waiting.push({ key, asset, origin: scope() });
    pump();
  } else pieces.delete(key);
  return loading;
}

/** What is already known about a token, without starting to read it. */
export const peek = asset => (source.demo ? demoPiece(asset) : pieces.get(keyOf(asset)));

/** Forgets tokens that could not be read, so a refresh tries them again. */
export function retryMissing() {
  for (const [key, known] of pieces) if (known.state === 'missing' || (known.state === 'ready' && !known.images.length)) pieces.delete(key);
}

/** The name to show for a token: its own, or its collection and number. */
export function pieceName(asset, known = piece(asset)) {
  return known.name || `${known.collection || 'NFT'} ${tokenLabel(asset.id)}`;
}

// ------------------------------------------------------------------ markup

/**
 * One picture of an NFT, filling whatever box it is put in.
 * While it loads, and when it has no picture, the box shows the token's number instead.
 * @param {{address: string, id: string}} asset
 * @param {object} [options]
 * @param {boolean} [options.eager] load at once; the default waits until the picture is near the screen
 */
export function art(asset, { eager = false } = {}) {
  const key = keyOf(asset);
  const known = piece(asset);
  assets.set(key, asset);
  const name = pieceName(asset, known);
  const [first, ...rest] = known.images;
  // The token's number sits under the picture until the picture has loaded, so a slow one is never just a gap.
  const here = first && (first.startsWith('data:') || arrived.has(first));
  const blank = `<span class="art-blank"><b>${esc(tokenLabel(asset.id))}</b>${first || known.state === 'loading' ? '' : '<small>No picture</small>'}</span>`;
  const image = first
    ? `<img src="${esc(first)}" alt="${esc(name)}"${eager ? '' : ' loading="lazy"'} referrerpolicy="no-referrer" draggable="false"${rest.length ? ` data-next="${esc(JSON.stringify(rest))}"` : ''}>`
    : '';
  return `<span class="art" data-nft="${esc(key)}" data-state="${first ? 'ready' : known.state}"${here ? ' data-here' : ''}${eager ? ' data-eager' : ''}>${here ? '' : blank}${image}</span>`;
}

document.addEventListener(
  'load',
  event => {
    const image = event.target;
    const tile = image instanceof HTMLImageElement && image.closest('[data-nft]');
    if (!tile) return;
    arrived.add(image.getAttribute('src'));
    tile.dataset.here = '';
    tile.querySelector('.art-blank')?.remove();
  },
  true,
);

/** Redraws every picture of one token that is on the page. */
export function redraw(key) {
  const asset = assets.get(key);
  if (!asset) return;
  document.querySelectorAll('[data-nft]').forEach(node => {
    if (node.dataset.nft === key) node.outerHTML = art(asset, { eager: 'eager' in node.dataset });
  });
}

// A picture that fails to load tries the next place it might be, then gives way to the token's number.
document.addEventListener(
  'error',
  event => {
    const image = event.target;
    const tile = image instanceof HTMLImageElement && image.closest('[data-nft]');
    if (!tile) return;
    let next = [];
    try {
      next = JSON.parse(image.dataset.next || '[]');
    } catch {}
    const known = pieces.get(tile.dataset.nft);
    if (next.length) {
      if (known) known.images = next;
      image.src = next[0];
      if (next.length > 1) image.dataset.next = JSON.stringify(next.slice(1));
      else delete image.dataset.next;
    } else if (known?.images.length) {
      known.images = [];
      changed(tile.dataset.nft);
    } else image.remove();
  },
  true,
);
