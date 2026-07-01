'use strict';

const worduelGame = (() => {
  let _handlers = [], _answered = false, _correctIndex = null;

  function init(container) {
    container.innerHTML = `<div class="worduel" id="wd-root"><div id="wd-content"></div></div>`;
  }

  function onRoundStart(data) {
    _answered = false;
    _correctIndex = null;
    const root = document.getElementById('wd-content');
    if (!root) return;

    let timer = Math.ceil((data.duration || 15000) / 1000);
    root.innerHTML = `
      <div class="wd-round">Round ${data.round} / ${data.totalRounds}</div>
      <div class="wd-timer" id="wd-timer">${timer}s</div>
      <div class="wd-word">${_esc(data.word)}</div>
      <p class="wd-instruct">Which definition is correct?</p>
      <div class="wd-options" id="wd-options">
        ${data.options.map((opt, i) => `
          <button class="wd-opt-btn" data-idx="${i}">${_esc(opt)}</button>
        `).join('')}
      </div>
      <div id="wd-feedback" class="wd-feedback"></div>
    `;

    document.querySelectorAll('.wd-opt-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (_answered) return;
        _answered = true;
        const idx = parseInt(btn.dataset.idx, 10);
        ws.send('game:player-action', { actionType: 'answer', actionData: { index: idx } });
        document.querySelectorAll('.wd-opt-btn').forEach(b => b.disabled = true);
        btn.classList.add('wd-opt-btn--selected');
      });
    });

    const timerInterval = setInterval(() => {
      timer--;
      const el = document.getElementById('wd-timer');
      if (el) el.textContent = `${Math.max(0, timer)}s`;
      if (timer <= 0) clearInterval(timerInterval);
    }, 1000);
  }

  function onRoundEnd(data) {
    _correctIndex = data.correctIndex;
    document.querySelectorAll('.wd-opt-btn').forEach((btn, i) => {
      if (i === data.correctIndex) btn.classList.add('wd-opt-btn--correct');
      else btn.classList.add('wd-opt-btn--wrong');
      btn.disabled = true;
    });
    const fb = document.getElementById('wd-feedback');
    if (fb) fb.textContent = `"${data.word}" means: ${data.correctDef}`;
  }

  function onAction(data) {
    if (data.actionType === 'answered') {
      const fb = document.getElementById('wd-feedback');
      if (fb && data.actionData.playerId !== store.playerId) {
        fb.textContent = `${_esc(data.actionData.playerName)} answered ${data.actionData.correct ? '✅' : '❌'}`;
      }
    }
  }

  function mount() {
    const h1 = p => onRoundStart(p);
    const h2 = p => onRoundEnd(p);
    const h3 = p => onAction(p);
    ws.on('game:round-start', h1);
    ws.on('game:round-end', h2);
    ws.on('game:player-action', h3);
    _handlers = [['game:round-start', h1], ['game:round-end', h2], ['game:player-action', h3]];
  }

  function unmount() {
    for (const [t, h] of _handlers) ws.off(t, h);
    _handlers = [];
    _answered = false;
  }

  function _esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  return { init, mount, unmount };
})();
