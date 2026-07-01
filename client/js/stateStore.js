'use strict';

const store = {
  playerId: null,
  playerName: null,
  avatarId: null,
  roomCode: null,
  isHost: false,
  players: [],
  currentGame: null,
  gameState: null,

  update(patch) {
    Object.assign(this, patch);
  },

  getPlayer(id) {
    return this.players.find(p => p.id === (id || this.playerId));
  },

  getSelf() {
    return this.getPlayer(this.playerId);
  },
};
