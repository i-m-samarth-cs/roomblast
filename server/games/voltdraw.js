'use strict';

const { awardPoints, getScores } = require('../scoreManager.js');
const { judgeGuess } = require('../aiJudge.js');

const CATEGORIES = [
  { category: 'household item', constraint: 'as if it\'s made of spaghetti' },
  { category: 'animal', constraint: 'from the perspective of an ant' },
  { category: 'feeling', constraint: 'in a thunderstorm' },
  { category: 'vehicle', constraint: 'being piloted by a toddler' },
  { category: 'food', constraint: 'from 1000 years in the future' },
  { category: 'sport', constraint: 'played underwater' },
  { category: 'building', constraint: 'made entirely of cheese' },
  { category: 'tool', constraint: 'as seen by someone who has never used one' },
  { category: 'musical instrument', constraint: 'if invented by aliens' },
  { category: 'piece of furniture', constraint: 'during an earthquake' },
];

const ROUND_DURATION_MS = 90000;
const TOTAL_ROUNDS = 3;

class VoltDraw {
  constructor(roomCode, room, broadcast, broadcastExcept, sendToPlayer, onEnd) {
    this.roomCode = roomCode;
    this.room = room;
    this.broadcast = broadcast;
    this.broadcastExcept = broadcastExcept;
    this.sendToPlayer = sendToPlayer;
    this.onEnd = onEnd;

    this.round = 0;
    this.drawerId = null;
    this.prompt = null;
    this.guessers = new Map(); // playerId -> guessOrder (1-based)
    this.correctCount = 0;
    this.roundTimer = null;
    this.playerOrder = [];
    this.strokes = [];
    this.chat = [];
  }

  start() {
    this.playerOrder = Array.from(this.room.players.keys());
    this._startNextRound();
  }

  _pickPrompt() {
    return CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];
  }

  _startNextRound() {
    this.round++;
    if (this.round > TOTAL_ROUNDS) { this.onEnd(); return; }

    this.drawerId = this.playerOrder[(this.round - 1) % this.playerOrder.length];
    this.prompt = this._pickPrompt();
    this.guessers = new Map();
    this.correctCount = 0;
    this.strokes = [];
    this.chat = [];

    const roundData = {
      round: this.round,
      totalRounds: TOTAL_ROUNDS,
      drawerId: this.drawerId,
      duration: ROUND_DURATION_MS,
    };

    // Send prompt only to drawer
    this.sendToPlayer(this.drawerId, {
      type: 'game:round-start',
      payload: { ...roundData, prompt: this.prompt, isDrawer: true },
    });

    // Send round info (no prompt) to guessers
    this.broadcastExcept(this.drawerId, {
      type: 'game:round-start',
      payload: { ...roundData, isDrawer: false },
    });

    this.roundTimer = setTimeout(() => this._endRound(), ROUND_DURATION_MS);
  }

  handleAction(playerId, action) {
    if (action.actionType === 'stroke' && playerId === this.drawerId) {
      if (!Array.isArray(action.actionData.points) || action.actionData.points.length > 500) return;
      const colour = typeof action.actionData.colour === 'string' ? action.actionData.colour.slice(0, 7) : '#000000';
      const size = typeof action.actionData.size === 'number' ? Math.min(Math.max(action.actionData.size, 1), 40) : 4;
      const stroke = { points: action.actionData.points, colour, size };
      this.strokes.push(stroke);
      this.broadcastExcept(this.drawerId, {
        type: 'game:player-action',
        payload: { actionType: 'stroke', actionData: stroke, drawerId: this.drawerId },
      });
      return;
    }

    if (action.actionType === 'clear' && playerId === this.drawerId) {
      this.strokes = [];
      this.broadcastExcept(this.drawerId, { type: 'game:player-action', payload: { actionType: 'clear' } });
      return;
    }

    if (action.actionType === 'guess' && playerId !== this.drawerId) {
      if (this.guessers.has(playerId)) return;
      const guess = typeof action.actionData.text === 'string' ? action.actionData.text.trim().slice(0, 100) : '';
      if (!guess) return;

      const playerName = this.room.players.get(playerId)?.name || 'Unknown';

      // Let AI judge whether the guess semantically matches the category
      judgeGuess(guess, this.prompt.category).then(({ correct: isCorrect, method }) => {
        // Player may have been removed or already guessed correctly while we awaited
        if (this.guessers.has(playerId)) return;

        if (isCorrect) {
          this.correctCount++;
          this.guessers.set(playerId, this.correctCount);

          const pts = [500, 350, 200][this.correctCount - 1] ?? 100;
          awardPoints(this.room, playerId, pts);

          this.broadcast({
            type: 'game:player-action',
            payload: {
              actionType: 'correct-guess',
              actionData: { playerId, playerName, guessOrder: this.correctCount, points: pts, aiJudged: method === 'ai' },
            },
          });
          // Push live score update so clients can display it immediately
          this.broadcast({ type: 'game:score-update', payload: { scores: getScores(this.room) } });

          const nonDrawers = this.playerOrder.filter(id => id !== this.drawerId);
          if (this.correctCount === nonDrawers.length) {
            clearTimeout(this.roundTimer);
            this._endRound();
          }
        } else {
          // Broadcast masked guess — drawer sees someone guessed, not the content
          this.broadcastExcept(this.drawerId, {
            type: 'game:player-action',
            payload: { actionType: 'guess', actionData: { playerName, text: guess, correct: false } },
          });
        }
      }).catch(() => {
        // Judge completely failed — treat as wrong guess, don't crash the game
        this.broadcastExcept(this.drawerId, {
          type: 'game:player-action',
          payload: { actionType: 'guess', actionData: { playerName, text: guess, correct: false } },
        });
      });
    }
  }

  _endRound() {
    clearTimeout(this.roundTimer);

    // Award drawer
    const drawerPts = this.correctCount > 0 ? this.correctCount * 50 : 25;
    awardPoints(this.room, this.drawerId, drawerPts);

    this.broadcast({
      type: 'game:round-end',
      payload: {
        round: this.round,
        prompt: this.prompt,
        drawerId: this.drawerId,
        drawerPoints: drawerPts,
        correctGuessers: Array.from(this.guessers.entries()).map(([id, order]) => ({
          playerId: id, name: this.room.players.get(id)?.name, order,
        })),
        scores: getScores(this.room),
      },
    });
    this.broadcast({ type: 'game:score-update', payload: { scores: getScores(this.room) } });

    setTimeout(() => this._startNextRound(), 5000);
  }

  getStateForPlayer(playerId) {
    return {
      game: 'voltdraw',
      round: this.round,
      totalRounds: TOTAL_ROUNDS,
      drawerId: this.drawerId,
      strokes: this.strokes,
      correctCount: this.correctCount,
      isDrawer: playerId === this.drawerId,
      hasGuessedCorrectly: this.guessers.has(playerId),
    };
  }

  end() {
    clearTimeout(this.roundTimer);
  }
}

module.exports = VoltDraw;
