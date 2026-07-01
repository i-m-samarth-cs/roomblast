'use strict';

const { randomUUID } = require('crypto');
const { HEARTBEAT_INTERVAL_MS, HEARTBEAT_TIMEOUT_MS, READY_STATES } = require('./constants.js');
const { send } = require('./broadcastSystem.js');

function setupConnectionManager(wss, state) {
  const { connections, rooms } = state;

  wss.on('connection', (ws) => {
    const connectionId = randomUUID();
    ws.connectionId = connectionId;
    ws.isAlive = true;
    connections.set(connectionId, ws);

    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (raw) => {
      let message;
      try {
        message = JSON.parse(raw);
      } catch {
        send(ws, { type: 'system:error', payload: { code: 'INVALID_JSON', message: 'Message must be valid JSON' } });
        return;
      }
      if (!message || typeof message.type !== 'string' || typeof message.payload !== 'object' || message.payload === null) {
        send(ws, { type: 'system:error', payload: { code: 'INVALID_FORMAT', message: 'Message must have type string and payload object' } });
        return;
      }
      state.messageRouter(ws, message);
    });

    ws.on('close', () => {
      connections.delete(connectionId);
      state.onDisconnect(connectionId);
    });

    ws.on('error', () => {
      connections.delete(connectionId);
      state.onDisconnect(connectionId);
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const [id, ws] of connections) {
      if (!ws.isAlive) {
        connections.delete(id);
        ws.terminate();
        state.onDisconnect(id);
        continue;
      }
      ws.isAlive = false;
      if (ws.readyState === READY_STATES.OPEN) {
        ws.ping();
        send(ws, { type: 'system:ping', payload: { timestamp: Date.now() } });
      }
    }
  }, HEARTBEAT_INTERVAL_MS);

  wss.on('close', () => clearInterval(heartbeatInterval));
}

module.exports = { setupConnectionManager };
