// Hash router with mount/unmount lifecycle. Views return an optional cleanup fn.
import { escapeHtml } from './dom.js';
import { icon } from './icons.js';

let routes = [];
let currentCleanup = null;
let renderSeq = 0;

export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  return { path: pathPart.replace(/\/+$/, ''), query: new URLSearchParams(queryPart) };
}

export function navigate(path, { replace = false } = {}) {
  const clean = String(path).replace(/^#?\/?/, '');
  const target = `#/${clean}`;
  if (replace) {
    history.replaceState(null, '', target);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else if (location.hash !== target) {
    location.hash = target;
  }
}

// Update query params of the current hash without triggering a re-render (deep links).
export function replaceQuery(params) {
  const { path } = parseHash();
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  }
  const s = p.toString();
  history.replaceState(null, '', `#/${path}${s ? `?${s}` : ''}`);
}

function errorBox(err) {
  return `<div class="error-box" role="alert">
    <div class="eyebrow">Request failed</div>
    <div class="title">This view could not load</div>
    <div class="card-note">${escapeHtml(err && err.message ? err.message : String(err))}</div>
    <div class="mt-2"><button class="btn btn-sm" data-retry>${icon('refresh', 12)} Retry</button></div>
  </div>`;
}

async function render() {
  const { path, query } = parseHash();
  let def = routes.find((r) => r.id === path);
  if (!def) {
    def = routes[0];
    history.replaceState(null, '', `#/${def.id}`);
  }
  const token = ++renderSeq;
  if (typeof currentCleanup === 'function') {
    try {
      currentCleanup();
    } catch (err) {
      console.error('view cleanup failed', err);
    }
  }
  currentCleanup = null;

  document.title = `${def.title} — PhishGuard`;
  window.dispatchEvent(new CustomEvent('pg:route', { detail: { view: def } }));

  const root = document.getElementById('view');
  const holder = document.createElement('div');
  holder.className = 'view-inner';
  root.replaceChildren(holder);
  window.scrollTo(0, 0);

  try {
    const cleanup = await def.loader(holder, {
      query,
      meta: def,
      navigate,
      reload: () => render(),
    });
    if (token === renderSeq && typeof cleanup === 'function') currentCleanup = cleanup;
  } catch (err) {
    if (token !== renderSeq) return;
    console.error(err);
    holder.innerHTML = errorBox(err);
    holder.querySelector('[data-retry]')?.addEventListener('click', () => render());
  }
}

export function startRouter(viewDefs) {
  routes = viewDefs;
  window.addEventListener('hashchange', render);
  render();
}
