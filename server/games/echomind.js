'use strict';

const { awardPoints, getScores } = require('../scoreManager.js');

const TOTAL_ROUNDS = 5;
const BASE_SEQUENCE_LENGTH = 6;
const SHOW_DURATION_MS = 4000;
const SUBMIT_DURATION_MS = 30000;
const CHAT_DURATION_MS = 30000;
const VOTE_DURATION_MS = 20000;

const ITEMS = [
  '🍎','🍊','🍋','🍇','🍓','🍉','🍑','🍒',
  '⭐','🌙','☀️','❄️','🔥','💧','🌿','🌸',
  '🐶','🐱','🐸','🦁','🐧','🦋','🐢','🦊',
];

const POSITION_FILTER = /\b(\d+|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|position|slot|index|spot|place|number)\b/gi;

class EchoMind {
  constructor(roomCode, room, broadcast, broadcastExcept, sendToPlayer, onEnd) {
    this.roomCode = roomCode;
    this.room = room;
    this.broadcast = broadcast;
    this.broadcastExcept = broadcastExcept;
    this.sendToPlayer = sendToPlayer;
    this.onEnd = onEnd;

    this.round = 0;
    this.sequence = [];
    this.assignments = new Map(); // playerId -> [positions]
    this.submissions = new Map(); // playerId -> { [pos]: item }
    this.chatHistory = [];
    this.phase = 'idle';
    this.contributionVotes = new Map(); // voterId -> playerId
    this.timers = [];
  }

  start() {
    this._startNextRound();
  }

  _clearTimers() {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  _after(ms, fn) {
    const t = setTimeout(fn, ms);
    this.timers.push(t);
    return t;
  }

  _startNextRound() {
    this._clearTimers();
    this.round++;
    if (this.round > TOTAL_ROUNDS) { this.onEnd(); return; }

    const seqLen = BASE_SEQUENCE_LENGTH + (this.round - 1);
    this.sequence = Array.from({ length: seqLen }, () => ITEMS[Math.floor(Math.random() * ITEMS.length)]);
    this.submissions = new Map();
    this.chatHistory = [];
    this.contributionVotes = new Map();

    // Distribute positions among players
    const playerIds = Array.from(this.room.players.keys());
    this.assignments = new Map();
    for (const id of playerIds) this.assignments.set(id, []);

    for (let i = 0; i < seqLen; i++) {
      const owner = playerIds[i % playerIds.length];
      this.assignments.get(owner).push(i);
    }

    this.phase = 'show';
    this.broadcast({
      type: 'game:round-start',
      payload: { round: this.round, totalRounds: TOTAL_ROUNDS, sequenceLength: seqLen, showDuration: SHOW_DURATION_MS },
    });

    // Show sequence to everyone
    this.broadcast({
      type: 'game:state-update',
      payload: { gameState: { phase: 'show', sequence: this.sequence } },
    });

    // Send individual assignments privately
    for (const [pid, positions] of this.assignments) {
      this.sendToPlayer(pid, {
        type: 'game:player-action',
        payload: { actionType: 'your-positions', actionData: { positions } },
      });
    }

    this._after(SHOW_DURATION_MS, () => this._startChat());
  }

  _startChat() {
    this.phase = 'chat';
    this.broadcast({
      type: 'game:state-update',
      payload: { gameState: { phase: 'chat', chatDuration: CHAT_DURATION_MS, submitDuration: SUBMIT_DURATION_MS } },
    });
    this._after(CHAT_DURATION_MS + SUBMIT_DURATION_MS, () => this._endSubmissions());
  }

  handleAction(playerId, action) {
    if (action.actionType === 'chat-message' && this.phase === 'chat') {
      const raw = typeof action.actionData.text === 'string' ? action.actionData.text.trim().slice(0, 200) : '';
      if (!raw) return;
      // Filter position words
      const filtered = raw.replace(POSITION_FILTER, '[?]');
      const playerName = this.room.players.get(playerId)?.name || 'Unknown';
      const entry = { playerId, playerName, text: filtered };
      this.chatHistory.push(entry);
      this.broadcast({ type: 'game:player-action', payload: { actionType: 'chat', actionData: entry } });
    }

    if (action.actionType === 'submit-sequence' && this.phase === 'chat') {
      if (this.submissions.has(playerId)) return;
      const data = action.actionData.submissions;
      const myPositions = this.assignments.get(playerId) || [];
      if (!data || typeof data !== 'object') return;
      const sanitized = {};
      for (const pos of myPositions) {
        const item = data[pos];
        if (ITEMS.includes(item)) sanitized[pos] = item;
      }
      this.submissions.set(playerId, sanitized);
      this.sendToPlayer(playerId, { type: 'game:action-result', payload: { accepted: true } });
      this.broadcast({ type: 'game:player-action', payload: { actionType: 'sequence-submitted', actionData: { playerId } } });

      if (this.submissions.size >= this.room.players.size) {
        this._clearTimers();
        this._endSubmissions();
      }
    }

    if (action.actionType === 'vote-contributor' && this.phase === 'voting') {
      if (this.contributionVotes.has(playerId)) return;
      const targetId = action.actionData.targetId;
      if (!this.room.players.has(targetId)) return;
      this.contributionVotes.set(playerId, targetId);
      this.broadcast({ type: 'game:player-action', payload: { actionType: 'contribution-voted', actionData: { playerId } } });

      if (this.contributionVotes.size >= this.room.players.size) {
        this._clearTimers();
        this._revealRound();
      }
    }
  }

  _endSubmissions() {
    this._clearTimers();

    // Build reconstructed sequence
    const reconstructed = new Array(this.sequence.length).fill(null);
    for (const [, subs] of this.submissions) {
      for (const [posStr, item] of Object.entries(subs)) {
        const pos = parseInt(posStr, 10);
        if (pos >= 0 && pos < this.sequence.length) reconstructed[pos] = item;
      }
    }

    // Score
    const correctCount = reconstructed.filter((item, i) => item === this.sequence[i]).length;
    const allCorrect = correctCount === this.sequence.length;

    const perPlayerPts = allCorrect ? Math.floor(300 / this.room.players.size) : 0;
    if (allCorrect) {
      for (const [id] of this.room.players) awardPoints(this.room, id, perPlayerPts);
    }

    this.phase = 'voting';

    this.broadcast({
      type: 'game:state-update',
      payload: {
        gameState: {
          phase: 'voting',
          original: this.sequence,
          reconstructed,
          correctCount,
          totalCount: this.sequence.length,
          allCorrect,
          pointsEarned: perPlayerPts,
          voteDuration: VOTE_DURATION_MS,
          players: Array.from(this.room.players.values()).map(p => ({ id: p.id, name: p.name, avatarId: p.avatarId })),
        },
      },
    });

    this._after(VOTE_DURATION_MS, () => this._revealRound());
  }

  _revealRound() {
    this._clearTimers();
    const tally = {};
    for (const targetId of this.contributionVotes.values()) {
      tally[targetId] = (tally[targetId] || 0) + 1;
    }
    let mvpId = null;
    let mvpVotes = 0;
    for (const [id, count] of Object.entries(tally)) {
      if (count > mvpVotes) { mvpVotes = count; mvpId = id; }
    }
    if (mvpId) awardPoints(this.room, mvpId, 150);

    this.broadcast({
      type: 'game:round-end',
      payload: {
        round: this.round,
        mvpId,
        mvpName: this.room.players.get(mvpId)?.name,
        tally,
        scores: getScores(this.room),
      },
    });

    this._after(5000, () => this._startNextRound());
  }

  getStateForPlayer(playerId) {
    return {
      game: 'echomind',
      round: this.round,
      phase: this.phase,
      myPositions: this.assignments.get(playerId) || [],
    };
  }

  end() {
    this._clearTimers();
  }
}

module.exports = EchoMind;
