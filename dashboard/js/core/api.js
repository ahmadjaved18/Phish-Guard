// All dashboard API calls go through here. Typed errors; flips store.apiDown on network failure.
import { store } from './store.js';

export class ApiError extends Error {
  constructor(message, status = 0, detail = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

async function request(path, { method = 'GET', body, file, type, signal } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: file ? { 'Content-Type': type } : body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: file || (body !== undefined ? JSON.stringify(body) : undefined),
      signal,
      cache: 'no-store',
    });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    store.set('apiDown', true);
    throw new ApiError('Cannot reach the PhishGuard service on http://127.0.0.1:8000.', 0, null);
  }
  if (store.get('apiDown')) store.set('apiDown', false);
  if (!res.ok) {
    let detail = res.statusText || `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data && data.detail !== undefined) {
        if (Array.isArray(data.detail)) {
          detail = data.detail
            .map((d) => (d && d.msg ? String(d.msg).replace(/^Value error,\s*/i, '') : JSON.stringify(d)))
            .join('; ');
        } else if (typeof data.detail === 'string') {
          detail = data.detail;
        } else {
          detail = JSON.stringify(data.detail);
        }
      }
    } catch {
      /* keep status text */
    }
    throw new ApiError(detail, res.status, detail);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  get: (path, opts) => request(path, opts),
  post: (path, body, opts) => request(path, { ...(opts || {}), method: 'POST', body: body ?? {} }),
  put: (path, body, opts) => request(path, { ...(opts || {}), method: 'PUT', body: body ?? {} }),
  patch: (path, body, opts) => request(path, { ...(opts || {}), method: 'PATCH', body: body ?? {} }),
  upload: (path, file, type) => request(path, { method: 'POST', file, type }),
  exportCsvUrl: '/api/feedback/export.csv',
};

// Build a query string skipping empty values.
export function qs(params) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}
