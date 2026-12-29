// Gmail banner (optional, off by default): scores the email you open and puts the verdict above it.
// The text goes only to the local PhishGuard service and is not stored. If Gmail changes its page, no banner appears.
(() => {
  const BODY = 'div.a3s'; // Gmail's message body
  const SUBJECT = 'h2.hP';
  const seen = new WeakSet();
  let on = false;
  let timer = null;

  function banner(body, res) {
    const danger = res.flagged;
    const host = document.createElement('div');
    host.setAttribute('data-phishguard', danger ? 'flagged' : 'clear');
    const root = host.attachShadow({ mode: 'closed' });
    const box = document.createElement('div');
    box.setAttribute('role', danger ? 'alert' : 'status');
    Object.assign(box.style, {
      font: '14px/1.45 system-ui, sans-serif', margin: '0 0 12px', padding: danger ? '12px 14px' : '6px 10px', borderRadius: '6px',
      color: danger ? '#5f1408' : '#2f4a3f', background: danger ? '#ffe9e4' : '#eef6f2', border: `1px solid ${danger ? '#e2644c' : '#b9d6c8'}`,
    });
    const title = document.createElement('strong');
    const percent = Math.round(res.risk * 100);
    title.textContent = danger ? `PhishGuard: this email looks like phishing (risk ${percent}%)` : `PhishGuard: no strong signs of phishing (risk ${percent}%)`;
    box.append(title);
    if (danger) {
      const list = document.createElement('ul');
      Object.assign(list.style, { margin: '6px 0 0', paddingLeft: '18px' });
      for (const reason of (res.reasons || []).slice(0, 3)) {
        const li = document.createElement('li');
        li.textContent = reason;
        list.append(li);
      }
      const advice = document.createElement('div');
      advice.style.marginTop = '6px';
      advice.textContent = 'Do not open its links or reply with personal details until you have checked with the sender another way.';
      box.append(list, advice);
    }
    root.append(box);
    body.before(host);
  }

  function check(body) {
    const text = (body.innerText || '').trim();
    if (!text) return; // still loading: a later change triggers another look
    seen.add(body);
    const links = [...body.querySelectorAll('a[href^="http"]')].map((a) => a.href).slice(0, 50);
    const subject = (document.querySelector(SUBJECT)?.textContent || '').trim().slice(0, 1000);
    try {
      chrome.runtime.sendMessage({ type: 'PEEK_EMAIL', subject, text: text.slice(0, 20000), links }, (resp) => {
        if (chrome.runtime.lastError || !resp || !resp.ok || !body.isConnected || !on) return;
        banner(body, resp.res);
      });
    } catch {
      /* extension was reloaded: this tab needs a refresh */
    }
  }

  const look = () => {
    if (!on) return;
    clearTimeout(timer);
    timer = setTimeout(() => document.querySelectorAll(BODY).forEach((b) => !seen.has(b) && check(b)), 250);
  };

  chrome.storage.local.get({ pgSettings: {} }, (data) => {
    on = data.pgSettings?.gmailCheck === true;
    look();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.pgSettings) return;
    on = changes.pgSettings.newValue?.gmailCheck === true;
    if (!on) document.querySelectorAll('[data-phishguard]').forEach((n) => n.remove());
    look();
  });
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
})();
