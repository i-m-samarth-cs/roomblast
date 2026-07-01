'use strict';

const truthbombGame = (() => {
  let _handlers = [], _phase = 'questionnaire', _hasVoted = false;

  function init(container) {
    container.innerHTML = `<div class="truthbomb" id="tb-root"><div id="tb-content"></div></div>`;
  }

  function _renderQuestionnaire(questions, duration) {
    _phase = 'questionnaire';
    const root = document.getElementById('tb-content');
    root.innerHTML = `
      <h2 class="tb-heading">Answer These Questions Honestly</h2>
      <p class="tb-sub">Your answers become facts — and fakes — in the game.</p>
      <form id="tb-form">
        ${questions.map(q => `
          <div class="tb-question">
            <label>${_esc(q.text)}</label>
            <input type="text" name="${_esc(q.id)}" maxlength="80" placeholder="Your answer…" autocomplete="off">
          </div>
        `).join('')}
        <button type="submit" class="btn-primary tb-submit">Submit Answers</button>
      </form>
      <div id="tb-waiting" class="tb-waiting hidden">Waiting for everyone… <span id="tb-waiting-avatars"></span></div>
    `;
    document.getElementById('tb-form')?.addEventListener('submit', e => {
      e.preventDefault();
      const data = new FormData(e.target);
      const answers = {};
      for (const [k, v] of data.entries()) answers[k] = v.trim();
      ws.send('game:player-action', { actionType: 'submit-answers', actionData: { answers } });
      document.getElementById('tb-form').style.display = 'none';
      document.getElementById('tb-waiting')?.classList.remove('hidden');
    });
  }

  function _renderVoting(data) {
    _phase = 'voting';
    _hasVoted = false;
    const root = document.getElementById('tb-content');
    const subjectName = _esc(data.subjectName);
    root.innerHTML = `
      <div class="tb-round-header">Round ${data.round} / ${data.totalRounds}</div>
      <h2 class="tb-subject">About: <strong>${subjectName}</strong></h2>
      <p class="tb-question-label">❓ ${_esc(data.question)}</p>
      <p class="tb-instruct">Which one is the REAL answer?</p>
      <div class="tb-facts" id="tb-facts">
        ${data.facts.map(f => `
          <button class="tb-fact-btn" data-index="${f.index}">${_esc(f.text)}</button>
        `).join('')}
      </div>
      <div class="tb-presence" id="tb-presence"></div>
      ${data.subjectId === store.playerId ? '<p class="tb-you-are-subject">You are the subject this round — watch your friends try to guess!</p>' : ''}
    `;
    document.querySelectorAll('.tb-fact-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (_hasVoted || data.subjectId === store.playerId) return;
        _hasVoted = true;
        ws.send('game:player-action', { actionType: 'vote', actionData: { factIndex: parseInt(btn.dataset.index, 10) } });
        document.querySelectorAll('.tb-fact-btn').forEach(b => b.disabled = true);
        btn.classList.add('tb-fact-btn--selected');
      });
    });
    _startTimer(data.duration);
  }

  function _renderReveal(data) {
    const root = document.getElementById('tb-content');
    root.innerHTML = `
      <div class="tb-reveal">
        <h2>The real answer was…</h2>
        <div class="tb-real-fact">${_esc(data.realFact)}</div>
        ${data.subjectWon ? '<p class="tb-result tb-result--suspect-wins">Nobody figured it out! Subject wins 300 pts 🎉</p>' : '<p class="tb-result tb-result--voters-win">The sleuths got it! Correct voters earn 200 pts 🔍</p>'}
        <div class="tb-correct-list">
          ${(data.correctVoters || []).map(v => `<span class="tb-correct-voter">${_esc(v.name)} ✓</span>`).join('')}
        </div>
        <div class="tb-scores">${_renderScores(data.scores)}</div>
      </div>
    `;
  }

  function _renderScores(scores) {
    if (!scores) return '';
    return `<div class="mini-scores">${Object.values(scores).sort((a,b)=>b.gameScore-a.gameScore).map(s=>`<span>${_esc(s.name)} ${s.gameScore}</span>`).join('')}</div>`;
  }

  let _timerEl, _timerInt;
  function _startTimer(ms) {
    clearInterval(_timerInt);
    let rem = Math.ceil(ms / 1000);
    _timerEl = document.querySelector('.tb-presence');
    const update = () => {
      const el = document.querySelector('.tb-round-header');
      if (el) el.textContent = `Round ${store.gameState?.round || '?'} — ${rem}s`;
      if (rem <= 0) clearInterval(_timerInt);
      rem--;
    };
    update();
    _timerInt = setInterval(update, 1000);
  }

  function _updatePresence(data) {
    const el = document.getElementById('tb-presence');
    if (!el) return;
    const player = store.players.find(p => p.id === data.playerId);
    if (!player) return;
    const avatar = AVATARS[player.avatarId]?.emoji || '?';
    const span = document.createElement('span');
    span.className = 'tb-voted-badge';
    span.textContent = avatar + ' voted';
    el.appendChild(span);
  }

  function onStateUpdate(gs) {
    store.update({ gameState: gs });
    if (gs.phase === 'questionnaire') {
      _renderQuestionnaire(gs.questions, gs.duration);
    } else if (gs.phase === 'lobby') {
      // game ended
    }
  }

  function onRoundStart(data) {
    _renderVoting(data);
  }

  function onRoundEnd(data) {
    clearInterval(_timerInt);
    _renderReveal(data);
  }

  function onAction(data) {
    if (data.actionType === 'vote-submitted') _updatePresence(data.actionData);
    if (data.actionType === 'questionnaire-submitted') {
      const el = document.getElementById('tb-waiting-avatars');
      if (el) {
        const player = store.players.find(p => p.id === data.actionData.playerId);
        if (player) el.textContent += (AVATARS[player.avatarId]?.emoji || '?') + ' ';
      }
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
    clearInterval(_timerInt);
    for (const [t, h] of _handlers) ws.off(t, h);
    _handlers = [];
  }

  function _esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  return { init, mount, unmount };
})();
