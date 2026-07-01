'use strict';

const { awardPoints, getScores } = require('../scoreManager.js');

// Best of 3 matches, 2 players only
const WINS = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];

class TicTacToe {
  constructor(roomCode, room, broadcast, _be, sendToPlayer, onEnd) {
    this.roomCode = roomCode;
    this.room = room;
    this.broadcast = broadcast;
    this.sendToPlayer = sendToPlayer;
    this.onEnd = onEnd;

    const ids = Array.from(room.players.keys());
    this.playerX = ids[0];
    this.playerO = ids[1];
    this.matchWins = { [this.playerX]: 0, [this.playerO]: 0 };
    this.match = 0;
    this.board = null;
    this.turn = null;
  }

  start() {
    this.broadcast({
      type: 'game:state-update',
      payload: { gameState: { phase: 'assign', playerX: this.playerX, playerO: this.playerO,
        nameX: this.room.players.get(this.playerX)?.name,
        nameO: this.room.players.get(this.playerO)?.name } },
    });
    setTimeout(() => this._startMatch(), 1500);
  }

  _startMatch() {
    this.match++;
    this.board = Array(9).fill(null);
    this.turn = this.playerX;
    this._broadcastBoard('playing');
  }

  _broadcastBoard(phase, winner = null) {
    this.broadcast({
      type: 'game:state-update',
      payload: {
        gameState: {
          phase,
          board: this.board,
          turn: this.turn,
          playerX: this.playerX, playerO: this.playerO,
          nameX: this.room.players.get(this.playerX)?.name,
          nameO: this.room.players.get(this.playerO)?.name,
          match: this.match,
          matchWins: this.matchWins,
          winner,
        },
      },
    });
  }

  handleAction(playerId, action) {
    if (action.actionType !== 'place') return;
    if (playerId !== this.turn) return;
    const idx = action.actionData.index;
    if (typeof idx !== 'number' || idx < 0 || idx > 8 || this.board[idx]) return;

    const symbol = playerId === this.playerX ? 'X' : 'O';
    this.board[idx] = symbol;

    const winLine = WINS.find(line => line.every(i => this.board[i] === symbol));
    if (winLine) {
      this.matchWins[playerId]++;
      awardPoints(this.room, playerId, 200);
      this._broadcastBoard('match-over', playerId);
      this.broadcast({ type: 'game:score-update', payload: { scores: getScores(this.room) } });

      if (this.matchWins[playerId] >= 2) {
        // Won the series
        awardPoints(this.room, playerId, 300);
        this.broadcast({ type: 'game:score-update', payload: { scores: getScores(this.room) } });
        setTimeout(() => this.onEnd(), 4000);
      } else {
        setTimeout(() => this._startMatch(), 3000);
      }
      return;
    }

    if (this.board.every(c => c)) {
      // Draw
      this._broadcastBoard('match-over', 'draw');
      setTimeout(() => this._startMatch(), 3000);
      return;
    }

    this.turn = this.turn === this.playerX ? this.playerO : this.playerX;
    this._broadcastBoard('playing');
  }

  getStateForPlayer() { return { game: 'tictactoe', board: this.board, turn: this.turn }; }
  end() {}
}

module.exports = TicTacToe;
