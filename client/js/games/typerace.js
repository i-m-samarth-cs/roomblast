'use strict';

const typeraceGame = (() => {
  let _handlers = [], _sentence = '', _startTime = 0, _finished = false;

  function init(container) {
    container.innerHTML = `
      <div class="typerace">
        <div id="tr-header" class="tr-header">Get ready…</div>
        <div id="tr-sentence" class="tr-sentence"></div>
        <div id="tr-input-wrap" class="tr-input-wrap">
          <input id="tr-input" type="text" placeholder="Start typing when the sentence appears…" autocomplete="off" spellcheck="false" autocorrect="off" disabled>
        </div>
        <div id="tr-wpm" class="tr-wpm"></div>
        <div id="tr-results" class="tr-results"></div>
      </div>
    `;
    document.getElementById('tr-input')?.addEventListener('input', _onInput);
  }

  function _onInput() {
    const input = document.getElementById('tr-input');
    const typed = input?.value || '';
    const sentEl = document.getElementById('tr-sentence');

    // Colour characters as typed
    let html = '';
    for (let i = 0; i < _sentence.length; i++) {
      if (i < typed.length) {
        const match = typed[i] === _sentence[i];
        html += `<span class="${match ? 'tr-correct' : 'tr-wrong'}">${_esc(_sentence[i])}</span>`;
      } else if (i === typed.length) {
        html += `<span class="tr-cursor">${_esc(_sentence[i])}</span>`;
      } else {
        html += `<span>${_esc(_sentence[i])}</span>`;
      }
    }
    if (sentEl) sentEl.innerHTML = html;

    if (typed === _sentence && !_finished) {
      _finished = true;
      const elapsed = (Date.now() - _startTime) / 60000; // minutes
      const words = _sentence.split(' ').length;
      const wpm = Math.round(words / elapsed);
      if (input) input.disabled = true;
      ws.send('game:player-action', { actionType: 'finished', actionData: { wpm } });
      document.getElementById('tr-wpm').textContent = `✅ Finished! ${wpm} WPM`;
    }
  }

  function onRoundStart(data) {
    _sentence = data.sentence;
    _finished = false;
    _startTime = 0;

    const header = document.getElementById('tr-header');
    const sentEl = document.getElementById('tr-sentence');
    const input = document.getElementById('tr-input');
    const resultsEl = document.getElementById('tr-results');
    const wpmEl = document.getElementById('tr-wpm');

    if (header) header.textContent = `Round ${data.round} / ${data.totalRounds} — Ready?`;
    if (sentEl) sentEl.textContent = '…';
    if (input) { input.value = ''; input.disabled = true; }
    if (resultsEl) resultsEl.innerHTML = '';
    if (wpmEl) wpmEl.textContent = '';

    // 2s countdown then reveal sentence
    let countdown = 3;
    const tick = setInterval(() => {
      countdown--;
      if (header) header.textContent = countdown > 0 ? `Starting in ${countdown}…` : 'GO!';
      if (countdown <= 0) {
        clearInterval(tick);
        if (sentEl) sentEl.textContent = _sentence;
        if (input) { input.disabled = false; input.focus(); }
        _startTime = Date.now();
      }
    }, 1000);
  }

  function onRoundEnd(data) {
    const resultsEl = document.getElementById('tr-results');
    if (!resultsEl) return;
    resultsEl.innerHTML = `<div class="tr-result-header">Round ${data.round} Results</div>` +
      (data.finishes || []).map(f =>
        `<div class="tr-result-row"><span class="tr-place">#${f.place}</span><span>${_esc(f.name || '?')}</span><span class="tr-wpm-badge">${f.wpm} WPM</span></div>`
      ).join('');
  }

  function onAction(data) {
    if (data.actionType === 'player-finished') {
      const header = document.getElementById('tr-header');
      if (header) header.textContent = `${_esc(data.actionData.playerName)} finished! ${data.actionData.wpm} WPM`;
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
    _finished = false;
  }

  function _esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  return { init, mount, unmount };
})();
