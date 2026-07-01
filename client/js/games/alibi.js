'use strict';

const alibiGame = (() => {
  let _handlers = [], _isSuspect = false, _phase = 'alibi', _submitted = false;

  function init(container) {
    container.innerHTML = `<div class="alibi" id="alibi-root"><div id="alibi-content"></div></div>`;
  }

  function _renderAlibiPhase(gs) {
    _phase = 'alibi';
    _submitted = false;
    const root = document.getElementById('alibi-content');
    root.innerHTML = `
      <div class="ab-scenario">
        <h2>The Incident</h2>
        <p class="ab-scenario-text">${_esc(gs.scenario)}</p>
        ${_isSuspect ? '<div class="ab-suspect-badge">🔍 YOU ARE THE SUSPECT</div>' : ''}
      </div>
      <div class="ab-alibi-form">
        <h3>Write Your Alibi</h3>
        <p class="ab-sub">Where were you when this happened?</p>
        <textarea id="ab-alibi-text" maxlength="300" placeholder="Describe where you were…" rows="4"></textarea>
        <button id="ab-submit-alibi" class="btn-primary">Submit Alibi</button>
      </div>
      <div id="ab-waiting" class="ab-waiting hidden">Waiting for everyone…</div>
    `;
    document.getElementById('ab-submit-alibi')?.addEventListener('click', () => {
      if (_submitted) return;
      const text = document.getElementById('ab-alibi-text')?.value.trim();
      if (!text) return;
      _submitted = true;
      ws.send('game:player-action', { actionType: 'submit-alibi', actionData: { text } });
      document.getElementById('ab-alibi-text').disabled = true;
      document.getElementById('ab-submit-alibi').disabled = true;
      document.getElementById('ab-waiting')?.classList.remove('hidden');
    });
  }

  function _renderQuestioningPhase(gs) {
    _phase = 'questioning';
    const root = document.getElementById('alibi-content');

    const alibiRows = Object.entries(gs.alibis || {}).map(([id, a]) =>
      `<div class="ab-alibi-row"><strong>${_esc(a.name)}:</strong> ${_esc(a.text)}</div>`
    ).join('');

    const isCurrentAsker = gs.currentAskerId === store.playerId;

    root.innerHTML = `
      <div class="ab-phase-header">Questioning Phase — ${_esc(gs.askerName || '')} asks</div>
      <div class="ab-alibis">${alibiRows}</div>
      ${isCurrentAsker ? `
        <div class="ab-your-turn">
          <h3>Your turn to ask!</h3>
          <p>Select who to ask:</p>
          <select id="ab-target-select">
            ${store.players.filter(p=>p.id!==store.playerId).map(p=>`<option value="${p.id}">${_esc(p.name)}</option>`).join('')}
          </select>
          <input id="ab-question-input" type="text" maxlength="150" placeholder="Your question…" autocomplete="off">
          <button id="ab-ask-btn" class="btn-primary">Ask</button>
        </div>
      ` : `<div class="ab-watching">Watching ${_esc(gs.askerName || '')} ask their question… (${gs.questionIndex}/${gs.total})</div>`}
      <div id="ab-qa-log" class="ab-qa-log"></div>
    `;

    if (isCurrentAsker) {
      document.getElementById('ab-ask-btn')?.addEventListener('click', () => {
        const targetId = document.getElementById('ab-target-select')?.value;
        const text = document.getElementById('ab-question-input')?.value.trim();
        if (!text || !targetId) return;
        ws.send('game:player-action', { actionType: 'ask-question', actionData: { targetId, text } });
        document.getElementById('ab-ask-btn').disabled = true;
      });
    }
  }

  function _renderVotingPhase(gs) {
    _phase = 'voting';
    const root = document.getElementById('alibi-content');
    root.innerHTML = `
      <h2 class="ab-phase-header">Vote: Who is the Suspect?</h2>
      <div class="ab-vote-grid" id="ab-vote-grid">
        ${(gs.players || []).map(p => `
          <button class="ab-vote-btn" data-id="${p.id}">
            <span class="ab-vote-avatar">${AVATARS[p.avatarId]?.emoji || '?'}</span>
            <span>${_esc(p.name)}</span>
          </button>
        `).join('')}
      </div>
      <div id="ab-vote-presence" class="ab-vote-presence"></div>
    `;
    document.querySelectorAll('.ab-vote-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.ab-vote-btn').forEach(b => b.disabled = true);
        btn.classList.add('ab-vote-btn--selected');
        ws.send('game:player-action', { actionType: 'vote-suspect', actionData: { targetId: btn.dataset.id } });
      });
    });
  }

  function _renderVerdict(data) {
    const root = document.getElementById('alibi-content');
    root.innerHTML = `
      <div class="ab-verdict">
        <h2>${data.caughtSuspect ? '🚨 Suspect Caught!' : '🕶️ Suspect Escaped!'}</h2>
        <p>The suspect was <strong>${_esc(data.suspectName)}</strong></p>
        <div class="ab-scenario-recall">${_esc(data.scenario)}</div>
        <h3>Alibis</h3>
        <div class="ab-alibis">
          ${Object.entries(data.alibis || {}).map(([id, a]) =>
            `<div class="ab-alibi-row${id === data.suspectId ? ' ab-alibi-row--suspect' : ''}">
              <strong>${_esc(a.name)}${id === data.suspectId ? ' 🔍' : ''}:</strong> ${_esc(a.text)}
            </div>`
          ).join('')}
        </div>
        <div class="ab-debrief">
          <h3>Debrief Chat</h3>
          <div id="ab-debrief-messages" class="ab-debrief-messages"></div>
        </div>
      </div>
    `;
  }

  function onStateUpdate(gs) {
    store.update({ gameState: gs });
    if (gs.phase === 'alibi') _renderAlibiPhase(gs);
    if (gs.phase === 'questioning') _renderQuestioningPhase(gs);
    if (gs.phase === 'voting') _renderVotingPhase(gs);
  }

  function onRoundEnd(data) {
    _renderVerdict(data);
  }

  function onAction(data) {
    if (data.actionType === 'role-assignment') {
      _isSuspect = data.actionData.role === 'suspect';
    }
    if (data.actionType === 'alibi-submitted') {
      const el = document.getElementById('ab-waiting');
      if (el) el.classList.remove('hidden');
    }
    if (data.actionType === 'vote-submitted') {
      const el = document.getElementById('ab-vote-presence');
      if (el) {
        const p = store.players.find(pl => pl.id === data.actionData.playerId);
        if (p) {
          const span = document.createElement('span');
          span.className = 'ab-voted-indicator';
          span.textContent = (AVATARS[p.avatarId]?.emoji || '?') + ' voted';
          el.appendChild(span);
        }
      }
    }
    if (data.actionType === 'question-asked') {
      const log = document.getElementById('ab-qa-log');
      if (log) {
        const div = document.createElement('div');
        div.className = 'ab-qa-entry';
        div.innerHTML = `<strong>${_esc(data.actionData.askerName)} → ${_esc(data.actionData.targetName)}:</strong> ${_esc(data.actionData.question)}`;
        log.appendChild(div);

        // If I am the target, show answer input
        if (data.actionData.targetId === store.playerId) {
          const answerDiv = document.createElement('div');
          answerDiv.className = 'ab-answer-row';
          answerDiv.innerHTML = `<input id="ab-answer-input" type="text" maxlength="200" placeholder="Your answer…"><button id="ab-answer-btn" class="btn-primary">Answer</button>`;
          log.appendChild(answerDiv);
          document.getElementById('ab-answer-btn')?.addEventListener('click', () => {
            const text = document.getElementById('ab-answer-input')?.value.trim();
            if (!text) return;
            ws.send('game:player-action', { actionType: 'answer-question', actionData: { text } });
            document.getElementById('ab-answer-btn').disabled = true;
          });
        }
      }
    }
    if (data.actionType === 'question-answered') {
      const log = document.getElementById('ab-qa-log');
      if (log) {
        const div = document.createElement('div');
        div.className = 'ab-qa-answer';
        div.innerHTML = `↩ <em>${_esc(data.actionData.answer)}</em>`;
        log.appendChild(div);
      }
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
    _isSuspect = false;
  }

  function _esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  return { init, mount, unmount };
})();
