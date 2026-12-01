const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const WS_BASE = (import.meta.env.VITE_WS_URL || '').replace(/\/+$/, '');

export async function apiFetch(path, { token, method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error('Backend disconnected');
    err.isBackendDown = true;
    throw err;
  }

  // Vite proxy or gateway returns 502/503/504 when backend is unreachable
  if (res.status >= 502) {
    const err = new Error('Backend disconnected');
    err.status = res.status;
    err.isBackendDown = true;
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function checkBackendHealth() {
  try {
    const data = await apiFetch('/api/health');
    return Boolean(data && data.ok);
  } catch {
    return false;
  }
}

export function connectWs(token, onMessage, onStatus) {
  let wsUrl;
  if (WS_BASE) {
    wsUrl = `${WS_BASE}/ws?token=${encodeURIComponent(token)}`;
  } else {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    wsUrl = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
  }

  const ws = new WebSocket(wsUrl);
  ws.onopen = () => onStatus?.('connected');
  ws.onclose = () => onStatus?.('disconnected');
  ws.onerror = () => onStatus?.('error');
  ws.onmessage = (ev) => {
    try {
      const parsed = JSON.parse(ev.data);
      onMessage?.(parsed);
    } catch {
      // ignore malformed ws frame
    }
  };
  return ws;
}
