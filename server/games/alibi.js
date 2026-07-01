'use strict';

const { awardPoints, getScores } = require('../scoreManager.js');

const SCENARIOS = [
  'Someone ate the last slice of birthday cake before the party even started.',
  'The office printer was mysteriously full of glitter.',
  'All the sugar was replaced with salt in the break room.',
  'Someone rearranged all the furniture in the living room overnight.',
  'The WiFi password was changed without telling anyone.',
  'Every clock in the house was set 30 minutes ahead.',
  'The TV remote went missing right before the big match.',
  'Someone used the last of the shampoo and put the empty bottle back.',
];

const ALIBI_DURATION_MS = 60000;
const QUESTION_DURATION_MS = 30000;
const VOTE_DURATION_MS = 25000;
const DEBRIEF_DURATION_MS = 60000;
const POSITION_REGEX = /\b(north|south|east|west|left|right|above|below|beside|between|behind|front|back|upstairs|downstairs|room\s+\d|floor\s+\d|\d+(st|nd|rd|th)\s+floor)\b/gi;

class Alibi {
  constructor(roomCode, room, broadcast, broadcastExcept, sendToPlayer, onEnd) {
    this.roomCode = roomCode;
    this.room = room;
    this.broadcast = broadcast;
    this.broadcastExcept = broadcastExcept;
    this.sendToPlayer = sendToPlayer;
    this.onEnd = onEnd;

    this.phase = 'alibi'; // alibi | questioning | voting | debrief
    this.suspectId = null;
    this.scenario = null;
    this.alibis = new Map(); // playerId -> alibi text
    this.alibiSubmitted = new Set();
    this.questionOrder = [];
    this.questionIndex = 0;
    this.questionAnswers = []; // { askerId, targetId, question, answer }
    this.currentQuestion = null;
    this.votes = new Map(); // voterId -> suspectPlayerId
    this.alibiTimer = null;
    this.questionTimer = null;
    this.voteTimer = null;
  }

  start() {
    const playerIds = Array.from(this.room.players.keys());
    this.suspectId = playerIds[Math.floor(Math.random() * playerIds.length)];
    this.scenario = SCENARIOS[Math.floor(Math.random() * SCENARIOS.length)];
    this.phase = 'alibi';
    this.alibis = new Map();
    this.alibiSubmitted = new Set();

    // Tell suspect privately
    this.sendToPlayer(this.suspectId, {
      type: 'game:player-action',
      payload: { actionType: 'role-assignment', actionData: { role: 'suspect', scenario: this.scenario } },
    });

    this.broadcast({
      type: 'game:state-update',
      payload: {
        gameState: {
          phase: 'alibi',
          scenario: this.scenario,
          duration: ALIBI_DURATION_MS,
          playerCount: playerIds.length,
        },
      },
    });

    this.alibiTimer = setTimeout(() => this._startQuestioning(), ALIBI_DURATION_MS);
  }

  handleAction(playerId, action) {
    if (this.phase === 'alibi' && action.actionType === 'submit-alibi') {
      if (this.alibiSubmitted.has(playerId)) return;
      const text = typeof action.actionData.text === 'string' ? action.actionData.text.trim().slice(0, 300) : '';
      if (!text) return;
      this.alibis.set(playerId, text);
      this.alibiSubmitted.add(playerId);
      this.sendToPlayer(playerId, { type: 'game:action-result', payload: { accepted: true } });
      this.broadcast({ type: 'game:player-action', payload: { actionType: 'alibi-submitted', actionData: { playerId } } });

      if (this.alibiSubmitted.size >= this.room.players.size) {
        clearTimeout(this.alibiTimer);
        this._startQuestioning();
      }
    }

    if (this.phase === 'questioning' && action.actionType === 'ask-question') {
      const current = this.questionOrder[this.questionIndex];
      if (!current || playerId !== current.askerId) return;
      if (this.currentQuestion?.asked) return;
      const text = typeof action.actionData.text === 'string' ? action.actionData.text.trim().slice(0, 200) : '';
      const targetId = action.actionData.targetId;
      if (!text || !this.room.players.has(targetId)) return;

      if (this.currentQuestion) this.currentQuestion.asked = true;
      else this.currentQuestion = { asked: true };

      const targetName = this.room.players.get(targetId)?.name || 'Unknown';
      const askerName = this.room.players.get(playerId)?.name || 'Unknown';
      this.currentQuestion.targetId = targetId;
      this.broadcast({
        type: 'game:player-action',
        payload: { actionType: 'question-asked', actionData: { askerId: playerId, askerName, targetId, targetName, question: text } },
      });
    }

    if (this.phase === 'questioning' && action.actionType === 'answer-question') {
      const current = this.questionOrder[this.questionIndex];
      // The target player answers — check that the current question was directed at this player
      if (!current || !this.currentQuestion || this.currentQuestion.targetId !== playerId) return;
      const raw = typeof action.actionData.text === 'string' ? action.actionData.text.trim().slice(0, 300) : '';
      if (!raw) return;

      const sanitized = raw.replace(POSITION_REGEX, '[location removed]');

      this.broadcast({
        type: 'game:player-action',
        payload: { actionType: 'question-answered', actionData: { playerId, answer: sanitized } },
      });

      clearTimeout(this.questionTimer);
      this._nextQuestion();
    }

    if (this.phase === 'voting' && action.actionType === 'vote-suspect') {
      if (this.votes.has(playerId)) return;
      const targetId = action.actionData.targetId;
      if (!this.room.players.has(targetId)) return;
      this.votes.set(playerId, targetId);
      this.broadcast({ type: 'game:player-action', payload: { actionType: 'vote-submitted', actionData: { playerId } } });

      if (this.votes.size >= this.room.players.size) {
        clearTimeout(this.voteTimer);
        this._revealVerdict();
      }
    }
  }

  _startQuestioning() {
    clearTimeout(this.alibiTimer);
    this.phase = 'questioning';

    const allIds = Array.from(this.room.players.keys());
    this.questionOrder = allIds.map(id => ({ askerId: id }));
    this._shuffleArray(this.questionOrder);
    this.questionIndex = 0;
    this.currentQuestion = null;

    // Broadcast all alibis
    const alibiMap = {};
    for (const [id, text] of this.alibis) {
      alibiMap[id] = { name: this.room.players.get(id)?.name, text };
    }

    this.broadcast({
      type: 'game:state-update',
      payload: { gameState: { phase: 'questioning', alibis: alibiMap, questionOrder: this.questionOrder } },
    });

    this._nextQuestion();
  }

  _nextQuestion() {
    this.questionIndex++;
    if (this.questionIndex > this.questionOrder.length) {
      this._startVoting();
      return;
    }

    const current = this.questionOrder[this.questionIndex - 1];
    const askerName = this.room.players.get(current.askerId)?.name || 'Unknown';

    this.broadcast({
      type: 'game:state-update',
      payload: {
        gameState: {
          phase: 'questioning',
          currentAskerId: current.askerId,
          askerName,
          questionIndex: this.questionIndex,
          total: this.questionOrder.length,
          duration: QUESTION_DURATION_MS,
        },
      },
    });

    this.questionTimer = setTimeout(() => this._nextQuestion(), QUESTION_DURATION_MS);
  }

  _startVoting() {
    clearTimeout(this.questionTimer);
    this.phase = 'voting';
    this.votes = new Map();

    this.broadcast({
      type: 'game:state-update',
      payload: {
        gameState: {
          phase: 'voting',
          players: Array.from(this.room.players.values()).map(p => ({ id: p.id, name: p.name, avatarId: p.avatarId })),
          duration: VOTE_DURATION_MS,
        },
      },
    });

    this.voteTimer = setTimeout(() => this._revealVerdict(), VOTE_DURATION_MS);
  }

  _revealVerdict() {
    clearTimeout(this.voteTimer);
    this.phase = 'debrief';

    const voteTally = {};
    for (const targetId of this.votes.values()) {
      voteTally[targetId] = (voteTally[targetId] || 0) + 1;
    }

    const mostVotedId = Object.entries(voteTally).sort((a, b) => b[1] - a[1])[0]?.[0];
    const caughtSuspect = mostVotedId === this.suspectId;

    if (caughtSuspect) {
      // Voters who voted correctly get 200 pts each
      for (const [voterId, targetId] of this.votes) {
        if (targetId === this.suspectId) awardPoints(this.room, voterId, 200);
      }
    } else {
      // Suspect escapes: 300 pts
      awardPoints(this.room, this.suspectId, 300);
    }

    this.broadcast({ type: 'game:score-update', payload: { scores: getScores(this.room) } });
    const suspectName = this.room.players.get(this.suspectId)?.name || 'Unknown';

    this.broadcast({
      type: 'game:round-end',
      payload: {
        suspectId: this.suspectId,
        suspectName,
        caughtSuspect,
        voteTally,
        scores: getScores(this.room),
        scenario: this.scenario,
        alibis: Object.fromEntries(
          Array.from(this.alibis.entries()).map(([id, text]) => [id, { name: this.room.players.get(id)?.name, text }])
        ),
      },
    });

    setTimeout(() => this.onEnd(), DEBRIEF_DURATION_MS);
  }

  _shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  getStateForPlayer() {
    return { game: 'alibi', phase: this.phase };
  }

  end() {
    clearTimeout(this.alibiTimer);
    clearTimeout(this.questionTimer);
    clearTimeout(this.voteTimer);
  }
}

module.exports = Alibi;
