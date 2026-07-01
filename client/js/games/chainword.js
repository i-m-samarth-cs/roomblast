'use strict';

const chainwordGame = (() => {
  let _handlers = [], _chain = [], _phase = 'playing', _windowOpen = false;

  function init(container) {
    container.innerHTML = `
      <div class="chainword">
        <div class="cw-header">
          <span id="cw-breaks"></span>
          <span id="cw-status"></span>
        </div>
        <div class="cw-chain-wrap">
          <div id="cw-chain" class="cw-chain"></div>
        </div>
        <div id="cw-pending" class="cw-pending hidden"></div>
        <div class="cw-input-row" id="cw-input-row">
          <input id="cw-word-input" type="text" placeholder="Type an associated word…" maxlength="30" autocomplete="off">
          <button id="cw-submit" class="btn-primary">Submit</button>
        </div>
        <div id="cw-challenge-area" class="cw-challenge-area hidden">
          <p id="cw-challenge-prompt"></p>
          <div class="cw-vote-btns">
            <button id="cw-accept" class="btn-primary">✓ Accepts</button>
            <button id="cw-reject" class="btn-danger">✗ Rejects</button>
          </div>
          <div id="cw-countdown" class="cw-countdown"></div>
        </div>
        <div id="cw-result" class="cw-result hidden"></div>
      </div>
    `;

    document.getElementById('cw-submit')?.addEventListener('click', _submitWord);
    document.getElementById('cw-word-input')?.addEventListener('keydown', e => { if (e.key === 'Enter') _submitWord(); });
    document.getElementById('cw-accept')?.addEventListener('click', () => _vote(true));
    document.getElementById('cw-reject')?.addEventListener('click', () => _vote(false));
  }

  function _submitWord() {
    if (!_windowOpen || _phase !== 'playing') return;
    const input = document.getElementById('cw-word-input');
    const word = input?.value.trim();
    if (!word) return;
    ws.send('game:player-action', { actionType: 'submit-word', actionData: { word } });
    if (input) input.value = '';
  }

  function _vote(accepts) {
    ws.send('game:player-action', { actionType: 'challenge-vote', actionData: { accepts } });
    document.getElementById('cw-accept').disabled = true;
    document.getElementById('cw-reject').disabled = true;
  }

  function _renderChain(chain) {
    const el = document.getElementById('cw-chain');
    if (!el) return;
    el.innerHTML = chain.map((w, i) => `<span class="cw-word${i === chain.length - 1 ? ' cw-word--latest' : ''}">${_esc(w)}</span>`).join('<span class="cw-arrow">→</span>');
    el.scrollLeft = el.scrollWidth;
  }

  function onStateUpdate(gs) {
    store.update({ gameState: gs });
    _phase = gs.phase;

    if (gs.phase === 'playing') {
      _windowOpen = true;
      if (gs.chain) { _chain = gs.chain; _renderChain(_chain); }
      document.getElementById('cw-input-row')?.classList.remove('hidden');
      document.getElementById('cw-challenge-area')?.classList.add('hidden');
      const statusEl = document.getElementById('cw-status');
      if (statusEl) statusEl.textContent = '⚡ Window open — submit now!';
    }

    if (gs.phase === 'challenge') {
      _windowOpen = false;
      if (gs.chain) { _chain = gs.chain; _renderChain(_chain); }
      document.getElementById('cw-input-row')?.classList.add('hidden');

      const area = document.getElementById('cw-challenge-area');
      area?.classList.remove('hidden');
      const prompt = document.getElementById('cw-challenge-prompt');
      if (prompt) {
        const isPending = store.playerId === gs.pendingPlayerId;
        prompt.textContent = isPending
          ? `You submitted "${gs.pendingWord}". Does it connect?`
          : `${_esc(gs.pendingPlayerName)} submitted "${_esc(gs.pendingWord)}". Does it connect${gs.isDuplicate ? ' (it\'s already in the chain!)' : ''}?`;
      }
      if (gs.pendingPlayerId === store.playerId) {
        document.getElementById('cw-accept').disabled = true;
        document.getElementById('cw-reject').disabled = true;
      } else {
        document.getElementById('cw-accept').disabled = false;
        document.getElementById('cw-reject').disabled = false;
      }

      if (typeof gs.countdownMs === 'number') {
        document.getElementById('cw-countdown').textContent = `${Math.ceil(gs.countdownMs / 1000)}s`;
      }
    }

    if (gs.phase === 'win' || gs.phase === 'end') {
      _windowOpen = false;
      document.getElementById('cw-input-row')?.classList.add('hidden');
      document.getElementById('cw-challenge-area')?.classList.add('hidden');
      const result = document.getElementById('cw-result');
      if (result) {
        result.classList.remove('hidden');
        result.innerHTML = gs.phase === 'win'
          ? `🏆 Chain reached ${gs.chain?.length} words! Everyone wins 500 pts!`
          : `💥 3 chain breaks — game over! Chain length: ${gs.chain?.length || 0}`;
      }
    }

    const breaksEl = document.getElementById('cw-breaks');
    if (breaksEl && gs.breaks !== undefined) {
      breaksEl.textContent = `💥 Breaks: ${gs.breaks} / 3`;
    }
  }

  function onRoundEnd(data) {
    // After a word is resolved, re-open the submission window
    _phase = 'playing';
    _windowOpen = true;

    if (data.chain) { _chain = data.chain; _renderChain(_chain); }

    // Re-enable input
    document.getElementById('cw-input-row')?.classList.remove('hidden');
    document.getElementById('cw-challenge-area')?.classList.add('hidden');

    // Re-enable vote buttons for next round
    const acceptBtn = document.getElementById('cw-accept');
    const rejectBtn = document.getElementById('cw-reject');
    if (acceptBtn) acceptBtn.disabled = false;
    if (rejectBtn) rejectBtn.disabled = false;

    const result = document.getElementById('cw-result');
    if (result) {
      result.classList.remove('hidden');
      const submitterName = data.playerName || store.players.find(p => p.id === data.playerId)?.name || 'Unknown';
      if (data.accepted) {
        result.innerHTML = `✅ <strong>${_esc(submitterName)}</strong> added "<strong>${_esc(data.word)}</strong>" +${data.points} pts`;
      } else {
        result.innerHTML = `❌ "<strong>${_esc(data.word)}</strong>" ${data.reason === 'duplicate' ? 'is a duplicate!' : 'was rejected!'} (-100 pts)`;
      }
      setTimeout(() => result.classList.add('hidden'), 2500);
    }

    const breaksEl = document.getElementById('cw-breaks');
    if (breaksEl) breaksEl.textContent = `💥 Breaks: ${data.breaks} / 3`;

    const statusEl = document.getElementById('cw-status');
    if (statusEl) statusEl.textContent = '⚡ Window open — submit now!';
  }

  function onAction(data) {
    if (data.actionType === 'challenge-vote') {
      // show who voted
    }
    if (data.actionType === 'timeout-break') {
      const el = document.getElementById('cw-status');
      if (el) el.textContent = `⏰ Time's up — chain break! (${data.actionData.breaks}/3)`;
    }
    if (data.actionType === 'submission-too-late') {
      const el = document.getElementById('cw-status');
      if (el) el.textContent = `⚡ Too slow! Window closed.`;
    }
  }

  function mount() {
    const h1 = p => onStateUpdate(p.gameState);
    const h2 = p => onRoundEnd(p);
    const h3 = p => onAction(p);
    ws.on('game:state-update', h1);
    ws.on('game:round-end', h2);
    ws.on('game:player-action', h3);
    _handlers = [['game:state-update', h1], ['game:round-end', h2], ['game:player-action', h3]];
  }

  function unmount() {
    for (const [t, h] of _handlers) ws.off(t, h);
    _handlers = [];
  }

  function _esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  return { init, mount, unmount };
})();
