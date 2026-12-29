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
import { settingsView } from './views/settings.js';

const VIEWS = [
  { id: '', num: '01', label: 'Overview', title: 'Overview', sub: 'Command Center', icon: 'pulse', loader: overviewView },
  { id: 'quarantine', num: '02', label: 'Quarantine', title: 'Quarantine', sub: 'Review Queue', icon: 'shield', loader: quarantineView },
  { id: 'threats', num: '03', label: 'Threat intel', title: 'Threat Intel', sub: 'Attack Trends', icon: 'radar', loader: threatsView },
  { id: 'feedback', num: '04', label: 'Reports', title: 'Reports', sub: 'Feedback Loop', icon: 'flag', loader: feedbackView },
  { id: 'model', num: '05', label: 'Model', title: 'Model & Evaluation', sub: 'Read-only Scorecard', icon: 'chart', loader: modelView },
  { id: 'scan', num: '06', label: 'Scan', title: 'Scan', sub: 'Playground', icon: 'zap', loader: scanView },
  { id: 'lab', num: '07', label: 'Fool the AI', title: 'Fool the AI', sub: 'Live Attack Lab', icon: 'radar', loader: labView },
  { id: 'settings', num: '08', label: 'Settings', title: 'Controls', sub: 'Phases · Thresholds · Data', icon: 'sliders', loader: settingsView },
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
