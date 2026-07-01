'use strict';

const { READY_STATES } = require('./constants.js');

function send(ws, message) {
  if (ws && ws.readyState === READY_STATES.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function broadcastToRoom(rooms, connections, roomCode, message) {
  const room = rooms.get(roomCode);
  if (!room) return;
  const data = JSON.stringify(message);
  for (const [, player] of room.players) {
    const ws = connections.get(player.id);
    if (ws && ws.readyState === READY_STATES.OPEN) {
      ws.send(data);
    }
  }
}

function broadcastToRoomExcept(rooms, connections, roomCode, excludePlayerId, message) {
  const room = rooms.get(roomCode);
  if (!room) return;
  const data = JSON.stringify(message);
  for (const [, player] of room.players) {
    if (player.id === excludePlayerId) continue;
    const ws = connections.get(player.id);
    if (ws && ws.readyState === READY_STATES.OPEN) {
      ws.send(data);
    }
  }
}

function sendToPlayer(connections, playerId, message) {
  const ws = connections.get(playerId);
  send(ws, message);
}

module.exports = { broadcastToRoom, broadcastToRoomExcept, sendToPlayer, send };
