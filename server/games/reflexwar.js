'use strict';

const { awardPoints, getScores } = require('../scoreManager.js');

const STIMULI_PER_ROUND = 20;
const TOTAL_ROUNDS = 3;
const BASE_INTERVAL_MS = 2500;
const MIN_INTERVAL_MS = 1200;
const INTERVAL_STEP_MS = 100;
const STEPS_PER_REDUCTION = 4;
const SHAPES = ['circle', 'square', 'triangle', 'diamond'];

class ReflexWar {
  constructor(roomCode, room, broadcast, broadcastExcept, sendToPlayer, onEnd) {
    this.roomCode = roomCode;
    this.room = room;
    this.broadcast = broadcast;
    this.broadcastExcept = broadcastExcept;
    this.sendToPlayer = sendToPlayer;
    this.onEnd = onEnd;

    this.round = 0;
    this.stimulusIndex = 0;
    this.stimulusTimer = null;
    this.stimulusTimestamp = 0;
    this.currentStimulus = null;
    this.prevShape = null;
    this.responses = new Map(); // playerId -> responded
    this.rttEstimates = new Map(); // playerId -> avgRTT
    this.pongTimestamps = new Map();
  }

  start() {
    this._startRound();
  }

  _startRound() {
    this.round++;
    if (this.round > TOTAL_ROUNDS) { this.onEnd(); return; }
    this.stimulusIndex = 0;

    this.broadcast({
      type: 'game:round-start',
      payload: { round: this.round, totalRounds: TOTAL_ROUNDS, stimuliCount: STIMULI_PER_ROUND },
    });

    setTimeout(() => this._fireStimulus(), 2000);
  }

  _currentInterval() {
    const reductions = Math.floor(this.stimulusIndex / STEPS_PER_REDUCTION);
    const interval = BASE_INTERVAL_MS - reductions * INTERVAL_STEP_MS;
    return Math.max(interval, MIN_INTERVAL_MS);
  }

  _fireStimulus() {
    if (this.stimulusIndex >= STIMULI_PER_ROUND) {
      this.broadcast({ type: 'game:score-update', payload: { scores: getScores(this.room) } });
      setTimeout(() => this._startRound(), 4000);
      return;
    }

    const types = ['green', 'red', 'shape'];
    const typeIndex = Math.floor(Math.random() * types.length);
    const type = types[typeIndex];
    let shape = null;

    if (type === 'shape') {
      shape = SHAPES[Math.floor(Math.random() * SHAPES.length)];
    }

    this.currentStimulus = { type, shape, prevShape: this.prevShape };
    this.stimulusTimestamp = Date.now();
    this.responses = new Map();

    this.broadcast({
      type: 'game:state-update',
      payload: {
        gameState: {
          phase: 'stimulus',
          stimulusIndex: this.stimulusIndex,
          stimulus: { type, shape, prevShape: this.prevShape },
          serverTimestamp: this.stimulusTimestamp,
        },
      },
    });

    if (type === 'shape') this.prevShape = shape;

    this.stimulusTimer = setTimeout(() => {
      this.currentStimulus = null;
      this.stimulusIndex++;
      this.broadcast({
        type: 'game:state-update',
        payload: { gameState: { phase: 'idle', stimulusIndex: this.stimulusIndex } },
      });
      setTimeout(() => this._fireStimulus(), this._currentInterval());
    }, 1500);
  }

  handleAction(playerId, action) {
    if (action.actionType === 'pong-rtt') {
      // Track RTT for latency compensation
      const clientTs = action.actionData.clientTimestamp;
      if (typeof clientTs === 'number') {
        const rtt = Date.now() - clientTs;
        const prev = this.rttEstimates.get(playerId) ?? rtt;
        this.rttEstimates.set(playerId, Math.round(prev * 0.8 + rtt * 0.2));
      }
      return;
    }

    if (action.actionType === 'tap' && this.currentStimulus) {
      if (this.responses.has(playerId)) return;
      this.responses.set(playerId, true);

      const clientTimestamp = typeof action.actionData.timestamp === 'number' ? action.actionData.timestamp : Date.now();
      const rtt = this.rttEstimates.get(playerId) ?? 100;
      const latencyAdjusted = Math.max(0, clientTimestamp - this.stimulusTimestamp - Math.round(rtt / 2));

      const { type, shape, prevShape } = this.currentStimulus;

      let correct = false;
      let pts = 0;

      if (type === 'green') {
        correct = true;
        pts = Math.max(10, 300 - Math.floor(latencyAdjusted / 5));
      } else if (type === 'red') {
        correct = false; // tapping red is wrong
        pts = -100;
      } else if (type === 'shape') {
        correct = shape === prevShape;
        pts = correct ? Math.max(10, 300 - Math.floor(latencyAdjusted / 5)) : -100;
      }

      awardPoints(this.room, playerId, pts);

      this.sendToPlayer(playerId, {
        type: 'game:action-result',
        payload: { accepted: true, correct, points: pts, reactionMs: latencyAdjusted },
      });

      this.broadcast({
        type: 'game:player-action',
        payload: { actionType: 'tapped', actionData: { playerId, correct, reactionMs: latencyAdjusted } },
      });
      return;
    }

    if (action.actionType === 'no-tap-red' && this.currentStimulus?.type === 'red') {
      // Correctly resisting
      if (this.responses.has(playerId)) return;
      this.responses.set(playerId, true);
      awardPoints(this.room, playerId, 150);
      this.sendToPlayer(playerId, { type: 'game:action-result', payload: { accepted: true, correct: true, points: 150 } });
    }
  }

  getStateForPlayer() {
    return { game: 'reflexwar', round: this.round, stimulusIndex: this.stimulusIndex };
  }

  end() {
    clearTimeout(this.stimulusTimer);
  }
}

module.exports = ReflexWar;
