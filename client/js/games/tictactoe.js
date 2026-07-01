'use strict';

const tictactoeGame = (() => {
  let _handlers = [], _mySymbol = null, _myTurn = false, _phase = 'waiting';

  function init(container) {
    container.innerHTML = `
      <div class="ttt">
        <div id="ttt-status" class="ttt-status">Waiting…</div>
        <div id="ttt-scores" class="ttt-scores"></div>
        <div id="ttt-board" class="ttt-board">
          ${Array(9).fill(0).map((_, i) => `<button class="ttt-cell" data-idx="${i}"></button>`).join('')}
        </div>
        <div id="ttt-result" class="ttt-result hidden"></div>
      </div>
    `;
    document.querySelectorAll('.ttt-cell').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!_myTurn || _phase !== 'playing') return;
        ws.send('game:player-action', { actionType: 'place', actionData: { index: parseInt(btn.dataset.idx, 10) } });
      });
    });
  }

  function onStateUpdate(gs) {
    store.update({ gameState: gs });
    _phase = gs.phase;

    if (gs.phase === 'assign') {
      _mySymbol = gs.playerX === store.playerId ? 'X' : 'O';
      document.getElementById('ttt-status').textContent = `You are ${_mySymbol} — ${_mySymbol === 'X' ? 'X goes first!' : 'X goes first, wait your turn.'}`;
      return;
    }

    if (gs.phase === 'playing' || gs.phase === 'match-over') {
      _myTurn = gs.turn === store.playerId;
      _renderBoard(gs.board);

      const statusEl = document.getElementById('ttt-status');
      const scoresEl = document.getElementById('ttt-scores');
      const resultEl = document.getElementById('ttt-result');

      if (gs.matchWins) {
        const xName = _esc(gs.nameX || 'X');
        const oName = _esc(gs.nameO || 'O');
        scoresEl.innerHTML = `Match ${gs.match}/3 &nbsp;|&nbsp; ${xName} (X): ${gs.matchWins[gs.playerX] || 0} &nbsp;—&nbsp; ${oName} (O): ${gs.matchWins[gs.playerO] || 0}`;
      }

      if (gs.phase === 'match-over') {
        resultEl.classList.remove('hidden');
        if (gs.winner === 'draw') {
          resultEl.textContent = "It's a draw!";
          resultEl.className = 'ttt-result ttt-draw';
        } else if (gs.winner === store.playerId) {
          resultEl.textContent = '🎉 You win this match! +200 pts';
          resultEl.className = 'ttt-result ttt-win';
        } else {
          const winnerName = gs.winner === gs.playerX ? gs.nameX : gs.nameO;
          resultEl.textContent = `${_esc(winnerName)} wins this match`;
          resultEl.className = 'ttt-result ttt-lose';
        }
        statusEl.textContent = 'Next match starting…';
      } else {
        resultEl.classList.add('hidden');
        if (_myTurn) {
          statusEl.textContent = '⚡ Your turn!';
          statusEl.className = 'ttt-status ttt-status--myturn';
        } else {
          const turnName = gs.turn === gs.playerX ? gs.nameX : gs.nameO;
          statusEl.textContent = `Waiting for ${_esc(turnName)}…`;
          statusEl.className = 'ttt-status';
        }
      }
    }
  }

  function _renderBoard(board) {
    document.querySelectorAll('.ttt-cell').forEach((btn, i) => {
      btn.textContent = board[i] || '';
      btn.className = 'ttt-cell' + (board[i] === 'X' ? ' ttt-x' : board[i] === 'O' ? ' ttt-o' : '');
      btn.disabled = !!board[i] || !_myTurn || _phase !== 'playing';
    });
  }

  function mount() {
    const h1 = p => onStateUpdate(p.gameState);
    ws.on('game:state-update', h1);
    _handlers = [['game:state-update', h1]];
  }

  function unmount() {
    for (const [t, h] of _handlers) ws.off(t, h);
    _handlers = [];
    _mySymbol = null; _myTurn = false; _phase = 'waiting';
  }

  function _esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  return { init, mount, unmount };
})();
