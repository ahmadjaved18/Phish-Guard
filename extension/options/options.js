// Options: API base URL, link-guard toggle, connection test. Stored in chrome.storage.local.pgSettings.
import { esc, fx, MODE_LABELS } from '../lib/ui.js';

const $ = (id) => document.getElementById(id);
const DEFAULT_SETTINGS = { apiBase: 'http://127.0.0.1:8000', linkGuard: true, gmailCheck: false };
const ALLOWED_ORIGINS = ['http://127.0.0.1:8000', 'http://localhost:8000'];

let current = { ...DEFAULT_SETTINGS };

function send(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve(resp || { ok: false, error: 'No response from service worker' });
      });
    } catch (err) {
      resolve({ ok: false, error: (err && err.message) || String(err) });
    }
  });
}

function setSaveNote(text, isError = false) {
  const el = $('save-note');
  el.hidden = !text;
  el.textContent = text;
  el.className = `save-note${isError ? ' is-error' : ''}`;
}

function showFieldError(message) {
  const el = $('api-error');
  el.hidden = !message;
  el.textContent = message || '';
  $('api-base').classList.toggle('is-invalid', !!message);
}

function normalizeBase(raw) {
  let value = String(raw || '').trim();
  if (!value) return { error: 'Enter the API base URL of your local service.' };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !/^https?:\/\//i.test(value)) return { error: 'Only http:// or https:// URLs are supported.' };
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  let u;
  try {
    u = new URL(value);
  } catch {
    return { error: 'Not a valid URL. Expected something like http://127.0.0.1:8000' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'Only http:// or https:// URLs are supported.' };
  if (u.search || u.hash) return { error: 'Remove the query string and fragment — use only the origin, e.g. http://127.0.0.1:8000' };
  const path = u.pathname.replace(/\/+$/, '');
  if (path) return { error: 'Use only the origin (scheme, host and port), without a path.' };
  return { base: `${u.protocol}//${u.host}` };
}

async function save() {
  const input = $('api-base');
  const { base, error } = normalizeBase(input.value);
  if (error) {
    showFieldError(error);
    setSaveNote('Not saved.', true);
    input.focus();
    return null;
  }
  showFieldError('');
  input.value = base;
  const next = { ...current, apiBase: base, linkGuard: !!$('link-guard').checked };
  await chrome.storage.local.set({ pgSettings: next });
  current = next;
  $('open-dashboard').href = `${base}/`;
  const allowed = ALLOWED_ORIGINS.includes(base);
  setSaveNote(allowed ? 'Saved.' : 'Saved — note: manifest host access covers only 127.0.0.1:8000 / localhost:8000.', !allowed);
  return base;
}

function renderTest(res) {
  const host = $('test-result');
  host.hidden = false;
  if (!res.ok) {
    host.innerHTML = `<div class="test-status c-danger"><span class="dot dot-danger"></span>Service offline</div>
      <p class="hint">${esc(res.error || 'Could not reach the service.')} — start it with <span class="mono">uvicorn service.main:app --host 127.0.0.1 --port 8000</span> and try again.</p>`;
    return;
  }
  const counts = res.counts || {};
  host.innerHTML = `<div class="test-status c-safe"><span class="dot dot-safe"></span>Connected to ${esc(res.base || '')}</div>
    <div class="test-grid">
      <div class="test-cell"><span class="k">Phase</span><span class="v">${esc(MODE_LABELS[res.mode] || res.mode || '—')}</span></div>
      <div class="test-cell"><span class="k">Threshold</span><span class="v">${fx(res.threshold, 2)} / ${fx(res.quarantine_threshold, 2)}</span></div>
      <div class="test-cell"><span class="k">Events</span><span class="v">${Number(counts.events ?? 0)}</span></div>
      <div class="test-cell"><span class="k">Model</span><span class="v">${esc(res.model_version || '—')}</span></div>
    </div>`;
}

async function testConnection() {
  const input = $('api-base');
  const { base, error } = normalizeBase(input.value);
  if (error) {
    showFieldError(error);
    input.focus();
    return;
  }
  showFieldError('');
  const btn = $('test-btn');
  btn.disabled = true;
  btn.textContent = 'Testing…';
  const res = await send({ type: 'TEST_CONNECTION', apiBase: base });
  btn.disabled = false;
  btn.textContent = 'Test connection';
  renderTest(res);
}

async function init() {
  const data = await chrome.storage.local.get({ pgSettings: DEFAULT_SETTINGS });
  current = { ...DEFAULT_SETTINGS, ...(data.pgSettings || {}) };
  $('api-base').value = current.apiBase;
  $('link-guard').checked = current.linkGuard !== false;
  $('gmail-check').checked = current.gmailCheck === true;
  $('open-dashboard').href = `${current.apiBase.replace(/\/+$/, '')}/`;
  $('version').textContent = `v${chrome.runtime.getManifest().version}`;
}

$('conn-form').addEventListener('submit', (e) => {
  e.preventDefault();
  save();
});
$('test-btn').addEventListener('click', testConnection);
$('api-base').addEventListener('input', () => {
  showFieldError('');
  setSaveNote('');
});
$('link-guard').addEventListener('change', async () => {
  const checked = $('link-guard').checked;
  $('guard-error').hidden = true;
  try {
    await chrome.storage.local.set({ pgSettings: { ...current, linkGuard: checked } });
    current = { ...current, linkGuard: checked };
    setSaveNote(checked ? 'Link guard on.' : 'Link guard off — links open without checks.');
  } catch (err) {
    $('guard-error').hidden = false;
    $('guard-error').textContent = 'Could not save setting.';
  }
});

$('gmail-check').addEventListener('change', async () => {
  const checked = $('gmail-check').checked;
  try {
    await chrome.storage.local.set({ pgSettings: { ...current, gmailCheck: checked } });
    current = { ...current, gmailCheck: checked };
    setSaveNote(checked ? 'Gmail check on. Reload Gmail to start.' : 'Gmail check off.');
  } catch {
    $('gmail-check').checked = !checked;
    setSaveNote('Could not save setting.', true);
  }
});

init();
