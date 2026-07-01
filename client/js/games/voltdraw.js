'use strict';

const voltdrawGame = (() => {
  let canvas, ctx, isDrawer = false, drawing = false, currentColour = '#e74c3c', currentSize = 6;
  let strokes = [], guessedCorrectly = false;
  let _handlers = [];

  function init(container) {
    container.innerHTML = `
      <div class="voltdraw">
        <div class="vd-info">
          <span id="vd-round"></span>
          <span id="vd-drawer-name"></span>
          <span id="vd-timer" class="vd-timer"></span>
        </div>
        <div id="vd-prompt-banner" class="vd-prompt-banner hidden"></div>
        <div class="vd-main">
          <canvas id="vd-canvas" width="600" height="400"></canvas>
          <div class="vd-sidebar">
            <div id="vd-tools" class="vd-tools hidden">
              <div class="vd-colours">
                ${['#e74c3c','#e67e22','#f1c40f','#2ecc71','#3498db','#9b59b6','#1abc9c','#000000','#ffffff'].map(c =>
                  `<button class="colour-btn" data-colour="${c}" style="background:${c}"></button>`
                ).join('')}
              </div>
              <div class="vd-sizes">
                ${[3,6,12,24].map(s => `<button class="size-btn" data-size="${s}" style="width:${s+10}px;height:${s+10}px;border-radius:50%;background:#333"></button>`).join('')}
              </div>
              <button id="vd-clear" class="btn-secondary">Clear</button>
            </div>
            <div class="vd-chat" id="vd-chat">
              <div id="vd-messages" class="vd-messages"></div>
              <div id="vd-guess-area" class="vd-guess-area">
                <input id="vd-guess-input" type="text" placeholder="Type your guess…" maxlength="60" autocomplete="off">
                <button id="vd-guess-btn" class="btn-primary">Guess</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    canvas = document.getElementById('vd-canvas');
    ctx = canvas.getContext('2d');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    _bindDrawing();
    _bindTools();
    _bindGuess();
  }

  function _bindDrawing() {
    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const src = e.touches ? e.touches[0] : e;
      return { x: Math.round((src.clientX - rect.left) * scaleX), y: Math.round((src.clientY - rect.top) * scaleY) };
    };

    let currentPoints = [];

    const startDraw = (e) => {
      if (!isDrawer) return;
      e.preventDefault();
      drawing = true;
      currentPoints = [getPos(e)];
      ctx.beginPath();
      ctx.strokeStyle = currentColour;
      ctx.lineWidth = currentSize;
      const p = currentPoints[0];
      ctx.moveTo(p.x, p.y);
    };

    const moveDraw = (e) => {
      if (!isDrawer || !drawing) return;
      e.preventDefault();
      const p = getPos(e);
      currentPoints.push(p);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    };

    const endDraw = () => {
      if (!isDrawer || !drawing) return;
      drawing = false;
      if (currentPoints.length < 2) return;
      ws.send('game:player-action', { actionType: 'stroke', actionData: { points: currentPoints, colour: currentColour, size: currentSize } });
      currentPoints = [];
    };

    canvas.addEventListener('mousedown', startDraw);
    canvas.addEventListener('mousemove', moveDraw);
    canvas.addEventListener('mouseup', endDraw);
    canvas.addEventListener('mouseleave', endDraw);
    canvas.addEventListener('touchstart', startDraw, { passive: false });
    canvas.addEventListener('touchmove', moveDraw, { passive: false });
    canvas.addEventListener('touchend', endDraw);
  }

  function _bindTools() {
    document.querySelectorAll('.colour-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        currentColour = btn.dataset.colour;
        document.querySelectorAll('.colour-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
      });
    });
    document.querySelectorAll('.size-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        currentSize = parseInt(btn.dataset.size, 10);
        document.querySelectorAll('.size-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
      });
    });
    document.getElementById('vd-clear')?.addEventListener('click', () => {
      if (!isDrawer) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      strokes = [];
      ws.send('game:player-action', { actionType: 'clear', actionData: {} });
    });
  }

  function _bindGuess() {
    const input = document.getElementById('vd-guess-input');
    const btn = document.getElementById('vd-guess-btn');
    const submit = () => {
      const text = input?.value.trim();
      if (!text || guessedCorrectly || isDrawer) return;
      ws.send('game:player-action', { actionType: 'guess', actionData: { text } });
      if (input) input.value = '';
      // Optimistic "thinking" state
      if (btn) { btn.textContent = '✨…'; btn.disabled = true; }
      setTimeout(() => {
        if (btn && !guessedCorrectly) { btn.textContent = 'Guess'; btn.disabled = false; }
      }, 5000);
    };
    btn?.addEventListener('click', submit);
    input?.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  }

  function _drawStroke(stroke) {
    if (!stroke.points || stroke.points.length < 2) return;
    ctx.beginPath();
    ctx.strokeStyle = stroke.colour || '#000';
    ctx.lineWidth = stroke.size || 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i++) ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    ctx.stroke();
  }

  function _addMessage(text, type) {
    const el = document.getElementById('vd-messages');
    if (!el) return;
    const div = document.createElement('div');
    div.className = `vd-msg vd-msg--${type}`;
    div.textContent = text;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }

  function onRoundStart(data) {
    isDrawer = data.isDrawer;
    guessedCorrectly = false;
    strokes = [];
    if (ctx) ctx.clearRect(0, 0, canvas?.width || 600, canvas?.height || 400);

    const drawerPlayer = store.players.find(p => p.id === data.drawerId);
    const drawerName = drawerPlayer?.name || 'Unknown';

    const roundEl = document.getElementById('vd-round');
    if (roundEl) roundEl.textContent = `Round ${data.round} / ${data.totalRounds}`;

    const drawerEl = document.getElementById('vd-drawer-name');
    if (drawerEl) drawerEl.textContent = isDrawer ? '✏️ You are drawing!' : `🎨 ${_esc(drawerName)} is drawing`;

    const tools = document.getElementById('vd-tools');
    if (tools) tools.classList.toggle('hidden', !isDrawer);

    const guessArea = document.getElementById('vd-guess-area');
    if (guessArea) guessArea.style.display = isDrawer ? 'none' : '';

    if (isDrawer && data.prompt) {
      const banner = document.getElementById('vd-prompt-banner');
      if (banner) {
        banner.classList.remove('hidden');
        banner.textContent = `Draw: ${data.prompt.category} — ${data.prompt.constraint}`;
      }
    } else {
      document.getElementById('vd-prompt-banner')?.classList.add('hidden');
    }

    _startTimer(data.duration);
  }

  let timerInterval;
  function _startTimer(ms) {
    clearInterval(timerInterval);
    let remaining = Math.ceil(ms / 1000);
    const el = document.getElementById('vd-timer');
    const update = () => {
      if (el) el.textContent = `⏱ ${remaining}s`;
      if (remaining <= 0) clearInterval(timerInterval);
      remaining--;
    };
    update();
    timerInterval = setInterval(update, 1000);
  }

  function onAction(data) {
    if (data.actionType === 'stroke') {
      _drawStroke(data.actionData);
      strokes.push(data.actionData);
    } else if (data.actionType === 'clear') {
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      strokes = [];
    } else if (data.actionType === 'correct-guess') {
      const aiTag = data.actionData.aiJudged ? ' ✨' : '';
      _addMessage(`✅ ${_esc(data.actionData.playerName)} guessed correctly!${aiTag} (#${data.actionData.guessOrder}) +${data.actionData.points}pts`, 'correct');
      if (data.actionData.playerId === store.playerId) {
        guessedCorrectly = true;
        const input = document.getElementById('vd-guess-input');
        const btn = document.getElementById('vd-guess-btn');
        if (input) { input.disabled = true; input.placeholder = '✅ You got it!'; }
        if (btn) { btn.disabled = true; btn.textContent = '✅'; }
      }
    } else if (data.actionType === 'guess') {
      _addMessage(`${_esc(data.actionData.playerName)}: ${_esc(data.actionData.text)}`, 'guess');
    }
  }

  function onRoundEnd(data) {
    clearInterval(timerInterval);
    const prompt = data.prompt;
    const drawerPlayer = store.players.find(p => p.id === data.drawerId);
    _addMessage(`Round over! The answer was: ${_esc(prompt.category)} — ${_esc(prompt.constraint)}`, 'system');
    _addMessage(`Drawer (${_esc(drawerPlayer?.name || '?')}) earns +${data.drawerPoints}pts`, 'system');
  }

  function onScoreUpdate(data) {
    // Update local player scores so score bar stays current
    if (!data || !store.players) return;
    for (const p of store.players) {
      if (data.scores?.[p.id]) p.score = data.scores[p.id].gameScore;
    }
    _updateLocalScoreBar(data.scores);
  }

  function _updateLocalScoreBar(scores) {
    const bar = document.getElementById('game-score-bar');
    if (!bar || !scores) return;
    bar.innerHTML = Object.entries(scores)
      .sort((a, b) => b[1].gameScore - a[1].gameScore)
      .slice(0, 4)
      .map(([id, s]) => {
        const p = store.players.find(pl => pl.id === id);
        const emoji = p ? (AVATARS[p.avatarId]?.emoji || '?') : '?';
        return `<span title="${_esc(s.name)}">${emoji} ${s.gameScore}</span>`;
      }).join('');
  }

  function onStateUpdate(gameState) {
    if (gameState.strokes) {
      strokes = gameState.strokes;
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (const s of strokes) _drawStroke(s);
      }
    }
  }

  function mount() {
    const h1 = (p) => onRoundStart(p);
    const h2 = (p) => onAction(p);
    const h3 = (p) => onRoundEnd(p);
    const h4 = (p) => onStateUpdate(p.gameState);
    const h5 = (p) => onScoreUpdate(p);
    ws.on('game:round-start', h1);
    ws.on('game:player-action', h2);
    ws.on('game:round-end', h3);
    ws.on('game:state-update', h4);
    ws.on('game:score-update', h5);
    _handlers = [['game:round-start', h1], ['game:player-action', h2], ['game:round-end', h3], ['game:state-update', h4], ['game:score-update', h5]];
  }

  function unmount() {
    clearInterval(timerInterval);
    for (const [type, h] of _handlers) ws.off(type, h);
    _handlers = [];
  }

  function _esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  return { init, mount, unmount };
})();
