'use strict';

const VoltDraw = require('./games/voltdraw.js');
const TruthBomb = require('./games/truthbomb.js');
const ChainWord = require('./games/chainword.js');
const ReflexWar = require('./games/reflexwar.js');
const Alibi = require('./games/alibi.js');
const EchoMind = require('./games/echomind.js');
const TypeRace = require('./games/typerace.js');
const WordDuel = require('./games/worduel.js');
const TicTacToe = require('./games/tictactoe.js');
const { broadcastToRoom, broadcastToRoomExcept, sendToPlayer } = require('./broadcastSystem.js');
const { getScores, buildSessionSummary } = require('./scoreManager.js');

const GAME_CLASSES = { voltdraw: VoltDraw, truthbomb: TruthBomb, chainword: ChainWord, reflexwar: ReflexWar, alibi: Alibi, echomind: EchoMind, typerace: TypeRace, worduel: WordDuel, tictactoe: TicTacToe };

function setupGameEngine(state) {
  const { rooms, connections } = state;
  const activeGames = new Map(); // roomCode -> gameInstance

  function makeBroadcast(roomCode) {
    return (msg) => broadcastToRoom(rooms, connections, roomCode, msg);
  }

  function makeBroadcastExcept(roomCode, excludeId) {
    return (msg) => broadcastToRoomExcept(rooms, connections, roomCode, excludeId, msg);
  }

  function makeSendToPlayer() {
    return (pid, msg) => sendToPlayer(connections, pid, msg);
  }

  function startGame(roomCode, gameName) {
    const room = rooms.get(roomCode);
    if (!room) return;

    const GameClass = GAME_CLASSES[gameName];
    if (!GameClass) return;

    const broadcast = makeBroadcast(roomCode);
    const sendFn = makeSendToPlayer();

    const instance = new GameClass(
      roomCode, room, broadcast,
      (msg) => { /* broadcastExcept: filled per-game if needed */ },
      sendFn,
      () => endGame(roomCode),
      room.gameSettings || {}
    );

    // Override broadcastExcept to be flexible — games that need it set drawerId etc. themselves
    // Wrap with a helper that takes an excludeId per call
    instance.broadcastExcept = (excludeId, msg) => broadcastToRoomExcept(rooms, connections, roomCode, excludeId, msg);
    instance.broadcast = broadcast;
    instance.sendToPlayer = sendFn;

    activeGames.set(roomCode, instance);
    room.gameState = { game: gameName, started: true };

    broadcast({ type: 'game:state-update', payload: { gameState: { phase: 'starting', game: gameName } } });
    instance.start();
  }

  function endGame(roomCode, silent = false) {
    const instance = activeGames.get(roomCode);
    if (instance) { try { instance.end(); } catch { /* ignore */ } }
    activeGames.delete(roomCode);

    const room = rooms.get(roomCode);
    if (!room) return;

    room.gameState = null;

    if (!silent) {
      const summary = buildSessionSummary(room);
      broadcastToRoom(rooms, connections, roomCode, {
        type: 'room:session-summary',
        payload: { scores: getScores(room), mvp: summary.mvp, game: room.currentGame },
      });
      broadcastToRoom(rooms, connections, roomCode, {
        type: 'game:state-update',
        payload: { gameState: { phase: 'lobby' } },
      });
    }
    room.currentGame = null;
  }

  function handleGameAction(playerId, action) {
    const room = findRoomByPlayer(playerId);
    if (!room) return;
    const instance = activeGames.get(room.roomCode);
    if (!instance) return;
    instance.handleAction(playerId, action);
  }

  function onPlayerLeft(roomCode, playerId) {
    const instance = activeGames.get(roomCode);
    if (instance && typeof instance.onPlayerLeft === 'function') {
      instance.onPlayerLeft(playerId);
    }
  }

  function getGameInstance(roomCode) {
    return activeGames.get(roomCode) || null;
  }

  function findRoomByPlayer(playerId) {
    for (const [, room] of rooms) {
      if (room.players.has(playerId)) return room;
    }
    return null;
  }

  return { startGame, endGame, handleGameAction, onPlayerLeft, getGameInstance };
}

module.exports = { setupGameEngine };
