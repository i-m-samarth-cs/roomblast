'use strict';

// Load .env before anything else
try { require('dotenv').config(); } catch { /* dotenv not installed globally; use env vars directly */ }

const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');
const express = require('express');
const { setupConnectionManager } = require('./connectionManager.js');
const { setupRoomManager } = require('./roomManager.js');
const { setupGameEngine } = require('./gameEngine.js');
const { send } = require('./broadcastSystem.js');

const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.json());

const clientDir = path.join(__dirname, '..', 'client');
app.use(express.static(clientDir));

// Serve qrcode-generator from node_modules
app.get('/assets/qrcode.js', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'node_modules', 'qrcode-generator', 'qrcode.js'));
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Shared state
const state = {
  connections: new Map(),   // connectionId -> ws
  rooms: new Map(),         // roomCode -> room
  reconnectTimers: new Map(), // playerId -> timer
  messageRouter: null,
  onDisconnect: null,
  gameEngine: null,
};

const roomManager = setupRoomManager(state);
state.gameEngine = setupGameEngine(state);

// REST API
app.post('/room', (req, res) => {
  res.json({ ok: true }); // actual creation done via WS
});

app.get('/room/:code', (req, res) => {
  const code = req.params.code?.toUpperCase().trim();
  const info = roomManager.getRoomInfo(code);
  if (!info) return res.json({ exists: false });
  res.json(info);
});

app.get('/health', (_req, res) => res.json({ status: 'ok', rooms: state.rooms.size, connections: state.connections.size }));

app.get('/api/ai-status', (_req, res) => {
  res.json({ aiEnabled: !!(process.env.NVIDIA_API_KEY) });
});

// Catch-all — serve index.html
app.get('*', (_req, res) => {
  res.sendFile(path.join(clientDir, 'index.html'));
});

// WebSocket message router
state.messageRouter = function (ws, message) {
  const { type, payload } = message;
  const playerId = ws.connectionId;

  switch (type) {
    case 'room:create': roomManager.handleCreate(ws, payload); break;
    case 'room:join': roomManager.handleJoin(ws, payload); break;
    case 'room:leave': roomManager.handleLeave(ws); break;
    case 'room:select-game': roomManager.handleSelectGame(ws, payload); break;
    case 'room:update-settings': roomManager.handleUpdateSettings(ws, payload); break;
    case 'room:start-game': roomManager.handleStartGame(ws); break;
    case 'room:end-game': roomManager.handleEndGame(ws); break;
    case 'room:ready-toggle': roomManager.handleReadyToggle(ws); break;
    case 'game:player-action': state.gameEngine.handleGameAction(playerId, payload); break;
    case 'system:pong': {
      ws.isAlive = true;
      // Echo back for RTT calculation
      send(ws, { type: 'system:pong-ack', payload: { originalTimestamp: payload.timestamp, serverTimestamp: Date.now() } });
      break;
    }
    default:
      send(ws, { type: 'system:error', payload: { code: 'UNKNOWN_TYPE', message: `Unknown message type: ${type}` } });
  }
};

state.onDisconnect = function (connectionId) {
  roomManager.removePlayer(connectionId, false);
};

setupConnectionManager(wss, state);

server.listen(PORT, () => {
  const aiStatus = process.env.NVIDIA_API_KEY ? '✅ AI judging ON (NVIDIA)' : '⚠️  AI judging OFF (set NVIDIA_API_KEY in .env to enable)';
  console.log(`ROOMBLAST running on http://localhost:${PORT}`);
  console.log(`VoltDraw: ${aiStatus}`);
});
