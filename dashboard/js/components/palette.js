// Command palette (Ctrl+K / Cmd+K): jump to views, search events, quick-scan URLs or email text.
import { api } from '../core/api.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/dom.js';
import { navigate } from '../core/router.js';
import { toast } from './toast.js';

let viewDefs = [];
let scrim = null;
let inputEl = null;
let listEl = null;
let activeIdx = 0;
let items = [];

function short(s, n = 44) {
  const str = String(s).replace(/\s+/g, ' ').trim();
  return str.length > n ? `${str.slice(0, n - 1)}…` : str;
}

export function initPalette(views) {
  viewDefs = views;
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (scrim) closePalette();
      else openPalette();
    }
  });
}

async function quickScore(kind, payload) {
  toast(kind === 'url' ? 'Scoring link…' : 'Scoring email…', 'ok', 1200);
  try {
    const res = await api.post(kind === 'url' ? '/api/score/url' : '/api/score/email', { ...payload, source: 'dashboard-scan' });
    navigate(`quarantine?event=${res.event_id}`);
  } catch (err) {
    toast(err.message || 'Scan failed', 'danger', 4500);
  }
}

function buildItems() {
  const q = inputEl.value.trim();
  const ql = q.toLowerCase();
  const out = [];

  const matchedViews = viewDefs.filter(
    (v) => !ql || v.label.toLowerCase().includes(ql) || v.title.toLowerCase().includes(ql) || v.sub.toLowerCase().includes(ql) || v.num === ql
  );
  matchedViews.forEach((v) =>
    out.push({ section: 'Go to', icon: v.icon || 'chevron-right', label: `${v.num} · ${v.title}`, hint: v.label, run: () => navigate(v.id) })
  );

  if (q) {
    const isUrl = /^https?:\/\/\S+$/i.test(q);
    if (isUrl) {
      out.push({ section: 'Scan now', icon: 'link', label: `Score URL: ${short(q, 52)}`, hint: 'url model', run: () => quickScore('url', { url: q }) });
      out.push({ section: 'Scan now', icon: 'zap', label: 'Open URL in Scan playground', hint: 'scan', run: () => navigate(`scan?url=${encodeURIComponent(q)}`) });
    } else if (q.length >= 6) {
      out.push({ section: 'Scan now', icon: 'mail', label: `Score as email: ${short(q, 46)}`, hint: 'fused model', run: () => quickScore('email', { text: q }) });
      out.push({ section: 'Scan now', icon: 'zap', label: 'Open text in Scan playground', hint: 'scan', run: () => navigate(`scan?text=${encodeURIComponent(q)}`) });
    }
    out.push({ section: 'Search', icon: 'search', label: `Search events for “${short(q, 40)}”`, hint: 'quarantine', run: () => navigate(`quarantine?q=${encodeURIComponent(q)}`) });
  }

  const actions = [
    { icon: 'sun', label: 'Toggle theme (Obsidian / Paper)', hint: 'theme', run: () => window.dispatchEvent(new CustomEvent('pg:toggle-theme')) },
    { icon: 'sliders', label: 'Open Controls · phases & thresholds', hint: '08', run: () => navigate('settings') },
    { icon: 'download', label: 'Export verified feedback CSV', hint: 'csv', run: () => { window.location.href = api.exportCsvUrl; } },
  ];
  actions.filter((a) => !ql || a.label.toLowerCase().includes(ql)).forEach((a) => out.push({ section: 'Actions', ...a }));
  return out;
}

function renderList() {
  activeIdx = Math.max(0, Math.min(activeIdx, items.length - 1));
  let lastSection = null;
  const html = items
    .map((it, i) => {
      let head = '';
      if (it.section !== lastSection) {
        head = `<div class="palette-section">${esc(it.section)}</div>`;
        lastSection = it.section;
      }
      return `${head}<button type="button" class="palette-item${i === activeIdx ? ' is-active' : ''}" role="option" aria-selected="${i === activeIdx}" data-idx="${i}">${icon(it.icon || 'chevron-right', 14)}<span class="p-label">${esc(it.label)}</span><span class="p-hint">${esc(it.hint || '')}</span></button>`;
    })
    .join('');
  listEl.innerHTML = html || '<div class="palette-empty">No matches. Paste a URL starting with http:// or email text to score it.</div>';
  listEl.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
}

function refresh() {
  items = buildItems();
  activeIdx = 0;
  renderList();
}

function runItem(i) {
  const item = items[i];
  if (!item) return;
  closePalette();
  setTimeout(() => item.run(), 0);
}

export function openPalette() {
  if (scrim) {
    inputEl?.focus();
    return;
  }
  scrim = document.createElement('div');
  scrim.className = 'palette-scrim';
  scrim.innerHTML = `<div class="palette-box" role="dialog" aria-modal="true" aria-label="Command palette">
    <div class="palette-input-row">${icon('search', 16)}
      <input class="palette-input" id="palette-input" type="text" placeholder="Jump to a view, search events, or paste a URL / email text…" autocomplete="off" spellcheck="false" aria-label="Command palette input"/>
      <kbd>Esc</kbd>
    </div>
    <div class="palette-list" id="palette-list" role="listbox"></div>
    <div class="palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> navigate</span><span><kbd>Enter</kbd> run</span><span><kbd>Ctrl K</kbd> toggle</span><span>only clicked/scanned content is sent — to localhost</span></div>
  </div>`;
  (document.getElementById('overlay-root') || document.body).append(scrim);
  inputEl = scrim.querySelector('#palette-input');
  listEl = scrim.querySelector('#palette-list');

  inputEl.addEventListener('input', refresh);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePalette();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeIdx = (activeIdx + 1) % Math.max(1, items.length);
      renderList();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIdx = (activeIdx - 1 + Math.max(1, items.length)) % Math.max(1, items.length);
      renderList();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(activeIdx);
    }
  });
  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-idx]');
    if (btn) runItem(Number(btn.dataset.idx));
  });
  scrim.addEventListener('mousedown', (e) => {
    if (e.target === scrim) closePalette();
  });
  refresh();
  requestAnimationFrame(() => {
    if (!scrim) return;
    scrim.classList.add('is-open');
    inputEl?.focus();
  });
}

export function closePalette() {
  if (!scrim) return;
  const node = scrim;
  scrim = null;
  node.classList.remove('is-open');
  setTimeout(() => node.remove(), 160);
}
