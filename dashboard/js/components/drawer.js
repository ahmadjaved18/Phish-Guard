// Right-hand detail drawer. One open at a time; Esc or scrim closes.
import { icon } from '../core/icons.js';

let state = null;

export function isDrawerOpen() {
  return !!state;
}

function fillBody(el, content) {
  if (content instanceof Node) el.replaceChildren(content);
  else el.innerHTML = content || '';
}

export function openDrawer({ kicker = '', title = '', body = '', footer = '', onClose = null }) {
  closeDrawer(true);
  const root = document.getElementById('overlay-root') || document.body;
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  const panel = document.createElement('aside');
  panel.className = 'drawer';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', title || 'Event details');
  panel.innerHTML = `<div class="drawer-head">
      <div class="grow"><div class="drawer-kicker" data-drawer-kicker></div><div class="drawer-title" data-drawer-title></div></div>
      <button type="button" class="icon-btn" data-drawer-close aria-label="Close details panel">${icon('x', 16)}</button>
    </div>
    <div class="drawer-body" data-drawer-body></div>
    <div class="drawer-foot" data-drawer-foot></div>`;
  const bodyEl = panel.querySelector('[data-drawer-body]');
  const footEl = panel.querySelector('[data-drawer-foot]');
  fillBody(bodyEl, body);
  fillBody(footEl, footer);
  if (!footer) footEl.remove();
  root.append(scrim, panel);

  const prevFocus = document.activeElement;
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeDrawer();
    }
  };
  document.addEventListener('keydown', onKey, true);
  state = { scrim, panel, onKey, onClose, prevFocus };
  scrim.addEventListener('click', () => closeDrawer());
  panel.querySelector('[data-drawer-close]').addEventListener('click', () => closeDrawer());
  requestAnimationFrame(() => {
    if (!state || state.panel !== panel) return;
    scrim.classList.add('is-open');
    panel.classList.add('is-open');
    panel.querySelector('[data-drawer-close]')?.focus({ preventScroll: true });
  });
  return panel;
}

// Update an open drawer in place (e.g. after a review) without re-animating.
export function setDrawerContent({ kicker, title, body, footer }) {
  if (!state) return;
  const panel = state.panel;
  const k = panel.querySelector('[data-drawer-kicker]');
  const t = panel.querySelector('[data-drawer-title]');
  const b = panel.querySelector('[data-drawer-body]');
  let f = panel.querySelector('[data-drawer-foot]');
  if (k && kicker !== undefined) k.innerHTML = kicker;
  if (t && title !== undefined) t.textContent = title;
  if (b && body !== undefined) fillBody(b, body);
  if (footer !== undefined) {
    if (!f) {
      f = document.createElement('div');
      f.className = 'drawer-foot';
      f.setAttribute('data-drawer-foot', '');
      panel.append(f);
    }
    fillBody(f, footer);
    if (!footer) f.remove();
  }
}

export function closeDrawer(silent = false) {
  if (!state) return;
  const s = state;
  state = null;
  document.removeEventListener('keydown', s.onKey, true);
  s.scrim.classList.remove('is-open');
  s.panel.classList.remove('is-open');
  setTimeout(() => {
    s.scrim.remove();
    s.panel.remove();
  }, 230);
  if (s.prevFocus && s.prevFocus.isConnected && typeof s.prevFocus.focus === 'function') {
    try {
      s.prevFocus.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
  }
  if (!silent && typeof s.onClose === 'function') s.onClose();
}
