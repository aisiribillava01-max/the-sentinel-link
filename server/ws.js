/**
 * WebSocket hub with origin validation, JWT authentication, and strict role-based filtering.
 * Family clients NEVER receive GPS coordinates, unit, mission, or raw vitals.
 */

import { WebSocketServer } from 'ws';
import { verifyToken } from './auth.js';

export function createWsHub(server, { allowedOrigins = [] } = {}) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clients = new Set();

  wss.on('connection', (ws, req) => {
    const rawOrigin = req.headers.origin;
    if (rawOrigin && allowedOrigins.length > 0) {
      const normalized = rawOrigin.replace(/\/+$/, '');
      if (!allowedOrigins.includes(normalized)) {
        ws.close(4003, 'Origin not allowed');
        return;
      }
    }

    const url = new URL(req.url, 'http://localhost');
    const token = url.searchParams.get('token');
    if (!token) {
      ws.close(4001, 'Missing token');
      return;
    }
    try {
      const user = verifyToken(token);
      ws.user = user;
      clients.add(ws);
      ws.send(JSON.stringify({ type: 'CONNECTED', role: user.role }));
    } catch {
      ws.close(4002, 'Invalid token');
      return;
    }

    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
  });

  function broadcast(
    eventType,
    payload,
    { roles = ['command', 'officer'], targetNodeId = null } = {}
  ) {
    const msg = JSON.stringify({ type: eventType, data: payload });
    for (const ws of clients) {
      if (ws.readyState !== 1) continue;
      if (!roles.includes(ws.user?.role)) continue;
      if (
        ws.user?.role === 'family' &&
        targetNodeId &&
        ws.user?.username &&
        ws.user.username !== 'family' &&
        ws.user?.linkedSoldierId &&
        ws.user.linkedSoldierId !== targetNodeId
      ) {
        continue;
      }
      ws.send(msg);
    }
  }

  function broadcastSnapshot(snapshot) {
    broadcast('SIM_SNAPSHOT', snapshot, { roles: ['command', 'officer'] });

    broadcast(
      'FAMILY_HEARTBEAT',
      {
        simTimeSec: snapshot.simTimeSec,
        networkStatus: snapshot.gateways.some((g) => g.active) ? 'ONLINE' : 'DEGRADED',
      },
      { roles: ['family'] }
    );
  }

  return { broadcast, broadcastSnapshot, wss };
}
