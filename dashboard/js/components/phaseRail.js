// Posture rail: Monitor -> Warn -> Quarantine. Clicking a step asks for confirmation, then PUTs the mode.
import { esc } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { MODE_DESCRIPTIONS, MODE_LABELS } from '../core/format.js';
import { modal } from './modal.js';
import { toast } from './toast.js';

const ORDER = ['monitor', 'warn', 'quarantine'];

export function postureRailHTML(settings) {
  const active = settings?.mode || 'monitor';
  const activeIdx = Math.max(0, ORDER.indexOf(active));
  return `<div class="posture" role="group" aria-label="Deployment phase">${ORDER.map((mode, i) => {
    const isActive = i === activeIdx;
    const isPast = i < activeIdx;
    const tag = isActive ? 'Active now' : isPast ? 'Earlier phase' : 'Switch phase';
    return `<button type="button" class="posture-step${isActive ? ' is-active' : ''}${isPast ? ' is-past' : ''}" data-mode="${mode}" aria-pressed="${isActive}" title="${isActive ? 'Current phase' : `Switch to ${esc(MODE_LABELS[mode])}`}">
      <span class="posture-top"><span class="posture-num">0${i + 1}</span><span class="posture-name">${esc(MODE_LABELS[mode])}</span><span class="posture-tag">${tag}</span></span>
      <span class="posture-desc">${esc(MODE_DESCRIPTIONS[mode])}</span>
    </button>`;
  }).join('')}</div>`;
}

async function requestPhaseChange(mode, settings) {
  const label = MODE_LABELS[mode];
  const body = `<p>Switch the active phase to <strong>${esc(label)}</strong>?</p>
    <p class="mt-2">${esc(MODE_DESCRIPTIONS[mode])}</p>
    <p class="mt-2">The extension and API read the setting on every scan, so new decisions apply immediately. Existing events keep the mode they were scored under.</p>`;
  return modal({ title: `Switch to ${label} phase`, body, confirmLabel: `Switch to ${label}` });
}

// Mounts the rail into `container` and keeps it in sync with the store.
export function mountPhaseRail(container, settings, { onChanged } = {}) {
  let current = settings;
  const paint = () => {
    container.innerHTML = postureRailHTML(current);
  };
  paint();
  container.onclick = async (e) => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    const mode = btn.dataset.mode;
    if (!mode || mode === current.mode) return;
    const confirmed = await requestPhaseChange(mode, current);
    if (!confirmed) return;
    try {
      const next = await api.put('/api/settings', { mode });
      current = next;
      store.set('settings', next);
      paint();
      toast(`Active phase: ${MODE_LABELS[next.mode]}`, 'safe');
      if (typeof onChanged === 'function') onChanged(next);
    } catch (err) {
      toast(err.message || 'Could not change the phase', 'danger', 4500);
    }
  };
  return {
    update(next) {
      current = next;
      paint();
    },
  };
}
