'use strict';

/* ============================================================
   ROOMBLAST — Main App Controller
   ============================================================ */

const WS_URL = (() => {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
})();

const GAME_MODULES = {
  voltdraw:  voltdrawGame,
  truthbomb: truthbombGame,
  chainword: chainwordGame,
  reflexwar: reflexwarGame,
  alibi:     alibiGame,
  echomind:  echomindGame,
  typerace:  typeraceGame,
  worduel:   worduelGame,
  tictactoe: tictactoeGame,
};

let activeGameModule = null;
let selectedAvatarId = 0;

// ── Register screens ──────────────────────────────────────────
screenManager.register('home',       document.getElementById('screen-home'));
screenManager.register('create',     document.getElementById('screen-create'));
screenManager.register('join',       document.getElementById('screen-join'));
screenManager.register('lobby',      document.getElementById('screen-lobby'));
screenManager.register('game',       document.getElementById('screen-game'));
screenManager.register('scoreboard', document.getElementById('screen-scoreboard'));

// ── Avatar grids ──────────────────────────────────────────────
function buildAvatarGrid(containerId, onSelect) {
  const grid = document.getElementById(containerId);
  AVATARS.forEach((a) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'avatar-btn' + (a.id === 0 ? ' avatar-btn--selected' : '');
    btn.textContent = a.emoji;
    btn.dataset.id = a.id;
    btn.addEventListener('click', () => {
      grid.querySelectorAll('.avatar-btn').forEach(b => b.classList.remove('avatar-btn--selected'));
      btn.classList.add('avatar-btn--selected');
      selectedAvatarId = a.id;
      onSelect(a.id);
    });
    grid.appendChild(btn);
  });
}

let createAvatarId = 0, joinAvatarId = 0;
buildAvatarGrid('create-avatar-grid', id => { createAvatarId = id; });
buildAvatarGrid('join-avatar-grid',   id => { joinAvatarId  = id; });

// ── Navigation bindings ───────────────────────────────────────
document.getElementById('btn-create').addEventListener('click', () => screenManager.showScreen('create'));
document.getElementById('btn-join').addEventListener('click', () => {
  // Pre-fill code if URL has ?join=XXXXXX
  const urlCode = new URLSearchParams(location.search).get('join');
  if (urlCode) {
    const codeInput = document.getElementById('join-code');
    if (codeInput) codeInput.value = urlCode.toUpperCase();
  }
  screenManager.showScreen('join');
});
document.getElementById('btn-back-create').addEventListener('click', () => screenManager.showScreen('home'));
document.getElementById('btn-back-join').addEventListener('click', () => screenManager.showScreen('home'));

document.getElementById('btn-create-confirm').addEventListener('click', () => {
  const name = document.getElementById('create-name').value.trim();
  if (!name) { showError('create-error', 'Please enter your name.'); return; }
  hideError('create-error');
  connectAndCreate(name, createAvatarId);
});

document.getElementById('btn-join-confirm').addEventListener('click', () => {
  const code = document.getElementById('join-code').value.trim().toUpperCase();
  const name = document.getElementById('join-name').value.trim();
  if (!code || code.length !== 6) { showError('join-error', 'Enter a 6-character room code.'); return; }
  if (!name) { showError('join-error', 'Please enter your name.'); return; }
  hideError('join-error');
  connectAndJoin(code, name, joinAvatarId);
});

document.getElementById('btn-start-game').addEventListener('click', () => {
  ws.send('room:start-game', {});
});

document.getElementById('btn-back-to-lobby').addEventListener('click', () => {
  if (activeGameModule) { activeGameModule.unmount(); activeGameModule = null; }
  ws.send('room:end-game', {});
  screenManager.showScreen('lobby');
});

document.getElementById('btn-play-again').addEventListener('click', () => {
  lobby.reset();
  screenManager.showScreen('lobby');
});

// ── Connection flow ────────────────────────────────────────────
function connectAndCreate(name, avatarId) {
  store.update({ playerName: name, avatarId });
  _connectWS(() => {
    ws.send('room:create', { playerName: name, avatarId });
  });
}

function connectAndJoin(code, name, avatarId) {
  store.update({ playerName: name, avatarId, roomCode: code });
  _connectWS(() => {
    const reconnectId = sessionStorage.getItem('roomblast_pid') || undefined;
    ws.send('room:join', { roomCode: code, playerName: name, avatarId, reconnectId });
  });
}

function _connectWS(onOpen) {
  if (ws.connected) { onOpen(); return; }
  // Use a one-shot wrapper to avoid accumulating duplicate callbacks
  const once = () => {
    const idx = ws._connectCallbacks.indexOf(once);
    if (idx !== -1) ws._connectCallbacks.splice(idx, 1);
    onOpen();
  };
  ws.onConnect(once);
  if (!ws._ws || ws._ws.readyState === WebSocket.CLOSED) {
    ws.connect(WS_URL);
  }
}

// ── WebSocket event handlers ──────────────────────────────────
ws.on('room:created', (payload) => {
  store.update({ playerId: payload.playerId, roomCode: payload.roomCode, isHost: true });
  sessionStorage.setItem('roomblast_pid', payload.playerId);
  sessionStorage.setItem('roomblast_room', payload.roomCode);
  sessionStorage.setItem('roomblast_name', store.playerName || '');
  sessionStorage.setItem('roomblast_avatar', String(store.avatarId ?? 0));
  lobby.init();
  lobby.setRoomCode(payload.roomCode);
  screenManager.showScreen('lobby');
});

ws.on('room:joined', (payload) => {
  store.update({
    playerId: payload.playerId,
    roomCode: payload.roomState.roomCode,
    isHost: payload.playerId === payload.roomState.hostId,
    players: payload.roomState.players,
    currentGame: payload.roomState.currentGame,
  });
  sessionStorage.setItem('roomblast_pid', payload.playerId);
  sessionStorage.setItem('roomblast_room', payload.roomState.roomCode);
  sessionStorage.setItem('roomblast_name', store.playerName || '');
  sessionStorage.setItem('roomblast_avatar', String(store.avatarId ?? 0));

  lobby.init();
  lobby.setRoomCode(payload.roomState.roomCode);
  lobby.renderPlayers(payload.roomState.players);
  if (payload.roomState.currentGame) {
    lobby.onGameSelected(payload.roomState.currentGame);
  }
  screenManager.showScreen('lobby');
});

ws.on('room:player-update', (payload) => {
  store.update({ players: payload.players });
  // Update isHost in case host changed
  const self = payload.players.find(p => p.id === store.playerId);
  if (self) store.update({ isHost: self.isHost });
  lobby.renderPlayers(payload.players);
  _updateScoreBar();
});

ws.on('room:player-left', (payload) => {
  if (payload.newHostId === store.playerId) {
    store.update({ isHost: true });
  }
});

ws.on('room:game-selected', (payload) => {
  store.update({ currentGame: payload.gameName });
  lobby.onGameSelected(payload.gameName);
  document.body.dataset.game = payload.gameName;
});

ws.on('game:state-update', (payload) => {
  const gs = payload.gameState;
  store.update({ gameState: gs });

  if (gs.phase === 'starting') {
    _launchGame(gs.game);
    return;
  }
  if (gs.phase === 'lobby') {
    if (activeGameModule) { activeGameModule.unmount(); activeGameModule = null; }
    screenManager.showScreen('lobby');
  }
});

ws.on('room:session-summary', (payload) => {
  _showScoreboard(payload);
});

ws.on('system:error', (payload) => {
  const screen = screenManager.current();
  if (screen === 'create') showError('create-error', payload.message);
  else if (screen === 'join') showError('join-error', payload.message);
  else console.warn('Server error:', payload.code, payload.message);
});

ws.on('system:ping', (payload) => {
  ws.send('system:pong', { timestamp: payload.timestamp });
});

// ── Connection status indicator ────────────────────────────────
const connIndicator = document.getElementById('connection-indicator');
ws.onConnect(() => { connIndicator?.classList.add('hidden'); });
ws.onDisconnect(() => { connIndicator?.classList.remove('hidden'); });

// ── Game launcher ──────────────────────────────────────────────
function _launchGame(gameName) {
  if (activeGameModule) { activeGameModule.unmount(); activeGameModule = null; }

  const mod = GAME_MODULES[gameName];
  if (!mod) { console.error('Unknown game module:', gameName); return; }

  const container = document.getElementById('game-container');
  const titleBar = document.getElementById('game-title-bar');
  const gameLabels = { voltdraw: 'VoltDraw', truthbomb: 'TruthBomb', chainword: 'ChainWord', reflexwar: 'ReflexWar', alibi: 'Alibi', echomind: 'EchoMind', typerace: 'TypeRace', worduel: 'WordDuel', tictactoe: 'TicTacToe' };
  if (titleBar) titleBar.textContent = gameLabels[gameName] || gameName;

  mod.init(container);
  mod.mount();
  activeGameModule = mod;
  document.body.dataset.game = gameName;
  screenManager.showScreen('game');
}

function _updateScoreBar() {
  const bar = document.getElementById('game-score-bar');
  if (!bar || !store.players) return;
  bar.innerHTML = store.players
    .slice()
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, 4)
    .map(p => {
      const avatar = AVATARS[p.avatarId]?.emoji || '?';
      return `<span title="${_esc(p.name)}">${avatar} ${p.score || 0}</span>`;
    })
    .join('');
}

// Global score-update handler — keeps score bar live during any game
ws.on('game:score-update', (payload) => {
  if (!payload?.scores || !store.players) return;
  for (const p of store.players) {
    if (payload.scores[p.id] !== undefined) p.score = payload.scores[p.id].gameScore;
  }
  _updateScoreBar();
});

function _showScoreboard(payload) {
  if (activeGameModule) { activeGameModule.unmount(); activeGameModule = null; }

  const scores = payload.scores || {};
  const sorted = Object.entries(scores).sort((a, b) => b[1].sessionScore - a[1].sessionScore);

  const list = document.getElementById('scoreboard-list');
  list.innerHTML = sorted.map(([id, s], i) => {
    const avatar = store.players.find(p => p.id === id);
    const avatarEmoji = avatar ? (AVATARS[avatar.avatarId]?.emoji || '?') : '?';
    const ranks = ['🥇', '🥈', '🥉'];
    return `
      <div class="scoreboard-row">
        <span class="scoreboard-rank">${ranks[i] || (i + 1)}</span>
        <span class="scoreboard-avatar">${avatarEmoji}</span>
        <span class="scoreboard-name">${_esc(s.name)}</span>
        <span class="scoreboard-pts">${s.sessionScore} pts</span>
      </div>
    `;
  }).join('');

  const mvpEl = document.getElementById('scoreboard-mvp');
  if (mvpEl && payload.mvp) {
    const mvpScore = scores[payload.mvp];
    const mvpAvatar = store.players.find(p => p.id === payload.mvp);
    const emoji = mvpAvatar ? (AVATARS[mvpAvatar.avatarId]?.emoji || '?') : '?';
    mvpEl.textContent = `MVP: ${emoji} ${_esc(mvpScore?.name || 'Unknown')} 🏆`;
  }

  screenManager.showScreen('scoreboard');
}

// ── Helpers ────────────────────────────────────────────────────
function showError(id, msg) {
  const el = document.getElementById(id);
  if (el) { el.textContent = msg; el.classList.remove('hidden'); }
}
function hideError(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
}
function _esc(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Auto-reconnect on load ─────────────────────────────────────
(function checkReconnect() {
  const savedPid = sessionStorage.getItem('roomblast_pid');
  const savedRoom = sessionStorage.getItem('roomblast_room');
  const savedName = sessionStorage.getItem('roomblast_name');
  const savedAvatar = sessionStorage.getItem('roomblast_avatar');
  if (!savedPid || !savedRoom || !savedName) return;
  const avatarId = savedAvatar !== null ? parseInt(savedAvatar, 10) : 0;
  connectAndJoin(savedRoom, savedName, avatarId);
})();

// ── AI Status badge ────────────────────────────────────────────
(function checkAIStatus() {
  fetch('/api/ai-status')
    .then(r => r.json())
    .then(({ aiEnabled }) => {
      const badge = document.getElementById('ai-status-badge');
      if (!badge) return;
      badge.classList.remove('hidden');
      if (aiEnabled) {
        badge.classList.add('ai-status-badge--on');
        badge.textContent = '✨ AI judging ON — NVIDIA NIM';
      } else {
        badge.classList.add('ai-status-badge--off');
        badge.textContent = '⚙️ AI judging OFF — add NVIDIA_API_KEY in .env';
      }
    })
    .catch(() => {});
})();
