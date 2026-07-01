'use strict';

const { awardPoints, getScores } = require('../scoreManager.js');

const QUESTIONS = [
  { id: 'food', text: 'A food you genuinely hate' },
  { id: 'place', text: 'A famous place you have never been to' },
  { id: 'fear', text: 'An irrational fear you have' },
  { id: 'skill', text: 'A useless skill you actually have' },
  { id: 'lie', text: 'Something you always lie about' },
  { id: 'obsession', text: 'A childhood obsession' },
  { id: 'rule', text: 'A rule you always break' },
  { id: 'habit', text: 'An embarrassing habit' },
];

const VOTE_DURATION_MS = 20000;
const ANSWER_DURATION_MS = 60000;

class TruthBomb {
  constructor(roomCode, room, broadcast, broadcastExcept, sendToPlayer, onEnd) {
    this.roomCode = roomCode;
    this.room = room;
    this.broadcast = broadcast;
    this.broadcastExcept = broadcastExcept;
    this.sendToPlayer = sendToPlayer;
    this.onEnd = onEnd;

    this.phase = 'questionnaire'; // questionnaire -> rounds
    this.questionnaire = new Map(); // playerId -> { q: answer }
    this.questionnaireAnswered = new Set();
    this.round = 0;
    this.subjectOrder = [];
    this.currentSubject = null;
    this.realFact = null;
    this.fakeFacts = [];
    this.allFacts = [];
    this.votes = new Map(); // voterId -> factIndex
    this.voteTimer = null;
    this.answerTimer = null;
  }

  start() {
    this.subjectOrder = Array.from(this.room.players.keys());
    this._shuffleArray(this.subjectOrder);
    this.broadcast({
      type: 'game:state-update',
      payload: { gameState: { phase: 'questionnaire', questions: QUESTIONS, duration: ANSWER_DURATION_MS } },
    });
    this.answerTimer = setTimeout(() => this._finishQuestionnaire(), ANSWER_DURATION_MS);
  }

  handleAction(playerId, action) {
    if (this.phase === 'questionnaire' && action.actionType === 'submit-answers') {
      if (this.questionnaireAnswered.has(playerId)) return;
      const answers = action.actionData.answers;
      if (!answers || typeof answers !== 'object') return;

      const sanitized = {};
      for (const q of QUESTIONS) {
        const val = answers[q.id];
        if (typeof val === 'string') {
          sanitized[q.id] = val.trim().slice(0, 100);
        } else {
          sanitized[q.id] = 'Nothing';
        }
      }
      this.questionnaire.set(playerId, sanitized);
      this.questionnaireAnswered.add(playerId);

      this.sendToPlayer(playerId, { type: 'game:action-result', payload: { accepted: true, reason: 'answers-received' } });

      // Broadcast presence
      this.broadcast({
        type: 'game:player-action',
        payload: { actionType: 'questionnaire-submitted', actionData: { playerId } },
      });

      if (this.questionnaireAnswered.size === this.room.players.size) {
        clearTimeout(this.answerTimer);
        this._finishQuestionnaire();
      }
    }

    if (this.phase === 'voting' && action.actionType === 'vote') {
      if (this.votes.has(playerId)) return;
      if (playerId === this.currentSubject) return;
      const idx = action.actionData.factIndex;
      if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx >= this.allFacts.length) return;

      this.votes.set(playerId, idx);
      this.broadcast({
        type: 'game:player-action',
        payload: { actionType: 'vote-submitted', actionData: { playerId } },
      });

      const eligibleVoters = Array.from(this.room.players.keys()).filter(id => id !== this.currentSubject);
      if (this.votes.size >= eligibleVoters.length) {
        clearTimeout(this.voteTimer);
        this._revealVotes();
      }
    }
  }

  _finishQuestionnaire() {
    clearTimeout(this.answerTimer);
    this.phase = 'rounds';
    this._startNextRound();
  }

  _startNextRound() {
    this.round++;
    if (this.round > this.subjectOrder.length) { this.onEnd(); return; }

    this.currentSubject = this.subjectOrder[this.round - 1];
    const subjectAnswers = this.questionnaire.get(this.currentSubject) || {};
    const questionKeys = Object.keys(subjectAnswers).filter(k => subjectAnswers[k] && subjectAnswers[k] !== 'Nothing');

    if (questionKeys.length === 0) {
      this._startNextRound();
      return;
    }

    const chosenKey = questionKeys[Math.floor(Math.random() * questionKeys.length)];
    const chosenQuestion = QUESTIONS.find(q => q.id === chosenKey);
    this.realFact = { text: subjectAnswers[chosenKey], question: chosenQuestion?.text || chosenKey };

    // Collect fakes from other players' answers to the same question
    this.fakeFacts = [];
    for (const [pid, answers] of this.questionnaire) {
      if (pid === this.currentSubject) continue;
      if (answers[chosenKey] && answers[chosenKey] !== 'Nothing') {
        this.fakeFacts.push({ text: answers[chosenKey] });
      }
      if (this.fakeFacts.length >= 3) break;
    }

    // Pad if not enough real fakes
    while (this.fakeFacts.length < 3) {
      this.fakeFacts.push({ text: this._generateFallbackFake(chosenKey) });
    }

    // Shuffle into allFacts with real one embedded
    this.allFacts = this._shuffleArray([
      { text: this.realFact.text, isReal: true },
      ...this.fakeFacts.slice(0, 3).map(f => ({ text: f.text, isReal: false })),
    ]);

    this.realFactIndex = this.allFacts.findIndex(f => f.isReal);
    this.votes = new Map();
    this.phase = 'voting';

    const subjectName = this.room.players.get(this.currentSubject)?.name || 'Unknown';
    this.broadcast({
      type: 'game:round-start',
      payload: {
        round: this.round,
        totalRounds: this.subjectOrder.length,
        subjectId: this.currentSubject,
        subjectName,
        question: this.realFact.question,
        facts: this.allFacts.map((f, i) => ({ index: i, text: f.text })),
        duration: VOTE_DURATION_MS,
      },
    });

    this.voteTimer = setTimeout(() => this._revealVotes(), VOTE_DURATION_MS);
  }

  _revealVotes() {
    clearTimeout(this.voteTimer);
    this.phase = 'reveal';

    const voteBreakdown = {};
    for (const [voterId, idx] of this.votes) {
      const voterName = this.room.players.get(voterId)?.name || 'Unknown';
      if (!voteBreakdown[idx]) voteBreakdown[idx] = [];
      voteBreakdown[idx].push({ playerId: voterId, name: voterName });
    }

    const eligibleVoters = Array.from(this.room.players.keys()).filter(id => id !== this.currentSubject);
    const correctVoters = eligibleVoters.filter(id => this.votes.get(id) === this.realFactIndex);
    const subjectWins = correctVoters.length < Math.ceil(eligibleVoters.length / 2);

    if (subjectWins) {
      awardPoints(this.room, this.currentSubject, 300);
    }
    for (const id of correctVoters) {
      awardPoints(this.room, id, 200);
    }

    this.broadcast({ type: 'game:score-update', payload: { scores: getScores(this.room) } });
    this.broadcast({
      type: 'game:round-end',
      payload: {
        round: this.round,
        realFactIndex: this.realFactIndex,
        realFact: this.realFact.text,
        voteBreakdown,
        correctVoters: correctVoters.map(id => ({ playerId: id, name: this.room.players.get(id)?.name })),
        subjectWon: subjectWins,
        scores: getScores(this.room),
      },
    });

    setTimeout(() => this._startNextRound(), 6000);
  }

  _generateFallbackFake(questionKey) {
    const fallbacks = {
      food: 'Olives', place: 'The Eiffel Tower', fear: 'Escalators',
      skill: 'Whistling backwards', lie: 'How much I slept', obsession: 'Collecting erasers',
      rule: 'The 5-second rule', habit: 'Talking to plants',
    };
    return fallbacks[questionKey] || 'Something embarrassing';
  }

  _shuffleArray(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  getStateForPlayer(playerId) {
    return { game: 'truthbomb', phase: this.phase, round: this.round, hasVoted: this.votes.has(playerId) };
  }

  end() {
    clearTimeout(this.voteTimer);
    clearTimeout(this.answerTimer);
  }
}

module.exports = TruthBomb;
