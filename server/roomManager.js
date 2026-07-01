'use strict';

const { randomUUID } = require('crypto');
const {
  MAX_PLAYERS, ROOM_CODE_LENGTH, RECONNECT_WINDOW_MS,
  VALID_GAMES, VALID_AVATARS, NAME_MAX_LENGTH, ROOM_CODE_CHARS
} = require('./constants.js');
const { broadcastToRoom, broadcastToRoomExcept, sendToPlayer, send } = require('./broadcastSystem.js');

function generateRoomCode(rooms) {
  let code;
  let attempts = 0;
  do {
    code = Array.from({ length: ROOM_CODE_LENGTH }, () =>
      ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)]
    ).join('');
    attempts++;
    if (attempts > 1000) throw new Error('Could not generate unique room code');
  } while (rooms.has(code));
  return code;
}

function sanitizeName(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim().slice(0, NAME_MAX_LENGTH);
  if (trimmed.length === 0) return null;
  // Allow letters, numbers, spaces, hyphens, underscores, apostrophes
  if (!/^[\w\s\-'.]+$/u.test(trimmed)) return null;
  return trimmed;
}

function validateAvatar(avatarId) {
  return typeof avatarId === 'number' && Number.isInteger(avatarId) && avatarId >= 0 && avatarId < VALID_AVATARS.length;
}

function publicRoomState(room) {
  return {
    roomCode: room.roomCode,
    hostId: room.hostId,
    currentGame: room.currentGame,
    players: Array.from(room.players.values()).map(p => ({
      id: p.id,
      name: p.name,
      avatarId: p.avatarId,
      score: p.score,
      isHost: p.isHost,
      isReady: p.isReady,
      connectionStatus: p.connectionStatus,
    })),
  };
}

function setupRoomManager(state) {
  const { rooms, connections, reconnectTimers } = state;

  function handleCreate(ws, payload) {
    const name = sanitizeName(payload.playerName);
    if (!name) { send(ws, { type: 'system:error', payload: { code: 'INVALID_NAME', message: 'Invalid player name' } }); return; }
    if (!validateAvatar(payload.avatarId)) { send(ws, { type: 'system:error', payload: { code: 'INVALID_AVATAR', message: 'Invalid avatar' } }); return; }

    const roomCode = generateRoomCode(rooms);
    const playerId = ws.connectionId;

    const player = {
      id: playerId, name, avatarId: payload.avatarId,
      score: 0, sessionScore: 0, isHost: true, isReady: false, connectionStatus: 'connected',
    };

    const room = {
      roomCode, hostId: playerId,
      players: new Map([[playerId, player]]),
      gameState: null, currentGame: null,
      settings: { maxPlayers: MAX_PLAYERS, allowSpectators: false },
      gameSettings: {},
      sessionScores: new Map([[playerId, 0]]),
    };

    rooms.set(roomCode, room);

    send(ws, { type: 'room:created', payload: { roomCode, playerId, hostId: playerId } });
    send(ws, { type: 'room:player-update', payload: { players: publicRoomState(room).players } });
  }

  function handleJoin(ws, payload) {
    const roomCode = typeof payload.roomCode === 'string' ? payload.roomCode.toUpperCase().trim() : '';
    const room = rooms.get(roomCode);

    if (!room) { send(ws, { type: 'system:error', payload: { code: 'ROOM_NOT_FOUND', message: 'Room not found' } }); return; }

    // Reconnection
    if (payload.reconnectId && typeof payload.reconnectId === 'string') {
      const existingPlayer = room.players.get(payload.reconnectId);
      if (existingPlayer && existingPlayer.connectionStatus === 'disconnected') {
        const oldTimer = reconnectTimers.get(payload.reconnectId);
        if (oldTimer) { clearTimeout(oldTimer); reconnectTimers.delete(payload.reconnectId); }

        // Remap connection
        connections.delete(payload.reconnectId);
        const newPlayerId = ws.connectionId;

        existingPlayer.id = newPlayerId;
        existingPlayer.connectionStatus = 'connected';
        room.players.delete(payload.reconnectId);
        room.players.set(newPlayerId, existingPlayer);

        if (room.hostId === payload.reconnectId) room.hostId = newPlayerId;

        const sessionScore = room.sessionScores.get(payload.reconnectId) || 0;
        room.sessionScores.delete(payload.reconnectId);
        room.sessionScores.set(newPlayerId, sessionScore);

        send(ws, { type: 'room:joined', payload: { playerId: newPlayerId, roomState: publicRoomState(room), reconnected: true } });
        broadcastToRoomExcept(rooms, connections, roomCode, newPlayerId, { type: 'room:player-update', payload: { players: publicRoomState(room).players } });

        if (room.gameState && room.currentGame) {
          const gameInstance = state.gameEngine.getGameInstance(roomCode);
          if (gameInstance && typeof gameInstance.getStateForPlayer === 'function') {
            send(ws, { type: 'game:state-update', payload: { gameState: gameInstance.getStateForPlayer(newPlayerId) } });
          }
        }
        return;
      }
    }

    if (room.gameState !== null) { send(ws, { type: 'system:error', payload: { code: 'GAME_IN_PROGRESS', message: 'Game already in progress' } }); return; }
    if (room.players.size >= MAX_PLAYERS) { send(ws, { type: 'system:error', payload: { code: 'ROOM_FULL', message: 'Room is full' } }); return; }

    const name = sanitizeName(payload.playerName);
    if (!name) { send(ws, { type: 'system:error', payload: { code: 'INVALID_NAME', message: 'Invalid player name' } }); return; }
    if (!validateAvatar(payload.avatarId)) { send(ws, { type: 'system:error', payload: { code: 'INVALID_AVATAR', message: 'Invalid avatar' } }); return; }

    const playerId = ws.connectionId;
    const player = {
      id: playerId, name, avatarId: payload.avatarId,
      score: 0, sessionScore: 0, isHost: false, isReady: false, connectionStatus: 'connected',
    };
    room.players.set(playerId, player);
    room.sessionScores.set(playerId, 0);

    send(ws, { type: 'room:joined', payload: { playerId, roomState: publicRoomState(room), reconnected: false } });
    broadcastToRoom(rooms, connections, roomCode, { type: 'room:player-update', payload: { players: publicRoomState(room).players } });
  }

  function handleLeave(ws) {
    const playerId = ws.connectionId;
    removePlayer(playerId, true);
  }

  function handleSelectGame(ws, payload) {
    const playerId = ws.connectionId;
    const room = findRoomByPlayer(playerId);
    if (!room) return;
    if (room.hostId !== playerId) { send(ws, { type: 'system:error', payload: { code: 'NOT_HOST', message: 'Only the host can select a game' } }); return; }
    if (room.gameState !== null) { send(ws, { type: 'system:error', payload: { code: 'GAME_IN_PROGRESS', message: 'A game is already in progress' } }); return; }
    if (!VALID_GAMES.includes(payload.gameName)) { send(ws, { type: 'system:error', payload: { code: 'INVALID_GAME', message: 'Unknown game' } }); return; }

    room.currentGame = payload.gameName;
    // Reset settings to defaults when game changes
    room.gameSettings = {};
    broadcastToRoom(rooms, connections, room.roomCode, { type: 'room:game-selected', payload: { gameName: payload.gameName } });
  }

  function handleUpdateSettings(ws, payload) {
    const playerId = ws.connectionId;
    const room = findRoomByPlayer(playerId);
    if (!room) return;
    if (room.hostId !== playerId) return;
    if (room.gameState !== null) return;
    // Merge settings (validated by game engine on start)
    room.gameSettings = { ...(room.gameSettings || {}), ...payload.settings };
    broadcastToRoom(rooms, connections, room.roomCode, { type: 'room:settings-update', payload: { settings: room.gameSettings } });
  }

  function handleStartGame(ws) {
    const playerId = ws.connectionId;
    const room = findRoomByPlayer(playerId);
    if (!room) return;
    if (room.hostId !== playerId) { send(ws, { type: 'system:error', payload: { code: 'NOT_HOST', message: 'Only the host can start the game' } }); return; }
    if (!room.currentGame) { send(ws, { type: 'system:error', payload: { code: 'NO_GAME_SELECTED', message: 'Select a game first' } }); return; }
    if (room.players.size < 2) { send(ws, { type: 'system:error', payload: { code: 'NOT_ENOUGH_PLAYERS', message: 'Need at least 2 players' } }); return; }

    // Reset per-game scores
    for (const [, player] of room.players) { player.score = 0; }

    state.gameEngine.startGame(room.roomCode, room.currentGame);
  }

  function handleEndGame(ws) {
    const playerId = ws.connectionId;
    const room = findRoomByPlayer(playerId);
    if (!room) return;
    if (room.hostId !== playerId) { send(ws, { type: 'system:error', payload: { code: 'NOT_HOST', message: 'Only the host can end the game' } }); return; }

    state.gameEngine.endGame(room.roomCode);
  }

  function handleReadyToggle(ws) {
    const playerId = ws.connectionId;
    const room = findRoomByPlayer(playerId);
    if (!room) return;
    const player = room.players.get(playerId);
    if (!player) return;
    player.isReady = !player.isReady;
    broadcastToRoom(rooms, connections, room.roomCode, { type: 'room:player-update', payload: { players: publicRoomState(room).players } });
  }

  function findRoomByPlayer(playerId) {
    for (const [, room] of rooms) {
      if (room.players.has(playerId)) return room;
    }
    return null;
  }

  function removePlayer(playerId, immediate) {
    const room = findRoomByPlayer(playerId);
    if (!room) return;

    const player = room.players.get(playerId);
    if (!player) return;

    if (!immediate && room.gameState !== null) {
      // Mark disconnected, start reconnect window
      player.connectionStatus = 'disconnected';
      broadcastToRoom(rooms, connections, room.roomCode, {
        type: 'room:player-update',
        payload: { players: publicRoomState(room).players },
      });

      const timer = setTimeout(() => {
        reconnectTimers.delete(playerId);
        finallyRemovePlayer(playerId, room);
      }, RECONNECT_WINDOW_MS);
      reconnectTimers.set(playerId, timer);
      return;
    }

    finallyRemovePlayer(playerId, room);
  }

  function finallyRemovePlayer(playerId, room) {
    room.players.delete(playerId);
    room.sessionScores.delete(playerId);

    if (room.players.size === 0) {
      state.gameEngine.endGame(room.roomCode, true);
      rooms.delete(room.roomCode);
      return;
    }

    let newHostId = null;
    if (room.hostId === playerId) {
      const nextPlayer = room.players.values().next().value;
      nextPlayer.isHost = true;
      room.hostId = nextPlayer.id;
      newHostId = nextPlayer.id;
    }

    broadcastToRoom(rooms, connections, room.roomCode, {
      type: 'room:player-left',
      payload: { playerId, newHostId },
    });
    broadcastToRoom(rooms, connections, room.roomCode, {
      type: 'room:player-update',
      payload: { players: publicRoomState(room).players },
    });

    if (room.gameState !== null) {
      state.gameEngine.onPlayerLeft(room.roomCode, playerId);
    }
  }

  function getRoomInfo(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return null;
    return {
      exists: true,
      playerCount: room.players.size,
      maxPlayers: MAX_PLAYERS,
      gameInProgress: room.gameState !== null,
      joinable: room.gameState === null && room.players.size < MAX_PLAYERS,
    };
  }

  return { handleCreate, handleJoin, handleLeave, handleSelectGame, handleStartGame, handleEndGame, handleReadyToggle, handleUpdateSettings, removePlayer, findRoomByPlayer, publicRoomState, getRoomInfo };
}

module.exports = { setupRoomManager };
