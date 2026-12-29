// Confirm / info modal. Resolves true (confirm) or false (cancel / Esc / scrim click).
import { esc } from '../core/dom.js';

export function modal({ title, body = '', confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, hideCancel = false }) {
  return new Promise((resolve) => {
    const root = document.getElementById('overlay-root') || document.body;
    const scrim = document.createElement('div');
    scrim.className = 'modal-scrim';
    scrim.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-title">${esc(title)}</div>
      <div class="modal-body">${body}</div>
      <div class="modal-actions">
        ${hideCancel ? '' : `<button type="button" class="btn" data-cancel>${esc(cancelLabel)}</button>`}
        <button type="button" class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" data-confirm>${esc(confirmLabel)}</button>
      </div>
    </div>`;
    let done = false;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(false);
      }
    };
    const close = (value) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      scrim.classList.remove('is-open');
      setTimeout(() => scrim.remove(), 180);
      resolve(value);
    };
    scrim.addEventListener('mousedown', (e) => {
      if (e.target === scrim) close(false);
    });
    scrim.querySelector('[data-cancel]')?.addEventListener('click', () => close(false));
    scrim.querySelector('[data-confirm]').addEventListener('click', () => close(true));
    document.addEventListener('keydown', onKey, true);
    root.append(scrim);
    requestAnimationFrame(() => {
      scrim.classList.add('is-open');
      const focusTarget = scrim.querySelector('[data-cancel]') || scrim.querySelector('[data-confirm]');
      focusTarget?.focus();
    });
  });
}
