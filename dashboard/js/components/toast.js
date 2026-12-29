// Toasts: bottom-right confirmations and errors.
import { esc } from '../core/dom.js';
import { icon } from '../core/icons.js';

export function toast(message, kind = 'ok', ms = 3400) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast toast-${kind}`;
  node.setAttribute('role', kind === 'danger' ? 'alert' : 'status');
  const ic = kind === 'danger' ? 'alert' : kind === 'safe' ? 'check' : 'info';
  node.innerHTML = `${icon(ic, 14)}<span>${esc(message)}</span>`;
  root.append(node);
  const remove = () => {
    if (!node.isConnected) return;
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 180);
  };
  const timer = setTimeout(remove, ms);
  node.addEventListener('click', () => {
    clearTimeout(timer);
    remove();
  });
}
