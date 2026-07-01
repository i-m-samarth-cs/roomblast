'use strict';

const echomindGame = (() => {
  let _handlers = [], _myPositions = [], _sequence = [], _submitted = false;

  function init(container) {
    container.innerHTML = `<div class="echomind" id="em-root"><div id="em-content"></div></div>`;
  }

  function _renderShow(gs) {
    const root = document.getElementById('em-content');
    root.innerHTML = `
      <div class="em-header">Round ${gs.round || '?'} / ${gs.totalRounds || 5} — Memorise!</div>
      <div class="em-sequence" id="em-sequence">${gs.sequence.map(item => `<span class="em-item">${item}</span>`).join('')}</div>
      <p class="em-hint">Remember the order — it disappears in ${Math.ceil((gs.showDuration || 4000) / 1000)}s!</p>
    `;
    _sequence = gs.sequence;
  }

  function _renderChat(gs) {
    const root = document.getElementById('em-content');
    root.innerHTML = `
      <div class="em-header">Coordinate — no position words!</div>
      <div class="em-grid-wrap">
        <div id="em-grid" class="em-grid"></div>
      </div>
      <div class="em-chat-area">
        <div id="em-chat-messages" class="em-chat-messages"></div>
        <div class="em-chat-input-row">
          <input id="em-chat-input" type="text" maxlength="150" placeholder="Chat (no position words)…" autocomplete="off">
          <button id="em-chat-send" class="btn-secondary">Send</button>
        </div>
      </div>
      <div class="em-my-slots" id="em-my-slots"></div>
      <button id="em-submit-btn" class="btn-primary">Submit My Positions</button>
    `;

    document.getElementById('em-chat-send')?.addEventListener('click', _sendChat);
    document.getElementById('em-chat-input')?.addEventListener('keydown', e => { if (e.key === 'Enter') _sendChat(); });
    document.getElementById('em-submit-btn')?.addEventListener('click', _submitSequence);

    _renderGrid({});
    _renderMySlots();
  }

  function _renderGrid(submissions) {
    const grid = document.getElementById('em-grid');
    if (!grid) return;
    const len = _sequence.length || 6;
    grid.innerHTML = '';
    for (let i = 0; i < len; i++) {
      const cell = document.createElement('div');
      cell.className = 'em-cell';
      cell.dataset.pos = i;
      const owner = _myPositions.includes(i);
      cell.classList.toggle('em-cell--mine', owner);
      // Find what's placed here
      let placed = null;
      for (const subs of Object.values(submissions)) {
        if (subs[i]) { placed = subs[i]; break; }
      }
      cell.textContent = placed || (owner ? '?' : '');
      grid.appendChild(cell);
    }
  }

  function _renderMySlots() {
    const el = document.getElementById('em-my-slots');
    if (!el) return;
    el.innerHTML = `<p>Your positions: ${_myPositions.map(p => `<strong>#${p + 1}</strong>`).join(', ')}</p>
      <div class="em-slot-inputs" id="em-slot-inputs">
        ${_myPositions.map(pos => `
          <label>Position ${pos + 1}:
            <select class="em-item-select" data-pos="${pos}">
              <option value="">-- pick --</option>
              ${['🍎','🍊','🍋','🍇','🍓','🍉','🍑','🍒','⭐','🌙','☀️','❄️','🔥','💧','🌿','🌸','🐶','🐱','🐸','🦁','🐧','🦋','🐢','🦊'].map(i => `<option value="${i}">${i}</option>`).join('')}
            </select>
          </label>
        `).join('')}
      </div>`;
  }

  function _sendChat() {
    const input = document.getElementById('em-chat-input');
    const text = input?.value.trim();
    if (!text) return;
    ws.send('game:player-action', { actionType: 'chat-message', actionData: { text } });
    if (input) input.value = '';
  }

  function _submitSequence() {
    if (_submitted) return;
    const subs = {};
    document.querySelectorAll('.em-item-select').forEach(sel => {
      const pos = parseInt(sel.dataset.pos, 10);
      if (sel.value) subs[pos] = sel.value;
    });
    _submitted = true;
    ws.send('game:player-action', { actionType: 'submit-sequence', actionData: { submissions: subs } });
    document.getElementById('em-submit-btn').disabled = true;
  }

  function _renderVoting(gs) {
    const root = document.getElementById('em-content');
    const seqEl = gs.original.map((item, i) => {
      const correct = gs.reconstructed[i] === item;
      const reconstructed = gs.reconstructed[i] || '❓';
      return `<span class="em-compare${correct ? ' em-compare--correct' : ' em-compare--wrong'}">${item}→${reconstructed}</span>`;
    }).join(' ');

    root.innerHTML = `
      <div class="em-header">${gs.allCorrect ? '🎉 Perfect!' : `${gs.correctCount}/${gs.totalCount} correct`}</div>
      <div class="em-seq-compare">${seqEl}</div>
      ${gs.allCorrect ? `<p class="em-pts-earned">Everyone earns ${gs.pointsEarned} pts!</p>` : ''}
      <h3>Who contributed most?</h3>
      <div class="em-vote-grid">
        ${(gs.players || []).map(p => `
          <button class="em-vote-btn" data-id="${p.id}">
            <span>${AVATARS[p.avatarId]?.emoji || '?'}</span>
            <span>${_esc(p.name)}</span>
          </button>
        `).join('')}
      </div>
    `;

    document.querySelectorAll('.em-vote-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.em-vote-btn').forEach(b => b.disabled = true);
        btn.classList.add('em-vote-btn--selected');
        ws.send('game:player-action', { actionType: 'vote-contributor', actionData: { targetId: btn.dataset.id } });
      });
    });
  }

  function _renderRoundEnd(data) {
    const root = document.getElementById('em-content');
    const mvpName = data.mvpName || 'No one';
    root.innerHTML = `
      <div class="em-round-end">
        <h2>Round ${data.round} done!</h2>
        <p>MVP: <strong>${_esc(mvpName)}</strong> +150 pts ⭐</p>
        <div class="em-scores">${_renderMiniScores(data.scores)}</div>
        <p class="em-next-hint">Next round starting…</p>
      </div>
    `;
  }

  function _renderMiniScores(scores) {
    if (!scores) return '';
    return Object.values(scores).sort((a, b) => b.gameScore - a.gameScore)
      .map(s => `<div class="em-score-row">${_esc(s.name)} — ${s.gameScore} pts</div>`).join('');
  }

  function onStateUpdate(gs) {
    store.update({ gameState: gs });
    if (gs.phase === 'show') { _submitted = false; _renderShow(gs); }
    if (gs.phase === 'chat') { _submitted = false; _renderChat(gs); }
    if (gs.phase === 'voting') _renderVoting(gs);
  }

  function onRoundStart(data) {
    _submitted = false;
    const root = document.getElementById('em-content');
    if (root) root.innerHTML = `<div class="em-header">Round ${data.round} / ${data.totalRounds} — Get ready!</div>`;
  }

  function onRoundEnd(data) {
    _renderRoundEnd(data);
  }

  function onAction(data) {
    if (data.actionType === 'your-positions') {
      _myPositions = data.actionData.positions;
      _renderMySlots();
    }
    if (data.actionType === 'chat') {
      const messages = document.getElementById('em-chat-messages');
      if (messages) {
        const div = document.createElement('div');
        div.className = 'em-chat-msg';
        div.innerHTML = `<strong>${_esc(data.actionData.playerName)}:</strong> ${_esc(data.actionData.text)}`;
        messages.appendChild(div);
        messages.scrollTop = messages.scrollHeight;
      }
    }
    if (data.actionType === 'sequence-submitted') {
      const el = document.getElementById('em-submit-btn');
      if (data.actionData.playerId !== store.playerId && el) {
        const p = store.players.find(pl => pl.id === data.actionData.playerId);
        if (p) {
          const note = document.createElement('span');
          note.className = 'em-submitted-note';
          note.textContent = `${AVATARS[p.avatarId]?.emoji || '?'} submitted`;
          document.getElementById('em-slot-inputs')?.appendChild(note);
        }
      }
    }
    if (data.actionType === 'contribution-voted') {
      // presence indicator
    }
  }

  function mount() {
    const h1 = p => onStateUpdate(p.gameState);
    const h2 = p => onRoundStart(p);
    const h3 = p => onRoundEnd(p);
    const h4 = p => onAction(p);
    ws.on('game:state-update', h1);
    ws.on('game:round-start', h2);
    ws.on('game:round-end', h3);
    ws.on('game:player-action', h4);
    _handlers = [['game:state-update', h1], ['game:round-start', h2], ['game:round-end', h3], ['game:player-action', h4]];
  }

  function unmount() {
    for (const [t, h] of _handlers) ws.off(t, h);
    _handlers = [];
    _myPositions = [];
  }

  function _esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  return { init, mount, unmount };
})();
