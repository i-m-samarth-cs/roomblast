'use strict';

const GAME_INFO = [
  { name: 'voltdraw',  label: 'VoltDraw',  icon: '🎨', desc: 'Draw with a twist. AI judges guesses.',  minPlayers: 2, maxPlayers: 8, color: '#e74c3c',
    settings: [{ key: 'rounds', label: 'Rounds', type: 'select', options: ['2','3','4','5'], default: '3' },
               { key: 'drawTime', label: 'Draw time (sec)', type: 'select', options: ['60','90','120'], default: '90' }] },
  { name: 'truthbomb', label: 'TruthBomb', icon: '💣', desc: 'Real facts, fake suspects.',            minPlayers: 3, maxPlayers: 8, color: '#9b59b6',
    settings: [] },
  { name: 'chainword', label: 'ChainWord', icon: '🔗', desc: 'Word chain race with sabotage voting.', minPlayers: 2, maxPlayers: 6, color: '#27ae60',
    settings: [{ key: 'maxBreaks', label: 'Max breaks', type: 'select', options: ['2','3','4'], default: '3' },
               { key: 'windowMs', label: 'Submit window', type: 'select', options: ['6000','8000','10000'], default: '8000', labels: ['6s','8s','10s'] }] },
  { name: 'reflexwar', label: 'ReflexWar', icon: '⚡', desc: 'Tap fast. But only when you should.',  minPlayers: 2, maxPlayers: 8, color: '#f39c12',
    settings: [{ key: 'rounds', label: 'Rounds', type: 'select', options: ['2','3','4'], default: '3' }] },
  { name: 'alibi',     label: 'Alibi',     icon: '🕵️', desc: 'Someone is the Suspect. Find them.',   minPlayers: 4, maxPlayers: 8, color: '#2980b9',
    settings: [] },
  { name: 'echomind',  label: 'EchoMind',  icon: '🧠', desc: 'Cooperative memory reconstruction.',   minPlayers: 2, maxPlayers: 6, color: '#1abc9c',
    settings: [{ key: 'rounds', label: 'Rounds', type: 'select', options: ['3','4','5','6'], default: '5' }] },
  { name: 'typerace',  label: 'TypeRace',  icon: '⌨️', desc: 'Race to type the sentence fastest.',   minPlayers: 2, maxPlayers: 6, color: '#e67e22',
    settings: [{ key: 'rounds', label: 'Rounds', type: 'select', options: ['2','3','4','5'], default: '3' }] },
  { name: 'worduel',   label: 'WordDuel',  icon: '📖', desc: 'Pick the right definition. Quick!',    minPlayers: 2, maxPlayers: 8, color: '#8e44ad',
    settings: [{ key: 'rounds', label: 'Rounds', type: 'select', options: ['3','5','7','10'], default: '5' }] },
  { name: 'tictactoe', label: 'TicTacToe', icon: '❌', desc: 'Classic 3-in-a-row. Best of 3.',       minPlayers: 2, maxPlayers: 2, color: '#2ecc71',
    settings: [] },
];

const lobby = (() => {
  let selectedGame = null;
  let pendingSettings = {};

  function init() {
    _renderGameGrid();
    _bindRoomCode();
  }

  function _renderGameGrid() {
    const container = document.getElementById('game-selector');
    if (!container) return;
    container.innerHTML = '';
    for (const g of GAME_INFO) {
      const card = document.createElement('div');
      card.className = 'game-card-grid';
      card.dataset.game = g.name;
      card.style.setProperty('--game-color', g.color);
      card.innerHTML = `
        <div class="gcg-icon">${g.icon}</div>
        <div class="gcg-name">${g.label}</div>
        <div class="gcg-desc">${_esc(g.desc)}</div>
        <div class="gcg-players">${g.minPlayers}–${g.maxPlayers} players</div>
      `;
      card.addEventListener('click', () => _selectGame(g.name));
      container.appendChild(card);
    }
  }

  function _selectGame(gameName) {
    if (!store.isHost) return;
    selectedGame = gameName;
    pendingSettings = {};
    document.querySelectorAll('.game-card-grid').forEach(c =>
      c.classList.toggle('game-card-grid--selected', c.dataset.game === gameName)
    );
    ws.send('room:select-game', { gameName });
    document.body.dataset.game = gameName;
    _renderSettings(gameName);

    const startBtn = document.getElementById('btn-start-game');
    if (startBtn) startBtn.disabled = store.players?.length < 2;
  }

  function _renderSettings(gameName) {
    const panel = document.getElementById('game-settings-panel');
    if (!panel) return;
    const info = GAME_INFO.find(g => g.name === gameName);
    if (!info || !info.settings.length) { panel.innerHTML = ''; return; }

    panel.innerHTML = `<div class="settings-title">Game Settings</div>` +
      info.settings.map(s => {
        const opts = s.options.map((v, i) =>
          `<option value="${v}"${v === s.default ? ' selected' : ''}>${s.labels ? s.labels[i] : v}</option>`
        ).join('');
        return `<div class="setting-row">
          <label class="setting-label">${s.label}</label>
          <select class="setting-select" data-key="${s.key}">${opts}</select>
        </div>`;
      }).join('');

    panel.querySelectorAll('.setting-select').forEach(sel => {
      // Set default
      pendingSettings[sel.dataset.key] = sel.value;
      sel.addEventListener('change', () => {
        pendingSettings[sel.dataset.key] = sel.value;
        ws.send('room:update-settings', { settings: pendingSettings });
      });
    });
  }

  function _bindRoomCode() {
    const btn = document.getElementById('btn-copy-code');
    if (btn) {
      btn.addEventListener('click', () => {
        const url = `${location.origin}/?join=${store.roomCode}`;
        if (navigator.share) {
          navigator.share({ title: 'Join my ROOMBLAST room!', url }).catch(() => {});
        } else {
          navigator.clipboard?.writeText(url).catch(() => {});
          btn.textContent = 'Copied!';
          setTimeout(() => { btn.textContent = 'Copy Link'; }, 1500);
        }
      });
    }
  }

  function renderPlayers(players) {
    const list = document.getElementById('player-list');
    if (!list) return;
    list.innerHTML = '';
    const countEl = document.getElementById('player-count');
    if (countEl) countEl.textContent = players.length;

    for (const p of players) {
      const card = document.createElement('div');
      card.className = 'player-card' + (p.connectionStatus === 'disconnected' ? ' player-card--disconnected' : '');
      const avatar = AVATARS[p.avatarId] || AVATARS[0];
      const isMe = p.id === store.playerId;
      card.innerHTML = `
        <div class="player-card__avatar">${avatar.emoji}</div>
        <div class="player-card__name">${_esc(p.name)}${isMe ? ' <span class="you-badge">You</span>' : ''}${p.isHost ? ' <span class="host-badge">👑</span>' : ''}</div>
        <div class="player-card__score">${p.score || 0} pts</div>
        ${p.isReady ? '<div class="player-card__ready">✓</div>' : ''}
      `;
      if (isMe) {
        card.addEventListener('click', () => ws.send('room:ready-toggle', {}));
        card.style.cursor = 'pointer';
        card.title = 'Click to toggle ready';
      }
      list.appendChild(card);
    }

    const hostControls = document.getElementById('host-controls');
    if (hostControls) hostControls.style.display = store.isHost ? '' : 'none';

    const startBtn = document.getElementById('btn-start-game');
    if (startBtn) startBtn.disabled = !selectedGame || players.length < 2;
  }

  function setRoomCode(code) {
    const el = document.getElementById('room-code-display');
    if (el) el.textContent = code;
    _generateQR(code);
  }

  function _generateQR(code) {
    const url = `${location.origin}/?join=${code}`;
    const el = document.getElementById('qr-container');
    if (!el) return;
    if (typeof qrcode !== 'undefined') {
      try {
        const qr = qrcode(0, 'M');
        qr.addData(url);
        qr.make();
        const mc = qr.getModuleCount();
        let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 ${mc} ${mc}" shape-rendering="crispEdges">`;
        svg += `<rect width="${mc}" height="${mc}" fill="#fff"/>`;
        for (let r = 0; r < mc; r++)
          for (let c = 0; c < mc; c++)
            if (qr.isDark(r, c)) svg += `<rect x="${c}" y="${r}" width="1" height="1" fill="#0f0f13"/>`;
        svg += '</svg>';
        el.innerHTML = `<a href="${_esc(url)}" target="_blank" class="qr-link" title="Scan to join">${svg}</a><div class="qr-url">${_esc(url)}</div>`;
        return;
      } catch { /* fall through */ }
    }
    el.innerHTML = `<div class="qr-placeholder"><a href="${_esc(url)}" target="_blank">${_esc(url)}</a></div>`;
  }

  function _esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function onGameSelected(gameName) {
    selectedGame = gameName;
    document.querySelectorAll('.game-card-grid').forEach(c =>
      c.classList.toggle('game-card-grid--selected', c.dataset.game === gameName)
    );
    document.body.dataset.game = gameName;
    if (store.isHost) _renderSettings(gameName);
  }

  function reset() {
    selectedGame = null;
    pendingSettings = {};
    document.querySelectorAll('.game-card-grid').forEach(c => c.classList.remove('game-card-grid--selected'));
    const startBtn = document.getElementById('btn-start-game');
    if (startBtn) startBtn.disabled = true;
    const panel = document.getElementById('game-settings-panel');
    if (panel) panel.innerHTML = '';
  }

  return { init, renderPlayers, setRoomCode, onGameSelected, reset };
})();
