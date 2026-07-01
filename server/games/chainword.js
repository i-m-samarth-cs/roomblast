'use strict';

const { awardPoints, getScores } = require('../scoreManager.js');

const STARTING_WORDS = [
  'ocean', 'fire', 'clock', 'bread', 'shadow', 'mountain', 'river', 'cloud',
  'window', 'candle', 'bridge', 'storm', 'mirror', 'garden', 'thunder',
];

const MAX_CHAIN = 30;
const MAX_BREAKS = 3;
const CHALLENGE_WINDOW_MS = 5000;
const SUBMISSION_WINDOW_MS = 8000;
// Banned words for chain to prevent easy cycles
const POSITION_WORDS = /\b(first|second|third|fourth|fifth|last|next|previous|number|one|two|three|four|five)\b/i;

class ChainWord {
  constructor(roomCode, room, broadcast, broadcastExcept, sendToPlayer, onEnd) {
    this.roomCode = roomCode;
    this.room = room;
    this.broadcast = broadcast;
    this.broadcastExcept = broadcastExcept;
    this.sendToPlayer = sendToPlayer;
    this.onEnd = onEnd;

    this.chain = [];
    this.chainSet = new Set();
    this.breaks = 0;
    this.pendingWord = null;
    this.pendingPlayerId = null;
    this.pendingTimer = null;
    this.challengeVotes = { yes: new Set(), no: new Set() };
    this.phase = 'playing'; // playing | challenge | end
    this.windowTimer = null;
    this.windowOpen = false;
  }

  start() {
    const startWord = STARTING_WORDS[Math.floor(Math.random() * STARTING_WORDS.length)];
    this.chain = [startWord];
    this.chainSet.add(startWord.toLowerCase());

    this.broadcast({
      type: 'game:state-update',
      payload: {
        gameState: {
          phase: 'playing',
          chain: this.chain,
          breaks: this.breaks,
          maxBreaks: MAX_BREAKS,
          maxChain: MAX_CHAIN,
          submissionWindow: SUBMISSION_WINDOW_MS,
        },
      },
    });
    this._openWindow();
  }

  _openWindow() {
    if (this.chain.length >= MAX_CHAIN) {
      this._winCondition();
      return;
    }
    this.windowOpen = true;
    this.windowTimer = setTimeout(() => {
      this.windowOpen = false;
      // No submission — chain break
      this.breaks++;
      this.broadcast({
        type: 'game:player-action',
        payload: { actionType: 'timeout-break', actionData: { breaks: this.breaks, maxBreaks: MAX_BREAKS } },
      });
      if (this.breaks >= MAX_BREAKS) { this._endGame(); return; }
      this._openWindow();
    }, SUBMISSION_WINDOW_MS);
  }

  handleAction(playerId, action) {
    if (this.phase !== 'playing') return;

    if (action.actionType === 'submit-word') {
      if (!this.windowOpen) {
        this.sendToPlayer(playerId, { type: 'game:action-result', payload: { accepted: false, reason: 'submission-too-late' } });
        return;
      }
      const word = typeof action.actionData.word === 'string'
        ? action.actionData.word.trim().toLowerCase().replace(/[^a-z]/g, '').slice(0, 30)
        : '';
      if (!word || word.length < 2) {
        this.sendToPlayer(playerId, { type: 'game:action-result', payload: { accepted: false, reason: 'invalid-word' } });
        return;
      }

      // Close window — first submission wins
      this.windowOpen = false;
      clearTimeout(this.windowTimer);

      this.pendingWord = word;
      this.pendingPlayerId = playerId;

      const isDuplicate = this.chainSet.has(word);
      const playerName = this.room.players.get(playerId)?.name || 'Unknown';

      // Broadcast pending word, start challenge phase
      this.phase = 'challenge';
      this.challengeVotes = { yes: new Set(), no: new Set() };

      this.broadcast({
        type: 'game:state-update',
        payload: {
          gameState: {
            phase: 'challenge',
            pendingWord: word,
            pendingPlayerName: playerName,
            pendingPlayerId: playerId,
            chain: this.chain,
            countdownMs: CHALLENGE_WINDOW_MS,
            isDuplicate,
          },
        },
      });

      // Countdown ticks
      let remaining = CHALLENGE_WINDOW_MS;
      const tick = setInterval(() => {
        remaining -= 1000;
        if (remaining <= 0) { clearInterval(tick); return; }
        this.broadcast({ type: 'game:state-update', payload: { gameState: { phase: 'challenge', countdownMs: remaining } } });
      }, 1000);

      this.pendingTimer = setTimeout(() => {
        clearInterval(tick);
        this._resolvePending();
      }, CHALLENGE_WINDOW_MS);
    }

    if (action.actionType === 'challenge-vote' && this.phase === 'challenge') {
      if (playerId === this.pendingPlayerId) return;
      const vote = action.actionData.accepts === true ? 'yes' : 'no';
      this.challengeVotes[vote].add(playerId);
      this.broadcast({
        type: 'game:player-action',
        payload: { actionType: 'challenge-vote', actionData: { playerId, vote } },
      });

      const total = this.room.players.size - 1;
      if (this.challengeVotes.yes.size + this.challengeVotes.no.size >= total) {
        clearTimeout(this.pendingTimer);
        this._resolvePending();
      }
    }
  }

  _resolvePending() {
    const total = this.room.players.size - 1;
    const rejected = this.challengeVotes.no.size > this.challengeVotes.yes.size;
    const isDuplicate = this.chainSet.has(this.pendingWord);

    if (rejected || isDuplicate) {
      // Chain break — saboteur (submitter) loses points
      awardPoints(this.room, this.pendingPlayerId, -100);
      this.breaks++;
      this.broadcast({
        type: 'game:round-end',
        payload: {
          accepted: false,
          word: this.pendingWord,
          playerId: this.pendingPlayerId,
          reason: isDuplicate ? 'duplicate' : 'rejected',
          breaks: this.breaks,
          scores: getScores(this.room),
        },
      });
    } else {
      // Accepted
      this.chain.push(this.pendingWord);
      this.chainSet.add(this.pendingWord);
      const pts = Math.max(50, this.chain.length * 10);
      awardPoints(this.room, this.pendingPlayerId, pts);

      this.broadcast({
        type: 'game:round-end',
        payload: {
          accepted: true,
          word: this.pendingWord,
          playerId: this.pendingPlayerId,
          chain: this.chain,
          points: pts,
          scores: getScores(this.room),
        },
      });
    }

    this.pendingWord = null;
    this.pendingPlayerId = null;
    this.phase = 'playing';

    if (this.breaks >= MAX_BREAKS) { setTimeout(() => this._endGame(), 4000); return; }
    if (this.chain.length >= MAX_CHAIN) { setTimeout(() => this._winCondition(), 4000); return; }

    setTimeout(() => this._openWindow(), 3000);
  }

  _winCondition() {
    const bonus = 500;
    for (const [id] of this.room.players) { awardPoints(this.room, id, bonus); }
    this.broadcast({
      type: 'game:state-update',
      payload: { gameState: { phase: 'win', chain: this.chain, bonus, scores: getScores(this.room) } },
    });
    setTimeout(() => this.onEnd(), 5000);
  }

  _endGame() {
    this.broadcast({
      type: 'game:state-update',
      payload: { gameState: { phase: 'end', chain: this.chain, breaks: this.breaks, scores: getScores(this.room) } },
    });
    setTimeout(() => this.onEnd(), 4000);
  }

  getStateForPlayer() {
    return { game: 'chainword', chain: this.chain, breaks: this.breaks, phase: this.phase };
  }

  end() {
    clearTimeout(this.windowTimer);
    clearTimeout(this.pendingTimer);
  }
}

module.exports = ChainWord;
