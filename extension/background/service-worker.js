// PhishGuard service worker: all API calls, verdict cache, warning-page data, context menus, badge.
import { apiFetch } from '../lib/api.js';

const DEFAULT_SETTINGS = { apiBase: 'http://127.0.0.1:8000', linkGuard: true, gmailCheck: false };
const CACHE_TTL_MS = 60_000;
const cache = new Map();

async function getSettings() {
  const { pgSettings } = await chrome.storage.local.get({ pgSettings: DEFAULT_SETTINGS });
  return { ...DEFAULT_SETTINGS, ...(pgSettings || {}) };
}

function setBadge(online) {
  if (online) {
    chrome.action.setBadgeText({ text: '' }).catch(() => {});
    chrome.action.setTitle({ title: 'PhishGuard — scan link or email' }).catch(() => {});
  } else {
    chrome.action.setBadgeText({ text: 'off' }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ color: '#6B6F76' }).catch(() => {});
    chrome.action.setTitle({ title: 'PhishGuard — service offline (fail-open)' }).catch(() => {});
  }
}

// Store warning-page payload under a one-time token and open it in a new tab.
async function openWarningTab(payload) {
  const token = crypto.randomUUID();
  await chrome.storage.session.set({ [`pgw_${token}`]: { ...payload, createdAt: Date.now() } });
  await chrome.tabs.create({ url: chrome.runtime.getURL(`warning/warning.html?token=${encodeURIComponent(token)}`), active: true });
}

async function scoreUrlFresh(apiBase, url, source) {
  return apiFetch(apiBase, '/api/score/url', { method: 'POST', body: { url, source } });
}

async function handleCheckLink(msg, sender) {
  let settings = DEFAULT_SETTINGS;
  try {
    settings = await getSettings();
  } catch {
    /* fall back to defaults */
  }
  if (settings.linkGuard === false) return { ok: true, handled: false, action: 'deliver' };

  const url = String(msg.url || '');
  if (!/^https?:\/\//i.test(url)) return { ok: true, handled: false, action: 'deliver' };

  const hit = cache.get(url);
  let res;
  let cached = false;
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    // Only reuse a cached verdict if the active phase and both thresholds still match.
    try {
      const cur = await apiFetch(settings.apiBase, '/api/settings');
      if (cur.mode === hit.settings.mode && cur.threshold === hit.settings.threshold && cur.quarantine_threshold === hit.settings.quarantine_threshold) {
        res = hit.res;
        cached = true;
      }
    } catch (err) {
      if (err && err.offline) setBadge(false);
      return { ok: false, offline: !!(err && err.offline), error: (err && err.message) || 'Scan failed' };
    }
  }
  if (!cached) {
    try {
      res = await scoreUrlFresh(settings.apiBase, url, 'extension');
      setBadge(true);
      cache.set(url, {
        res,
        at: Date.now(),
        settings: { mode: res.mode, threshold: res.threshold, quarantine_threshold: res.quarantine_threshold },
      });
      if (cache.size > 150) cache.delete(cache.keys().next().value);
    } catch (err) {
      // fail-open: the content script navigates normally
      if (err && err.offline) setBadge(false);
      return { ok: false, offline: !!(err && err.offline), error: (err && err.message) || 'Scan failed' };
    }
  }

  if (res.action === 'warn' || res.action === 'quarantine') {
    const variant = res.action === 'quarantine' ? 'blocked' : 'warn';
    await openWarningTab({ kind: 'url', variant, url, res, cached });
    return { ok: true, handled: true, action: res.action, variant };
  }
  return { ok: true, handled: false, action: res.action, suggested_action: res.suggested_action, variant: 'result' };
}

async function handleScanUrl(msg) {
  const settings = await getSettings();
  try {
    const res = await apiFetch(settings.apiBase, '/api/score/url', { method: 'POST', body: { url: msg.url, source: msg.source || 'extension-popup' } });
    setBadge(true);
    return { ok: true, res };
  } catch (err) {
    if (err.offline) setBadge(false);
    return { ok: false, offline: !!err.offline, error: err.message };
  }
}

async function handleScanEmail(msg) {
  const settings = await getSettings();
  const body = { text: msg.text, source: msg.source || 'extension-popup' };
  if (msg.subject) body.subject = msg.subject;
  try {
    const res = await apiFetch(settings.apiBase, '/api/score/email', { method: 'POST', body });
    setBadge(true);
    return { ok: true, res };
  } catch (err) {
    if (err.offline) setBadge(false);
    return { ok: false, offline: !!err.offline, error: err.message };
  }
}

// Gmail banner: scored by the endpoint that stores nothing.
async function handlePeekEmail(msg) {
  const settings = await getSettings();
  if (!settings.gmailCheck) return { ok: false, error: 'Gmail check is off' };
  try {
    const body = { subject: msg.subject || null, text: msg.text, links: msg.links || [] };
    return { ok: true, res: await apiFetch(settings.apiBase, '/api/lab/email', { method: 'POST', body }) };
  } catch (err) {
    if (err.offline) setBadge(false);
    return { ok: false, offline: !!err.offline, error: err.message };
  }
}

// Page check from the popup: up to 60 links, scored by the endpoint that stores nothing.
async function handleCheckPage(msg) {
  const settings = await getSettings();
  try {
    const res = await apiFetch(settings.apiBase, '/api/lab/urls', { method: 'POST', body: { urls: msg.urls.slice(0, 60) }, timeout: 15000 });
    setBadge(true);
    return { ok: true, res };
  } catch (err) {
    if (err.offline) setBadge(false);
    return { ok: false, offline: !!err.offline, error: err.message };
  }
}

async function handleStatus() {
  const settings = await getSettings();
  try {
    const sys = await apiFetch(settings.apiBase, '/api/system');
    setBadge(true);
    return {
      ok: true,
      online: true,
      mode: sys.mode,
      threshold: sys.threshold,
      quarantine_threshold: sys.quarantine_threshold,
      w_text: sys.w_text,
      model_version: sys.model_version,
      counts: sys.counts,
      settings,
    };
  } catch (err) {
    if (err.offline) setBadge(false);
    return { ok: false, online: false, offline: !!err.offline, error: err.message, settings };
  }
}

async function handleReport(msg) {
  const settings = await getSettings();
  try {
    const res = await apiFetch(settings.apiBase, '/api/feedback', { method: 'POST', body: msg.payload });
    return { ok: true, ...res };
  } catch (err) {
    if (err.offline) setBadge(false);
    return { ok: false, offline: !!err.offline, error: err.message };
  }
}

async function handleTestConnection(msg) {
  const settings = await getSettings();
  const base = msg.apiBase || settings.apiBase;
  try {
    const sys = await apiFetch(base, '/api/system');
    setBadge(true);
    return { ok: true, mode: sys.mode, threshold: sys.threshold, quarantine_threshold: sys.quarantine_threshold, model_version: sys.model_version, counts: sys.counts, base };
  } catch (err) {
    if (err.offline) setBadge(false);
    return { ok: false, offline: !!err.offline, error: err.message };
  }
}

// Context menu: score a link / selected text and show the verdict in a warning-style result page.
async function openContextResult({ kind, url, text, subject }) {
  let settings = DEFAULT_SETTINGS;
  try {
    settings = await getSettings();
  } catch {
    /* defaults */
  }
  try {
    let res;
    if (kind === 'url') {
      res = await apiFetch(settings.apiBase, '/api/score/url', { method: 'POST', body: { url, source: 'extension' } });
    } else {
      // `subject` here is our own label ("Selected text from ..."), not the email's, so it must not be scored.
      res = await apiFetch(settings.apiBase, '/api/score/email', { method: 'POST', body: { text, source: 'extension' } });
    }
    setBadge(true);
    let variant = 'result';
    if (kind === 'url') {
      if (res.action === 'quarantine') variant = 'blocked';
      else if (res.action === 'warn') variant = 'warn';
    }
    await openWarningTab({ kind, variant, url, text: kind === 'email' ? text : undefined, subject, res, cached: false });
  } catch (err) {
    if (err && err.offline) setBadge(false);
    await openWarningTab({ kind, variant: 'error', url, offline: !!(err && err.offline), error: (err && err.message) || 'Scan failed' });
  }
}

const MENUS = [
  { id: 'pg-check-link', title: 'Check link with PhishGuard', contexts: ['link'] },
  { id: 'pg-check-text', title: 'Check selected text as email with PhishGuard', contexts: ['selection'] },
];

function registerMenus() {
  chrome.contextMenus.removeAll(() => {
    for (const m of MENUS) chrome.contextMenus.create(m, () => void chrome.runtime.lastError);
  });
}

chrome.runtime.onInstalled.addListener(() => {
  registerMenus();
  handleStatus().catch(() => {});
});
chrome.runtime.onStartup.addListener(() => {
  handleStatus().catch(() => {});
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'pg-check-link' && info.linkUrl) {
    openContextResult({ kind: 'url', url: info.linkUrl });
  } else if (info.menuItemId === 'pg-check-text' && info.selectionText) {
    const text = info.selectionText.trim();
    if (text.length >= 4) openContextResult({ kind: 'email', text, subject: `Selected text from ${tab && tab.title ? tab.title : 'page'}` });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg && msg.type) {
      case 'CHECK_LINK':
        return handleCheckLink(msg, sender);
      case 'SCAN_URL':
        return handleScanUrl(msg);
      case 'SCAN_EMAIL':
        return handleScanEmail(msg);
      case 'PEEK_EMAIL':
        return handlePeekEmail(msg);
      case 'CHECK_PAGE':
        return handleCheckPage(msg);
      case 'GET_STATUS':
        return handleStatus();
      case 'REPORT':
        return handleReport(msg);
      case 'TEST_CONNECTION':
        return handleTestConnection(msg);
      case 'OPEN_OPTIONS':
        chrome.runtime.openOptionsPage();
        return { ok: true };
      default:
        return { ok: false, error: 'unknown message' };
    }
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: (err && err.message) || String(err) }));
  return true; // keep the channel open for the async response
});
