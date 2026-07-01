'use strict';

const READY_STATES = { OPEN: 1 };

const MAX_PLAYERS = 8;
const ROOM_CODE_LENGTH = 6;
const RECONNECT_WINDOW_MS = 30000;
const HEARTBEAT_INTERVAL_MS = 20000;
const HEARTBEAT_TIMEOUT_MS = 10000;

const VALID_GAMES = ['voltdraw', 'truthbomb', 'chainword', 'reflexwar', 'alibi', 'echomind', 'typerace', 'worduel', 'tictactoe'];

const VALID_AVATARS = [
  '🦊','🐼','🦁','🐸','🦄','🐙','🦋','🐢','🦀','🦩','🐝','🦔'
];

const NAME_MAX_LENGTH = 20;
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

module.exports = {
  READY_STATES,
  MAX_PLAYERS,
  ROOM_CODE_LENGTH,
  RECONNECT_WINDOW_MS,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  VALID_GAMES,
  VALID_AVATARS,
  NAME_MAX_LENGTH,
  ROOM_CODE_CHARS,
};
