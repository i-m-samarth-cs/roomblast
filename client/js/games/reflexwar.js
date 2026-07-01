'use strict';

const reflexwarGame = (() => {
  let _handlers = [], _currentStimulus = null, _tapped = false, _rttStart = null;

  function init(container) {
    container.innerHTML = `
      <div class="reflexwar">
        <div class="rw-header">
          <span id="rw-round"></span>
          <span id="rw-stimulus-count"></span>
          <span id="rw-score"></span>
        </div>
        <div id="rw-stimulus" class="rw-stimulus rw-idle">
          <div id="rw-stimulus-inner" class="rw-stimulus-inner">
            <span id="rw-hint">Get ready…</span>
          </div>
        </div>
        <div id="rw-feedback" class="rw-feedback"></div>
        <div class="rw-instructions">
          <span class="rw-rule rw-rule--green">🟢 Green = TAP FAST</span>
          <span class="rw-rule rw-rule--red">🔴 Red = DON'T TAP</span>
          <span class="rw-rule rw-rule--shape">🔷 Shape = TAP if same as before</span>
        </div>
      </div>
    `;

    const stimEl = document.getElementById('rw-stimulus');
    stimEl?.addEventListener('click', _handleTap);
    stimEl?.addEventListener('touchstart', e => { e.preventDefault(); _handleTap(); }, { passive: false });

    // RTT measurement loop
    setInterval(() => {
      _rttStart = Date.now();
      ws.send('game:player-action', { actionType: 'pong-rtt', actionData: { clientTimestamp: _rttStart } });
    }, 5000);
  }

  function _handleTap() {
    if (!_currentStimulus || _tapped) return;
    _tapped = true;
    ws.send('game:player-action', { actionType: 'tap', actionData: { timestamp: Date.now() } });
  }

  function onRoundStart(data) {
    const el = document.getElementById('rw-round');
    if (el) el.textContent = `Round ${data.round} / ${data.totalRounds}`;
    const hint = document.getElementById('rw-hint');
    if (hint) hint.textContent = 'Round starting…';
    _setIdle();
  }

  function onStateUpdate(gs) {
    store.update({ gameState: gs });

    if (gs.phase === 'stimulus') {
      _currentStimulus = gs.stimulus;
      _tapped = false;
      _showStimulus(gs.stimulus);
    }

    if (gs.phase === 'idle') {
      _currentStimulus = null;
      _setIdle();
      const el = document.getElementById('rw-stimulus-count');
      if (el) el.textContent = `Stimulus ${gs.stimulusIndex} / 20`;
    }
  }

  function _showStimulus(stim) {
    const el = document.getElementById('rw-stimulus');
    const inner = document.getElementById('rw-stimulus-inner');
    const hint = document.getElementById('rw-hint');
    el?.classList.remove('rw-idle', 'rw-green', 'rw-red', 'rw-shape');

    if (stim.type === 'green') {
      el?.classList.add('rw-green');
      if (hint) hint.textContent = '🟢 TAP!';
    } else if (stim.type === 'red') {
      el?.classList.add('rw-red');
      if (hint) hint.textContent = '🔴 STOP!';
    } else if (stim.type === 'shape') {
      el?.classList.add('rw-shape');
      const shapes = { circle: '⬤', square: '■', triangle: '▲', diamond: '◆' };
      const prevShapes = { circle: '⬤', square: '■', triangle: '▲', diamond: '◆' };
      if (hint) hint.innerHTML = `
        <span class="rw-shape-prev">${stim.prevShape ? prevShapes[stim.prevShape] : '?'}</span>
        <span class="rw-shape-arrow">→</span>
        <span class="rw-shape-now">${shapes[stim.shape] || '?'}</span>
      `;
    }
  }

  function _setIdle() {
    const el = document.getElementById('rw-stimulus');
    el?.classList.remove('rw-green', 'rw-red', 'rw-shape');
    el?.classList.add('rw-idle');
    const hint = document.getElementById('rw-hint');
    if (hint) hint.textContent = 'Wait…';
  }

  function onActionResult(data) {
    const fb = document.getElementById('rw-feedback');
    if (!fb) return;
    fb.className = 'rw-feedback ' + (data.correct ? 'rw-feedback--correct' : 'rw-feedback--wrong');
    fb.textContent = data.correct
      ? `✅ +${data.points} (${data.reactionMs}ms)`
      : `❌ ${data.points} pts`;
    setTimeout(() => { fb.textContent = ''; }, 1500);

    const scoreEl = document.getElementById('rw-score');
    const self = store.getSelf();
    if (scoreEl && self) scoreEl.textContent = `Score: ${self.score || 0}`;
  }

  function onScoreUpdate(data) {
    const self = store.players.find(p => p.id === store.playerId);
    if (self && data.scores?.[self.id]) self.score = data.scores[self.id].gameScore;
    const el = document.getElementById('rw-score');
    if (el) el.textContent = `Score: ${data.scores?.[store.playerId]?.gameScore || 0}`;
  }

  function mount() {
    const h1 = p => onRoundStart(p);
    const h2 = p => onStateUpdate(p.gameState);
    const h3 = p => onActionResult(p);
    const h4 = p => onScoreUpdate(p);
    ws.on('game:round-start', h1);
    ws.on('game:state-update', h2);
    ws.on('game:action-result', h3);
    ws.on('game:score-update', h4);
    _handlers = [['game:round-start', h1], ['game:state-update', h2], ['game:action-result', h3], ['game:score-update', h4]];
  }

  function unmount() {
    for (const [t, h] of _handlers) ws.off(t, h);
    _handlers = [];
    _currentStimulus = null;
  }

  return { init, mount, unmount };
})();
