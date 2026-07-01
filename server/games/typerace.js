'use strict';

const { awardPoints, getScores } = require('../scoreManager.js');

const SENTENCES = [
  'The quick brown fox jumps over the lazy dog',
  'Pack my box with five dozen liquor jugs',
  'How vexingly quick daft zebras jump',
  'The five boxing wizards jump quickly',
  'Sphinx of black quartz judge my vow',
  'Two driven jocks help fax my big quiz',
  'The job requires extra pluck and zeal from every young wage earner',
  'A mad boxer shot a quick gloved jab to the jaw of his dizzy opponent',
  'Sixty zippers were quickly picked from the woven jute bag',
  'A wizard quickly jinxed the gnomes before they vaporized',
];

const ROUNDS = 3;
const ROUND_DURATION_MS = 30000;

class TypeRace {
  constructor(roomCode, room, broadcast, broadcastExcept, sendToPlayer, onEnd) {
    this.roomCode = roomCode;
    this.room = room;
    this.broadcast = broadcast;
    this.sendToPlayer = sendToPlayer;
    this.onEnd = onEnd;

    this.round = 0;
    this.sentence = '';
    this.finishes = new Map(); // playerId -> { wpm, time }
    this.roundTimer = null;
  }

  start() { this._startRound(); }

  _startRound() {
    this.round++;
    if (this.round > ROUNDS) { this.onEnd(); return; }

    this.sentence = SENTENCES[Math.floor(Math.random() * SENTENCES.length)];
    this.finishes = new Map();

    this.broadcast({
      type: 'game:round-start',
      payload: { round: this.round, totalRounds: ROUNDS, sentence: this.sentence, duration: ROUND_DURATION_MS },
    });

    this.roundTimer = setTimeout(() => this._endRound(), ROUND_DURATION_MS);
  }

  handleAction(playerId, action) {
    if (action.actionType === 'finished' && !this.finishes.has(playerId)) {
      const wpm = typeof action.actionData.wpm === 'number' ? Math.round(action.actionData.wpm) : 0;
      const place = this.finishes.size + 1;
      this.finishes.set(playerId, { wpm, place });

      const pts = place === 1 ? 400 : place === 2 ? 250 : 150;
      awardPoints(this.room, playerId, pts + wpm); // bonus for speed

      const playerName = this.room.players.get(playerId)?.name || 'Unknown';
      this.broadcast({
        type: 'game:player-action',
        payload: { actionType: 'player-finished', actionData: { playerId, playerName, wpm, place, points: pts + wpm } },
      });
      this.broadcast({ type: 'game:score-update', payload: { scores: getScores(this.room) } });

      if (this.finishes.size >= this.room.players.size) {
        clearTimeout(this.roundTimer);
        this._endRound();
      }
    }
  }

  _endRound() {
    clearTimeout(this.roundTimer);
    this.broadcast({
      type: 'game:round-end',
      payload: {
        round: this.round,
        sentence: this.sentence,
        finishes: Array.from(this.finishes.entries()).map(([id, d]) => ({
          playerId: id,
          name: this.room.players.get(id)?.name,
          wpm: d.wpm,
          place: d.place,
        })),
        scores: getScores(this.room),
      },
    });
    setTimeout(() => this._startRound(), 4000);
  }

  getStateForPlayer() { return { game: 'typerace', round: this.round }; }
  end() { clearTimeout(this.roundTimer); }
}

module.exports = TypeRace;
