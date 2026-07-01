'use strict';

/**
 * AI Judge — uses NVIDIA NIM (meta/llama-3.1-8b-instruct) to decide
 * whether a player's guess semantically matches the drawing category.
 *
 * Falls back to exact/synonym matching if the API key is missing or
 * the request fails, so the game always works.
 *
 * Set NVIDIA_API_KEY in your environment (or a .env file loaded before
 * the server starts) to enable AI judging.
 */

const NVIDIA_API_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const MODEL = 'meta/llama-3.1-8b-instruct';

// Read key lazily so dotenv has time to load before first use
function _getKey() { return process.env.NVIDIA_API_KEY || ''; }

// Simple synonym map as fallback when API is not available
const SYNONYMS = {
  'household item': ['household item', 'household object', 'home item', 'home object', 'domestic item'],
  'animal': ['animal', 'creature', 'beast', 'critter', 'pet', 'wildlife', 'mammal', 'bird', 'fish', 'insect', 'reptile'],
  'feeling': ['feeling', 'emotion', 'mood', 'sentiment', 'sensation'],
  'vehicle': ['vehicle', 'car', 'truck', 'boat', 'plane', 'aircraft', 'transport', 'automobile'],
  'food': ['food', 'meal', 'dish', 'snack', 'drink', 'beverage', 'cuisine', 'ingredient'],
  'sport': ['sport', 'game', 'activity', 'exercise', 'athletics'],
  'building': ['building', 'structure', 'house', 'tower', 'construction', 'architecture'],
  'tool': ['tool', 'instrument', 'device', 'gadget', 'equipment', 'implement'],
  'musical instrument': ['musical instrument', 'instrument', 'music', 'musical'],
  'piece of furniture': ['piece of furniture', 'furniture', 'furnishing'],
};

/**
 * Returns true if the guess is semantically correct for the category.
 * Uses the NVIDIA LLM API when available, falls back to synonym matching.
 *
 * @param {string} guess      - The player's typed guess
 * @param {string} category   - The drawing category (e.g. "animal")
 * @returns {Promise<{correct: boolean, method: 'ai'|'fallback'}>}
 */
async function judgeGuess(guess, category) {
  if (_getKey()) {
    try {
      return await _aiJudge(guess, category);
    } catch (err) {
      console.warn('[aiJudge] API error, falling back to synonym match:', err.message);
    }
  }
  return _fallbackJudge(guess, category);
}

async function _aiJudge(guess, category) {
  const key = _getKey();
  const prompt = [
    {
      role: 'system',
      content:
        'You are a judge in a drawing game. A player is drawing a picture of something in a specific category. ' +
        'Your job is to decide if the guesser\'s answer correctly identifies the category being drawn. ' +
        'Be generous — if the guess is a specific example of the category (e.g. "dog" for "animal"), count it as correct. ' +
        'Reply with exactly one word: YES or NO.',
    },
    {
      role: 'user',
      content: `Category being drawn: "${category}"\nPlayer's guess: "${guess}"\nIs the guess correct?`,
    },
  ];

  const response = await fetch(NVIDIA_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages: prompt,
      temperature: 0.1,
      max_tokens: 5,
    }),
    signal: AbortSignal.timeout(4000), // 4s hard timeout so game isn't blocked
  });

  if (!response.ok) {
    throw new Error(`NVIDIA API ${response.status}: ${await response.text()}`);
  }

  const data = await response.json();
  const answer = (data.choices?.[0]?.message?.content || '').trim().toUpperCase();
  return { correct: answer.startsWith('YES'), method: 'ai' };
}

function _fallbackJudge(guess, category) {
  const g = guess.toLowerCase().trim();
  const c = category.toLowerCase().trim();

  // Exact match
  if (g === c) return { correct: true, method: 'fallback' };

  // Synonym table
  const synonyms = SYNONYMS[c] || [];
  if (synonyms.some(s => g === s || g.includes(s) || s.includes(g))) {
    return { correct: true, method: 'fallback' };
  }

  // Check if guess is contained in category or vice-versa (e.g. "furniture" for "piece of furniture")
  if (c.includes(g) || g.includes(c)) return { correct: true, method: 'fallback' };

  return { correct: false, method: 'fallback' };
}

module.exports = { judgeGuess };
