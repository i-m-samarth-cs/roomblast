'use strict';

const { awardPoints, getScores } = require('../scoreManager.js');

// Word + definition pairs
const WORDS = [
  { word: 'ephemeral', def: 'lasting for a very short time' },
  { word: 'serendipity', def: 'finding something good by accident' },
  { word: 'melancholy', def: 'a feeling of pensive sadness' },
  { word: 'ubiquitous', def: 'present everywhere at the same time' },
  { word: 'eloquent', def: 'fluent and persuasive in speech' },
  { word: 'enigma', def: 'a mysterious or puzzling person or thing' },
  { word: 'cacophony', def: 'a harsh mixture of sounds' },
  { word: 'lucid', def: 'expressed clearly, easy to understand' },
  { word: 'tenacious', def: 'holding firmly, not giving up easily' },
  { word: 'benevolent', def: 'well meaning and kindly' },
  { word: 'obsolete', def: 'no longer in use, out of date' },
  { word: 'meticulous', def: 'very careful and precise' },
  { word: 'ambiguous', def: 'open to more than one interpretation' },
  { word: 'pragmatic', def: 'dealing with things sensibly and practically' },
  { word: 'resilient', def: 'able to recover quickly from difficulties' },
  { word: 'verbose', def: 'using more words than needed' },
  { word: 'candid', def: 'truthful and straightforward' },
  { word: 'whimsical', def: 'playfully quaint or fanciful' },
  { word: 'stoic', def: 'enduring hardship without showing feelings' },
  { word: 'vague', def: 'not clearly expressed or defined' },
];

const ROUNDS = 5;
const ROUND_MS = 15000;

class WordDuel {
  constructor(roomCode, room, broadcast, broadcastExcept, sendToPlayer, onEnd) {
    this.roomCode = roomCode;
    this.room = room;
    this.broadcast = broadcast;
    this.sendToPlayer = sendToPlayer;
    this.onEnd = onEnd;

    this.round = 0;
    this.current = null;
    this.usedIndices = new Set();
    this.answered = new Set();
    this.roundTimer = null;
  }

  start() { this._startRound(); }

  _pick() {
    const available = WORDS.map((_, i) => i).filter(i => !this.usedIndices.has(i));
    if (available.length === 0) { this.usedIndices.clear(); return this._pick(); }
    const idx = available[Math.floor(Math.random() * available.length)];
    this.usedIndices.add(idx);
    return WORDS[idx];
  }

  _startRound() {
    this.round++;
    if (this.round > ROUNDS) { this.onEnd(); return; }

    this.current = this._pick();
    this.answered = new Set();

    // Build 4 options: correct + 3 wrong definitions
    const wrong = WORDS.filter(w => w.word !== this.current.word)
      .sort(() => Math.random() - 0.5).slice(0, 3).map(w => w.def);
    const options = this._shuffle([this.current.def, ...wrong]);
    const correctIndex = options.indexOf(this.current.def);

    this.correctIndex = correctIndex;

    this.broadcast({
      type: 'game:round-start',
      payload: {
        round: this.round,
        totalRounds: ROUNDS,
        word: this.current.word,
        options,
        duration: ROUND_MS,
      },
    });

    this.roundTimer = setTimeout(() => this._endRound(), ROUND_MS);
  }

  handleAction(playerId, action) {
    if (action.actionType === 'answer' && !this.answered.has(playerId)) {
      this.answered.add(playerId);
      const idx = action.actionData.index;
      const correct = idx === this.correctIndex;
      const pts = correct ? 300 : 0;
      if (correct) awardPoints(this.room, playerId, pts);

      const playerName = this.room.players.get(playerId)?.name || 'Unknown';
      this.broadcast({
        type: 'game:player-action',
        payload: { actionType: 'answered', actionData: { playerId, playerName, correct, pts } },
      });

      if (this.answered.size >= this.room.players.size) {
        clearTimeout(this.roundTimer);
        this._endRound();
      }
    }
  }

  _endRound() {
    clearTimeout(this.roundTimer);
    this.broadcast({ type: 'game:score-update', payload: { scores: getScores(this.room) } });
    this.broadcast({
      type: 'game:round-end',
      payload: {
        round: this.round,
        word: this.current.word,
        correctDef: this.current.def,
        correctIndex: this.correctIndex,
        scores: getScores(this.room),
      },
    });
    setTimeout(() => this._startRound(), 4000);
  }

  _shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  getStateForPlayer() { return { game: 'worduel', round: this.round }; }
  end() { clearTimeout(this.roundTimer); }
}

module.exports = WordDuel;
