'use strict';

function awardPoints(room, playerId, points) {
  const player = room.players.get(playerId);
  if (!player) return;
  player.score = (player.score || 0) + points;
  const prev = room.sessionScores.get(playerId) || 0;
  room.sessionScores.set(playerId, prev + points);
}

function getScores(room) {
  const scores = {};
  for (const [id, player] of room.players) {
    scores[id] = {
      name: player.name,
      avatarId: player.avatarId,
      gameScore: player.score || 0,
      sessionScore: room.sessionScores.get(id) || 0,
    };
  }
  return scores;
}

function buildSessionSummary(room) {
  const scores = getScores(room);
  let mvpId = null;
  let mvpScore = -1;
  for (const [id, s] of Object.entries(scores)) {
    if (s.sessionScore > mvpScore) { mvpScore = s.sessionScore; mvpId = id; }
  }
  return { scores, mvp: mvpId };
}

module.exports = { awardPoints, getScores, buildSessionSummary };
