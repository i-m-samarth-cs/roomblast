'use strict';

const GAME_INFO = [
  { name: 'voltdraw',  label: 'VoltDraw',  icon: '🎨', desc: 'Draw with a twist. Guess the subject.',     minPlayers: 2, maxPlayers: 8 },
  { name: 'truthbomb', label: 'TruthBomb', icon: '💣', desc: 'Real facts, fake suspects. Can you tell?',  minPlayers: 3, maxPlayers: 8 },
  { name: 'chainword', label: 'ChainWord', icon: '🔗', desc: 'Race to extend the word chain. Sabotage!', minPlayers: 2, maxPlayers: 6 },
  { name: 'reflexwar', label: 'ReflexWar', icon: '⚡', desc: 'Tap fast. But only when you should.',       minPlayers: 2, maxPlayers: 8 },
  { name: 'alibi',     label: 'Alibi',     icon: '🕵️', desc: 'Someone is the Suspect. Find them.',        minPlayers: 4, maxPlayers: 8 },
  { name: 'echomind',  label: 'EchoMind',  icon: '🧠', desc: 'Remember together. Coordinate to win.',    minPlayers: 2, maxPlayers: 6 },
];

const lobby = (() => {
  let selectedGame = null;

  function init() {
    _renderGameSelector();
    _bindRoomCode();
  }

  function _renderGameSelector() {
    const container = document.getElementById('game-selector');
    container.innerHTML = '';
    for (const g of GAME_INFO) {
      const card = document.createElement('div');
      card.className = 'game-card';
      card.dataset.game = g.name;
      card.innerHTML = `<span class="game-card__icon">${g.icon}</span><strong class="game-card__label">${g.label}</strong><span class="game-card__players">${g.minPlayers}–${g.maxPlayers} players</span><p class="game-card__desc">${g.desc}</p>`;
      card.addEventListener('click', () => _selectGame(g.name));
      container.appendChild(card);
    }
  }

  function _selectGame(gameName) {
    if (!store.isHost) return;
    selectedGame = gameName;
    document.querySelectorAll('.game-card').forEach(c => c.classList.toggle('game-card--selected', c.dataset.game === gameName));
    document.getElementById('btn-start-game').disabled = false;
    ws.send('room:select-game', { gameName });
    document.body.dataset.game = gameName;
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
    list.innerHTML = '';

    // Update player count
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
        ${p.isReady ? '<div class="player-card__ready">✓ Ready</div>' : ''}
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
    if (startBtn) {
      // Host can start if a game is selected and there are at least 2 players
      startBtn.disabled = !selectedGame || players.length < 2;
    }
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

    // Use qrcode-generator if available, otherwise show a copyable link
    if (typeof qrcode !== 'undefined') {
      try {
        const qr = qrcode(0, 'M');
        qr.addData(url);
        qr.make();
        // Render as SVG via table cells → clean inline SVG
        const size = 120;
        const moduleCount = qr.getModuleCount();
        const cellSize = Math.floor(size / moduleCount);
        const actualSize = cellSize * moduleCount;
        let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${actualSize}" height="${actualSize}" viewBox="0 0 ${moduleCount} ${moduleCount}" shape-rendering="crispEdges">`;
        svg += `<rect width="${moduleCount}" height="${moduleCount}" fill="#fff"/>`;
        for (let r = 0; r < moduleCount; r++) {
          for (let c = 0; c < moduleCount; c++) {
            if (qr.isDark(r, c)) {
              svg += `<rect x="${c}" y="${r}" width="1" height="1" fill="#0f0f13"/>`;
            }
          }
        }
        svg += '</svg>';
        el.innerHTML = `
          <a href="${_esc(url)}" target="_blank" title="Scan to join" class="qr-link">
            ${svg}
          </a>
          <div class="qr-url">${_esc(url)}</div>
        `;
        return;
      } catch (e) { /* fall through */ }
    }

    // Fallback: plain link
    el.innerHTML = `<div class="qr-placeholder"><a href="${_esc(url)}" target="_blank">${_esc(url)}</a></div>`;
  }

  function _esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function onGameSelected(gameName) {
    selectedGame = gameName;
    document.querySelectorAll('.game-card').forEach(c => c.classList.toggle('game-card--selected', c.dataset.game === gameName));
    document.body.dataset.game = gameName;
  }

  function reset() {
    selectedGame = null;
    document.querySelectorAll('.game-card').forEach(c => c.classList.remove('game-card--selected'));
    const startBtn = document.getElementById('btn-start-game');
    if (startBtn) startBtn.disabled = true;
  }

  return { init, renderPlayers, setRoomCode, onGameSelected, reset };
})();
