// Extension-side fetch wrapper. Used only by the service worker. 1.5 s timeout, typed errors.
export class ApiError extends Error {
  constructor(message, status = 0, offline = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.offline = offline;
  }
}

export async function apiFetch(base, path, { method = 'GET', body, timeout = 1500 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(String(base).replace(/\/+$/, '') + path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* non-JSON error body */
    }
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      if (data && data.detail !== undefined) {
        if (Array.isArray(data.detail)) detail = data.detail.map((d) => (d && d.msg ? String(d.msg).replace(/^Value error,\s*/i, '') : '')).join('; ');
        else if (typeof data.detail === 'string') detail = data.detail;
      }
      throw new ApiError(detail, res.status, false);
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('PhishGuard service is offline', 0, true);
  } finally {
    clearTimeout(timer);
  }
}
