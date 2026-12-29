// PhishGuard Signal Room — boot, theme, router, boot prefetch.
import { mountShell } from './components/shell.js';
import { initPalette } from './components/palette.js';
import { startRouter } from './core/router.js';
import { store } from './core/store.js';
import { api } from './core/api.js';
import { icon } from './core/icons.js';
import { overviewView } from './views/overview.js';
import { quarantineView } from './views/quarantine.js';
import { threatsView } from './views/threats.js';
import { feedbackView } from './views/feedback.js';
import { modelView } from './views/model.js';
import { scanView } from './views/scan.js';
import { labView } from './views/lab.js';
import { challengeView } from './views/challenge.js';
import { settingsView } from './views/settings.js';

const VIEWS = [
  { id: '', group: 'Start', label: 'Overview', title: 'Overview', sub: 'What PhishGuard has seen', icon: 'pulse', loader: overviewView },
  { id: 'scan', group: 'Start', label: 'Scan', title: 'Scan', sub: 'Links, emails and QR codes', icon: 'search', loader: scanView },
  { id: 'quarantine', group: 'Review', label: 'Quarantine', title: 'Quarantine', sub: 'Review queue', icon: 'shield', loader: quarantineView },
  { id: 'feedback', group: 'Review', label: 'Reports', title: 'Reports', sub: 'Feedback from users', icon: 'flag', loader: feedbackView },
  { id: 'threats', group: 'Review', label: 'Threat intel', title: 'Threat intel', sub: 'Attack trends', icon: 'radar', loader: threatsView },
  { id: 'lab', group: 'Try it', label: 'Fool the AI', title: 'Fool the AI', sub: 'Disguise an attack', icon: 'zap', loader: labView },
  { id: 'challenge', group: 'Try it', label: 'You vs the AI', title: 'You vs the AI', sub: 'Spot the phishing link', icon: 'trophy', loader: challengeView },
  { id: 'model', group: 'System', label: 'Model', title: 'Model and evaluation', sub: 'Measured results', icon: 'chart', loader: modelView },
  { id: 'settings', group: 'System', label: 'Settings', title: 'Settings', sub: 'Phase, thresholds and data', icon: 'sliders', loader: settingsView },
];

const THEME_KEY = 'pg-theme';

function applyTheme(theme) {
  const t = theme === 'paper' ? 'paper' : 'obsidian';
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    /* private mode */
  }
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.innerHTML = icon(t === 'paper' ? 'moon' : 'sun', 16);
    btn.title = t === 'paper' ? 'Switch to Obsidian (dark)' : 'Switch to Paper (light)';
  }
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'paper' ? 'obsidian' : 'paper';
  applyTheme(next);
}

async function prefetch() {
  try {
    const [settings, system] = await Promise.all([api.get('/api/settings'), api.get('/api/system')]);
    store.set('settings', settings);
    store.set('system', system);
  } catch {
    /* shell shows the offline state; views show their own error states */
  }
}

const app = document.getElementById('app');
const currentTheme = document.documentElement.dataset.theme || 'obsidian';
mountShell(app, VIEWS, { onToggleTheme: toggleTheme });
applyTheme(currentTheme);
initPalette(VIEWS);
window.addEventListener('pg:toggle-theme', toggleTheme);
window.addEventListener('error', (e) => console.error('PhishGuard UI error:', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => console.error('PhishGuard UI rejection:', e.reason));
prefetch().finally(() => startRouter(VIEWS));
