// Link guard: checks plain left-clicks on links that leave the current site, then opens the link or lets the service
// worker show the warning / blocked page. Fail-open: any error or timeout opens the link normally.
// It listens last (window, bubble phase) so a page that handles its own clicks keeps working.
(() => {
  const DEFAULTS = { linkGuard: true };
  let settings = { ...DEFAULTS };
  let settingsLoaded = false;

  try {
    chrome.storage.local.get({ pgSettings: DEFAULTS }, (data) => {
      settings = { ...DEFAULTS, ...(data && data.pgSettings ? data.pgSettings : {}) };
      settingsLoaded = true;
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.pgSettings) {
        settings = { ...DEFAULTS, ...(changes.pgSettings.newValue || {}) };
      }
    });
  } catch {
    /* extension context invalidated — leave guard inert */
  }

  const FAIL_OPEN_MS = 1800;

  window.addEventListener(
    'click',
    (event) => {
      if (!settingsLoaded || settings.linkGuard === false) return;
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
      if (!anchor) return;
      if (anchor.hasAttribute('download')) return;
      const target = (anchor.getAttribute('target') || '').toLowerCase();
      if (target && target !== '_self' && target !== '_blank') return; // named frames are left to the page

      let url;
      try {
        url = new URL(anchor.href, location.href);
      } catch {
        return;
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
      const rawHref = anchor.getAttribute('href') || '';
      if (rawHref.startsWith('#')) return;
      if (url.origin === location.origin) return; // already on this site
      const href = url.href;

      event.preventDefault();

      let proceeded = false;
      const go = () => {
        if (proceeded) return;
        proceeded = true;
        clearTimeout(timer);
        // The click still counts as user activation here, so the new tab is not blocked as a popup.
        if (target === '_blank') window.open(href, '_blank', 'noopener');
        else window.location.href = href;
      };
      const timer = setTimeout(go, FAIL_OPEN_MS); // fail-open if the worker never answers

      try {
        chrome.runtime.sendMessage({ type: 'CHECK_LINK', url: href }, (resp) => {
          if (proceeded) return;
          if (chrome.runtime.lastError || !resp || resp.ok === false) {
            go(); // API down / timeout → navigate normally
            return;
          }
          if (resp.handled) {
            // The service worker opened the warning / blocked page in a new tab; stay on this page.
            proceeded = true;
            clearTimeout(timer);
            return;
          }
          go();
        });
      } catch {
        go();
      }
    },
    false
  );

  // Page check (popup): list the links that leave this site, then outline the ones that were flagged.
  const outgoing = () =>
    [...document.querySelectorAll('a[href]')].filter((a) => /^https?:$/.test(a.protocol) && a.origin !== location.origin);
  try {
    chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
      if (msg && msg.type === 'COLLECT_LINKS') reply({ urls: [...new Set(outgoing().map((a) => a.href))] });
      if (msg && msg.type === 'MARK_LINKS') {
        const flagged = new Map(msg.flagged.map((f) => [f.url, f.reason]));
        for (const a of outgoing()) {
          if (!flagged.has(a.href)) continue;
          a.style.outline = '3px solid #ff5c45';
          a.style.outlineOffset = '2px';
          a.title = `PhishGuard: ${flagged.get(a.href)}`;
        }
        reply({ ok: true });
      }
    });
  } catch {
    /* extension context invalidated */
  }
})();
