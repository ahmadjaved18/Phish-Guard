// App shell: rail, topbar, phase badge, theme button, API-down banner.
import { icon } from '../core/icons.js';
import { esc } from '../core/dom.js';
import { store } from '../core/store.js';
import { modeLabel } from '../core/format.js';
import { openPalette } from './palette.js';

const BRAND_MARK = `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" aria-hidden="true">
  <path d="M32 8l18 7.2V31c0 11.8-7.8 20.2-18 25-10.2-4.8-18-13.2-18-25V15.2L32 8z"/>
  <path d="M19 33h7l3.4-9.6 4.6 17.2 3.6-7.6H46" stroke="var(--text)" stroke-linecap="round"/>
</svg>`;

export function mountShell(appEl, views, { onToggleTheme } = {}) {
  const railItems = views
    .map(
      (v, i) =>
        `${v.group !== views[i - 1]?.group ? `<div class="rail-section">${esc(v.group)}</div>` : ''}<a class="rail-item" href="#/${v.id}" data-rail="${v.id}" title="${esc(v.title)}">${icon(v.icon, 17)}<span class="rail-label">${esc(v.label)}</span></a>`
    )
    .join('');

  appEl.innerHTML = `
    <a class="skip-link" href="#view">Skip to content</a>
    <div class="shell">
      <aside class="rail" aria-label="Sidebar">
        <a class="brand" href="#/" aria-label="PhishGuard home">
          <span class="brand-mark">${BRAND_MARK}</span>
          <span class="brand-text"><span class="brand-name">PhishGuard</span><span class="brand-sub">Signal Room</span></span>
        </a>
        <nav class="rail-nav" aria-label="Views">
          ${railItems}
        </nav>
        <div class="rail-foot">
          <div class="rail-status"><span class="dot" id="rail-dot"></span><span class="rail-status-text" id="rail-status">Connecting…</span></div>
          <div class="rail-foot-meta">Runs only on this computer</div>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <div class="topbar-title">
            <div class="topbar-heading">
              <h1 class="topbar-h" id="tb-title">Overview</h1>
              <span class="topbar-sub" id="tb-sub"></span>
            </div>
          </div>
          <div class="topbar-actions">
            <button class="phase-badge phase-monitor" id="phase-badge" type="button" title="Active deployment phase — open Settings">
              <span class="dot dot-info"></span><span id="phase-badge-text">—</span>
            </button>
            <button class="palette-trigger" id="palette-trigger" type="button" aria-label="Open command palette (Ctrl+K)">
              ${icon('search', 14)}<span class="palette-trigger-label">Search or scan…</span><kbd>Ctrl K</kbd>
            </button>
            <button class="icon-btn" id="theme-toggle" type="button" aria-label="Toggle light/dark theme" title="Toggle theme"></button>
          </div>
        </header>
        <div class="banner-wrap" id="api-banner" hidden>
          <div class="banner" role="alert">
            ${icon('alert', 15)}
            <span class="grow">PhishGuard service is unreachable on <span class="mono">127.0.0.1:8000</span>. Start it with <span class="mono">launcher.bat</span> or <span class="mono">./start.sh</span>, then retry.</span>
            <button class="btn btn-sm" id="api-retry" type="button">Retry</button>
          </div>
        </div>
        <main id="view" class="view" tabindex="-1"></main>
      </div>
    </div>`;

  // rail + topbar metadata on route change
  const applyRoute = (view) => {
    if (!view) return;
    document.getElementById('tb-title').textContent = view.title;
    document.getElementById('tb-sub').textContent = view.sub;
    document.querySelectorAll('.rail-item').forEach((a) => {
      const active = a.dataset.rail === view.id;
      a.classList.toggle('is-active', active);
      if (active) {
        a.setAttribute('aria-current', 'page');
        a.scrollIntoView({ block: 'nearest', inline: 'center' }); // the phone menu scrolls sideways
      }
      else a.removeAttribute('aria-current');
    });
  };
  window.addEventListener('pg:route', (e) => applyRoute(e.detail?.view));

  document.getElementById('palette-trigger').addEventListener('click', () => openPalette());
  document.getElementById('theme-toggle').addEventListener('click', () => onToggleTheme && onToggleTheme());
  document.getElementById('api-retry').addEventListener('click', () => window.location.reload());

  // phase badge
  const applySettings = (settings) => {
    const badge = document.getElementById('phase-badge');
    if (!badge) return;
    const mode = settings?.mode || 'monitor';
    badge.className = `phase-badge phase-${mode}`;
    const dotClass = mode === 'quarantine' ? 'dot-danger' : mode === 'warn' ? 'dot-warn' : 'dot-info';
    badge.innerHTML = `<span class="dot ${dotClass}"></span><span id="phase-badge-text"><span class="phase-word">Phase: </span>${esc(modeLabel(mode))}</span>`;
    badge.title = `Active phase: ${modeLabel(mode)} — open Settings to change`;
  };
  document.getElementById('phase-badge').addEventListener('click', () => {
    location.hash = '#/settings';
  });
  store.subscribe('settings', applySettings);
  if (store.get('settings')) applySettings(store.get('settings'));

  // connectivity state
  const applyDown = (down) => {
    const banner = document.getElementById('api-banner');
    const dot = document.getElementById('rail-dot');
    const label = document.getElementById('rail-status');
    if (banner) banner.hidden = !down;
    if (dot) dot.className = `dot ${down ? 'dot-danger' : 'dot-safe'}`;
    if (label) label.textContent = down ? 'Service offline' : 'Service online';
  };
  store.subscribe('apiDown', applyDown);
  store.subscribe('system', (sys) => {
    if (sys && !store.get('apiDown')) applyDown(false);
  });
  if (store.get('apiDown')) applyDown(true);

  return { applyRoute };
}
