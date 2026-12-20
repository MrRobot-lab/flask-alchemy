// Deterministic PRNG (Mulberry32) so every level number has a reproducible, fair layout.
export function createRng(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TUBE_CAPACITY = 4;
export const MAX_EXTRA_TUBES = 2;
export const MAX_COLORS = 16;

/**
 * Progressive flask depth:
 * - Levels 1-10:   4 layers per flask
 * - Levels 11-20:  5 layers per flask
 * - Levels 21-40:  6 layers per flask
 * - Levels 41-60:  7 layers per flask
 * - Levels 61+:    8 layers per flask
 */
export function getCapacityForLevel(levelNumber) {
  const lvl = Math.max(1, Math.floor(levelNumber));
  if (lvl <= 10) return 4;
  if (lvl <= 20) return 5;
  if (lvl <= 40) return 6;
  if (lvl <= 60) return 7;
  return 8;
}

/**
 * Endgame chapter modifiers for levels 61-100 (rotating every 10 levels):
 * - 61-70:  'mystery'       — Lower layers concealed as '?' until uncovered
 * - 71-80:  'move_limit'    — Tight fair move budget anchored to verified solution
 * - 81-90:  'sealed_flask'  — Last empty flask is rune-sealed until 1st flask is completed
 * - 91-100: 'master_trial'  — Combined Mystery '?' + Rune Seal + Move Budget
 *
 * Early & mid-game levels (Levels 4-60) also introduce crisp puzzle modifiers
 * ('mystery', 'color_filter', 'move_limit', 'sealed_flask') on a 5-level staircase
 * so genuine puzzle deduction starts immediately instead of waiting until Level 61!
 */
export function getModifierForLevel(levelNumber) {
  const lvl = Math.max(1, Math.floor(levelNumber));
  if (lvl >= 61) {
    const bucket = Math.floor((lvl - 61) / 10) % 4;
    if (bucket === 0) return 'color_filter';
    if (bucket === 1) return 'move_limit';
    if (bucket === 2) return 'sealed_flask';
    return 'master_trial';
  }
  if (lvl <= 4) return null;
  if (lvl === 5) return 'color_filter';
  if (lvl === 8) return 'move_limit';
  if (lvl === 10) return 'sealed_flask';
  if (lvl <= 10) return null;

  const tier = Math.floor((lvl - 1) / 5);
  const pos = (lvl - 1) % 5; // 0..4 (4 = every 5th tier boss!)
  if (pos === 0 || pos === 3) return null;
  if (pos === 1) return tier % 2 === 0 ? 'color_filter' : 'move_limit';
  if (pos === 2) return tier % 2 === 0 ? 'move_limit' : 'color_filter';
  return 'sealed_flask';
}

// Base colors for each 5-level difficulty tier (0..19 -> Levels 1..100).
// Every 5 levels steps up color count, layer depth, or tactical pressure!
const TIER_BASE_COLORS = [
  5,  // 1-5   (4 layers; Lvl 1 warm-up = 4)
  6,  // 6-10  (4 layers -> 6..7 colors)
  7,  // 11-15 (5 layers -> 7..8 colors)
  8,  // 16-20 (5 layers -> 8..9 colors)
  8,  // 21-25 (6 layers -> 8..9 colors)
  9,  // 26-30 (6 layers -> 9..10 colors)
  10, // 31-35 (6 layers -> 10..11 colors)
  11, // 36-40 (6 layers -> 11..12 colors)
  10, // 41-45 (7 layers -> 10..11 colors)
  11, // 46-50 (7 layers -> 11..12 colors)
  12, // 51-55 (7 layers -> 12..13 colors)
  13, // 56-60 (7 layers -> 13..14 colors)
  11, // 61-65 (8 layers Mystery -> 11..12 colors)
  12, // 66-70 (8 layers Mystery -> 12..13 colors)
  13, // 71-75 (8 layers Move Limit -> 13..14 colors)
  14, // 76-80 (8 layers Move Limit -> 14..15 colors)
  14, // 81-85 (8 layers Rune Seal -> 14..15 colors)
  15, // 86-90 (8 layers Rune Seal -> 15..16 colors)
  15, // 91-95 (8 layers Master Trial -> 15..16 colors)
  16, // 96-100+ (8 layers Master Trial -> all 16 colors!)
];

export function getLevelConfig(levelNumber) {
  const lvl = Math.max(1, Math.floor(levelNumber));
  const capacity = getCapacityForLevel(lvl);
  const tier = Math.floor((lvl - 1) / 5);
  const posInTier = (lvl - 1) % 5;
  const modifier = getModifierForLevel(lvl);

  let colorCount;
  if (lvl === 1) {
    colorCount = 4;
  } else {
    const base = TIER_BASE_COLORS[Math.min(tier, TIER_BASE_COLORS.length - 1)];
    const lateStep = posInTier >= 3 ? 1 : 0;
    colorCount = Math.min(MAX_COLORS, base + lateStep);
  }

  const isTierBoss = lvl >= 5 && posInTier === 4;
  const hasSealedFlask = modifier === 'sealed_flask' || modifier === 'master_trial';
  const hasColorFilter = modifier === 'color_filter';
  const mysteryMode = false;
  const hasMoveLimit =
    modifier === 'move_limit' ||
    modifier === 'master_trial' ||
    (isTierBoss && lvl >= 20 && lvl <= 60 && tier % 2 === 1);

  const isHard = Boolean(modifier) || isTierBoss;

  // Tight 1-empty core puzzle! Whenever a 2nd empty flask is present on Lvl 2+,
  // it is either Rune-Sealed, Color-Filtered, or reserved for giant 7-8 layer / 11+ color boards.
  const needsSecondEmpty =
    lvl === 1 || hasSealedFlask || hasColorFilter || capacity >= 7 || colorCount >= 11;
  const emptyCount = needsSecondEmpty ? 2 : 1;
  // Reverse-shuffle always operates with 1 open empty on constrained 2-empty boards
  // so the board is mathematically 100% solvable even BEFORE breaking a Rune Seal or using a Color Filter!
  const shuffleEmptyCount = lvl === 1 ? 2 : hasSealedFlask || hasColorFilter ? 1 : emptyCount;

  const shuffleSteps = Math.min(
    640,
    56 + colorCount * capacity * 4 + Math.min(lvl, 100) * 2 + tier * 6 + (isHard ? 40 : 0)
  );

  return {
    level: lvl,
    tier: tier + 1,
    colorCount,
    emptyCount,
    shuffleEmptyCount,
    totalTubes: colorCount + emptyCount,
    capacity,
    shuffleSteps,
    isHard,
    isTierBoss,
    mysteryMode,
    modifier,
    hasSealedFlask,
    hasColorFilter,
    hasMoveLimit,
  };
}

/**
 * Computes 1-3 star rating for a completed level based on parMoves and extra flasks used.
 * Every extra flask obtained via rewarded ad immediately deducts 1 star (minimum 1★ on completion).
 */
export function computeLevelStars(movesMade, parMoves, extraTubesUsed = 0) {
  const par = Math.max(4, Number(parMoves || 10));
  let stars = 1;
  if (movesMade <= par + 2) stars = 3;
  else if (movesMade <= par + 8) stars = 2;
  const penalty = Math.max(0, Math.floor(Number(extraTubesUsed || 0)));
  return Math.max(1, stars - penalty);
}

export function cloneTubes(tubes) {
  return tubes.map((t) => t.slice());
}

export function getTopRun(tube) {
  if (!tube || tube.length === 0) {
    return { color: null, count: 0 };
  }
  const color = tube[tube.length - 1];
  let count = 1;
  for (let i = tube.length - 2; i >= 0; i--) {
    if (tube[i] === color) count++;
    else break;
  }
  return { color, count };
}

export function isTubeComplete(tube, capacity = TUBE_CAPACITY) {
  if (tube.length !== capacity) return false;
  const first = tube[0];
  for (let i = 1; i < capacity; i++) {
    if (tube[i] !== first) return false;
  }
  return true;
}

export function isTubeMonochrome(tube) {
  if (tube.length === 0) return true;
  const first = tube[0];
  for (let i = 1; i < tube.length; i++) {
    if (tube[i] !== first) return false;
  }
  return true;
}

export function canPour(tubes, fromIdx, toIdx, capacity = TUBE_CAPACITY, rules = null) {
  if (fromIdx === toIdx) return false;
  if (fromIdx < 0 || toIdx < 0 || fromIdx >= tubes.length || toIdx >= tubes.length) return false;
  if (rules) {
    if (rules.sealedIndex === fromIdx || rules.sealedIndex === toIdx) return false;
  }
  const src = tubes[fromIdx];
  const dst = tubes[toIdx];
  if (!src || !dst || src.length === 0 || dst.length >= capacity) return false;
  // Completed sealed (corked) flasks are locked in both engine and UI
  if (isTubeComplete(src, capacity)) return false;
  const srcColor = src[src.length - 1];
  if (dst.length === 0) {
    if (rules && rules.filterTubeIndex === toIdx && rules.filterColor >= 0) {
      return srcColor === rules.filterColor;
    }
    return true;
  }
  return srcColor === dst[dst.length - 1];
}

export function getPourAmount(tubes, fromIdx, toIdx, capacity = TUBE_CAPACITY, rules = null) {
  if (!canPour(tubes, fromIdx, toIdx, capacity, rules)) return 0;
  const src = tubes[fromIdx];
  const dst = tubes[toIdx];
  const { count } = getTopRun(src);
  return Math.min(count, capacity - dst.length);
}

export function applyPour(tubes, fromIdx, toIdx, capacity = TUBE_CAPACITY, rules = null) {
  const amount = getPourAmount(tubes, fromIdx, toIdx, capacity, rules);
  if (amount <= 0) return null;
  const next = cloneTubes(tubes);
  const color = next[fromIdx][next[fromIdx].length - 1];
  for (let i = 0; i < amount; i++) {
    next[toIdx].push(next[fromIdx].pop());
  }
  return {
    tubes: next,
    move: {
      from: fromIdx,
      to: toIdx,
      color,
      amount,
      completedTarget: isTubeComplete(next[toIdx], capacity),
    },
  };
}

export function isWinState(tubes, capacity = TUBE_CAPACITY) {
  for (let i = 0; i < tubes.length; i++) {
    const t = tubes[i];
    if (t.length === 0) continue;
    if (!isTubeComplete(t, capacity)) return false;
  }
  return true;
}

/**
 * Returns all valid legal moves, plus a filtered set of "meaningful" moves
 * (excluding pointless pouring of a monochrome tube into an unrestricted empty tube).
 */
export function getLegalMoves(tubes, capacity = TUBE_CAPACITY, rules = null) {
  const all = [];
  const useful = [];
  const hasOpenEmptyTargetUsed = new Set();

  for (let i = 0; i < tubes.length; i++) {
    const src = tubes[i];
    if (src.length === 0) continue;
    const srcComplete = isTubeComplete(src, capacity);
    const srcMono = isTubeMonochrome(src);

    for (let j = 0; j < tubes.length; j++) {
      if (!canPour(tubes, i, j, capacity, rules)) continue;
      const dst = tubes[j];
      const amount = getPourAmount(tubes, i, j, capacity, rules);
      const move = { from: i, to: j, amount };
      all.push(move);

      if (dst.length === 0) {
        const isFilteredDst = Boolean(rules && rules.filterTubeIndex === j && rules.filterColor >= 0);
        if (srcComplete) continue;
        // Moving a monochrome tube into a color-filter flask CAN free up an open empty flask!
        if (srcMono && !isFilteredDst) continue;
        if (!isFilteredDst) {
          if (hasOpenEmptyTargetUsed.has(i)) continue;
          hasOpenEmptyTargetUsed.add(i);
        }
      }
      useful.push(move);
    }
  }
  return { all, useful };
}

/**
 * Counts how many color transitions exist inside tubes (higher = more mixed/interesting).
 */
export function countTransitions(tubes) {
  let transitions = 0;
  for (const t of tubes) {
    for (let i = 1; i < t.length; i++) {
      if (t[i] !== t[i - 1]) transitions++;
    }
  }
  return transitions;
}

/**
 * Canonical string key for solver state deduplication.
 * Preserves identity of special flasks (sealed / color-filtered) while remaining order-independent for normal flasks.
 */
function canonicalKey(tubes, rules = null) {
  const parts = [];
  const hasSpecial = rules && (rules.sealedIndex >= 0 || (rules.filterTubeIndex >= 0 && rules.filterColor >= 0));
  for (let i = 0; i < tubes.length; i++) {
    let prefix = '';
    if (hasSpecial) {
      if (rules.sealedIndex === i) prefix = 'S:';
      else if (rules.filterTubeIndex === i && rules.filterColor >= 0) prefix = `F${rules.filterColor}:`;
    }
    parts.push(prefix + tubes[i].join(','));
  }
  return parts.sort().join('|');
}

function advanceRulesAfterMove(rules, completedTarget) {
  if (!rules || rules.sealedIndex < 0 || !completedTarget) return rules;
  return { ...rules, sealedIndex: -1 };
}

/**
 * Checks if the player is strictly within `maxDepth` moves of a dead end (default 2 moves!).
 * Returns:
 *   0  -> immediate dead end (0 useful moves left)
 *   1  -> dead end in 1 move (every legal useful move leaves 0 useful moves or only dead backtrack)
 *   2  -> dead end in 2 moves (no non-repeating path longer than 2 useful moves exists, and no win)
 *  -1  -> safe! Either a win is reachable OR there are >= 3 distinct useful moves still open.
 */
export function getDeadlockDistance(tubes, capacity = TUBE_CAPACITY, maxDepth = 2, rules = null) {
  if (isWinState(tubes, capacity)) return -1;
  const startKey = canonicalKey(tubes, rules);

  function maxSurvivalDepth(curTubes, curRules, depth, visitedOnPath) {
    if (isWinState(curTubes, capacity)) return maxDepth + 1; // win counts as alive!
    if (depth > maxDepth) return maxDepth + 1; // survived past maxDepth -> NOT near deadlock!

    const { useful } = getLegalMoves(curTubes, capacity, curRules);
    if (useful.length === 0) return depth;

    let best = depth;
    for (let i = 0; i < useful.length; i++) {
      const mv = useful[i];
      const res = applyPour(curTubes, mv.from, mv.to, capacity, curRules);
      if (!res) continue;
      if (isWinState(res.tubes, capacity)) return maxDepth + 1;
      const nextRules = advanceRulesAfterMove(curRules, res.move.completedTarget);
      const key = canonicalKey(res.tubes, nextRules);
      if (visitedOnPath.has(key)) continue;

      visitedOnPath.add(key);
      const childDepth = maxSurvivalDepth(res.tubes, nextRules, depth + 1, visitedOnPath);
      visitedOnPath.delete(key);

      if (childDepth > best) best = childDepth;
      if (best > maxDepth) return maxDepth + 1;
    }
    return best;
  }

  const visited = new Set([startKey]);
  const survival = maxSurvivalDepth(tubes, rules, 0, visited);
  return survival <= maxDepth ? survival : -1;
}

/**
 * Mathematically sound deadlock detector:
 * Explores the reachable state component up to `maxStates` canonical states.
 * Respects optional Rune Seal and Color Filter rules.
 */
export function isDeadlocked(tubes, capacity = TUBE_CAPACITY, maxStates = 300, rules = null) {
  if (isWinState(tubes, capacity)) return false;
  const startKey = canonicalKey(tubes, rules);
  const visited = new Set([startKey]);
  const queue = [{ tubes, rules }];
  let head = 0;

  while (head < queue.length) {
    if (visited.size >= maxStates) return false;
    const cur = queue[head++];
    const { useful } = getLegalMoves(cur.tubes, capacity, cur.rules);
    for (let i = 0; i < useful.length; i++) {
      const mv = useful[i];
      const res = applyPour(cur.tubes, mv.from, mv.to, capacity, cur.rules);
      if (!res) continue;
      if (isWinState(res.tubes, capacity)) return false;
      const nextRules = advanceRulesAfterMove(cur.rules, res.move.completedTarget);
      const key = canonicalKey(res.tubes, nextRules);
      if (!visited.has(key)) {
        visited.add(key);
        if (visited.size >= maxStates) return false;
        queue.push({ tubes: res.tubes, rules: nextRules });
      }
    }
  }
  return true;
}

/**
 * Fast bounded Best-First solver (supports optional Rune Seal & Color Filter rules).
 * Returns array of moves [{from, to}] or null if not solved within node limit.
 */
export function solvePuzzle(initialTubes, capacity = TUBE_CAPACITY, maxNodes = 6000, initialRules = null) {
  if (isWinState(initialTubes, capacity)) return [];

  const visited = new Set([canonicalKey(initialTubes, initialRules)]);
  function heuristic(tubes, rules) {
    let score = 0;
    for (let idx = 0; idx < tubes.length; idx++) {
      const t = tubes[idx];
      if (t.length === 0) {
        score += rules && rules.sealedIndex === idx ? 0 : 3;
        continue;
      }
      if (isTubeComplete(t, capacity)) {
        score += 22;
        continue;
      }
      let sameBottom = 1;
      for (let i = 1; i < t.length; i++) {
        if (t[i] === t[0]) sameBottom++;
        else break;
      }
      score += sameBottom * 2.2;
      for (let i = 1; i < t.length; i++) {
        if (t[i] !== t[i - 1]) score -= 3;
      }
    }
    if (rules && rules.sealedIndex < 0) score += 6;
    return score;
  }

  const heap = [
    {
      tubes: cloneTubes(initialTubes),
      rules: initialRules,
      path: [],
      score: heuristic(initialTubes, initialRules),
    },
  ];
  let nodes = 0;

  function heapPush(item) {
    heap.push(item);
    let idx = heap.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (heap[parent].score >= heap[idx].score) break;
      const tmp = heap[parent];
      heap[parent] = heap[idx];
      heap[idx] = tmp;
      idx = parent;
    }
  }

  function heapPop() {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let idx = 0;
      while (true) {
        let best = idx;
        const l = idx * 2 + 1;
        const r = l + 1;
        if (l < heap.length && heap[l].score > heap[best].score) best = l;
        if (r < heap.length && heap[r].score > heap[best].score) best = r;
        if (best === idx) break;
        const tmp = heap[idx];
        heap[idx] = heap[best];
        heap[best] = tmp;
        idx = best;
      }
    }
    return top;
  }

  while (heap.length > 0 && nodes < maxNodes) {
    const current = heapPop();
    nodes++;
    const { useful } = getLegalMoves(current.tubes, capacity, current.rules);
    for (let m = 0; m < useful.length; m++) {
      const mv = useful[m];
      const res = applyPour(current.tubes, mv.from, mv.to, capacity, current.rules);
      if (!res) continue;
      if (isWinState(res.tubes, capacity)) {
        return current.path.concat([{ from: mv.from, to: mv.to }]);
      }
      const nextRules = advanceRulesAfterMove(current.rules, res.move.completedTarget);
      const key = canonicalKey(res.tubes, nextRules);
      if (visited.has(key)) continue;
      visited.add(key);
      heapPush({
        tubes: res.tubes,
        rules: nextRules,
        path: current.path.concat([{ from: mv.from, to: mv.to }]),
        score: heuristic(res.tubes, nextRules) - current.path.length * 0.35,
      });
    }
  }
  return null;
}

/**
 * Anti-autopilot evaluator: simulates a mindless greedy player who grabs random useful moves
 * (favoring immediate same-color merges without lookahead).
 * High trapRate (0.65..1.0) means casual autopilot dead-ends and genuine lookahead is rewarded!
 */
function evaluateGreedyTrapRate(initialTubes, capacity, rules, rng, playouts = 8) {
  let deadEnds = 0;
  let totalSteps = 0;
  const maxSteps = Math.min(110, initialTubes.length * capacity * 2);

  for (let p = 0; p < playouts; p++) {
    let cur = cloneTubes(initialTubes);
    let curRules = rules ? { ...rules } : null;
    let won = false;

    for (let step = 0; step < maxSteps; step++) {
      if (isWinState(cur, capacity)) {
        won = true;
        totalSteps += step;
        break;
      }
      const { useful } = getLegalMoves(cur, capacity, curRules);
      if (useful.length === 0) break;

      // Autopilot prefers pouring onto matching non-empty colors when available
      const merges = useful.filter((m) => cur[m.to].length > 0);
      const pool = merges.length > 0 && rng() < 0.78 ? merges : useful;
      const pick = pool[Math.floor(rng() * pool.length)];
      const res = applyPour(cur, pick.from, pick.to, capacity, curRules);
      if (!res) break;
      cur = res.tubes;
      curRules = advanceRulesAfterMove(curRules, res.move.completedTarget);
    }

    if (!won) deadEnds++;
  }

  return {
    trapRate: deadEnds / Math.max(1, playouts),
    avgWinSteps: playouts > deadEnds ? totalSteps / (playouts - deadEnds) : maxSteps,
  };
}

/**
 * Picks the most tactically interesting color for a Color-Filter Flask:
 * prefers a color whose segments are deeply buried (few or zero on top) so the player
 * must plan an excavation route to unlock the crystal-filtered flask!
 */
function pickBuriedFilterColor(tubes, chosenColors) {
  let bestColor = chosenColors[0];
  let bestBurialScore = -Infinity;

  for (const color of chosenColors) {
    let topCount = 0;
    let depthScore = 0;
    let tubesContaining = 0;

    for (const t of tubes) {
      if (t.length === 0) continue;
      if (t[t.length - 1] === color) topCount++;
      let seen = false;
      for (let i = 0; i < t.length; i++) {
        if (t[i] === color) {
          seen = true;
          depthScore += t.length - 1 - i; // deeper = higher score
        }
      }
      if (seen) tubesContaining++;
    }

    const score = depthScore * 3 + tubesContaining * 4 - topCount * 14;
    if (score > bestBurialScore) {
      bestBurialScore = score;
      bestColor = color;
    }
  }
  return bestColor;
}

/**
 * Verifies a forward solution move list cleanly against exact rules.
 */
export function verifySolution(initialTubes, moves, capacity = TUBE_CAPACITY, initialRules = null) {
  if (!Array.isArray(moves)) return false;
  let cur = cloneTubes(initialTubes);
  let rules = initialRules ? { ...initialRules } : null;
  for (const mv of moves) {
    const res = applyPour(cur, mv.from, mv.to, capacity, rules);
    if (!res) return false;
    cur = res.tubes;
    rules = advanceRulesAfterMove(rules, res.move.completedTarget);
  }
  return isWinState(cur, capacity);
}

/**
 * Generates a 100% guaranteed solvable, deeply tangled puzzle using true reverse-shuffling
 * + anti-autopilot trap scoring + exact verified forward solution!
 */
export function generateLevel(levelNumber) {
  const config = getLevelConfig(levelNumber);
  const { colorCount, emptyCount, shuffleEmptyCount, capacity, shuffleSteps } = config;

  // Balance candidate search budget so even 16-color 8-layer levels generate in < 35ms!
  const maxAttempts = colorCount >= 12 || capacity >= 7 ? 12 : colorCount >= 8 ? 20 : 32;
  const playouts = levelNumber === 1 ? 0 : colorCount >= 11 ? 5 : 8;

  let bestCandidate = null;
  let bestScore = -Infinity;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const rng = createRng(((levelNumber * 2654435761) ^ (attempt * 1597334677) ^ 0x9e3779b9) >>> 0);

    // Choose which color IDs (0..MAX_COLORS-1) to use for visual variety across levels
    const palettePool = Array.from({ length: MAX_COLORS }, (_, i) => i);
    if (levelNumber > 1) {
      for (let i = palettePool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [palettePool[i], palettePool[j]] = [palettePool[j], palettePool[i]];
      }
    }
    const chosenColors = palettePool.slice(0, colorCount);

    // Start from solved state using `shuffleEmptyCount` active empty flasks
    const tubes = [];
    for (let c = 0; c < colorCount; c++) {
      tubes.push(Array(capacity).fill(chosenColors[c]));
    }
    for (let e = 0; e < shuffleEmptyCount; e++) {
      tubes.push([]);
    }

    const totalShuffleTubes = tubes.length;
    const reverseMoves = []; // Each entry { from, to } is an exact forward move undoing the reverse step!
    let lastFrom = -1;
    let lastTo = -1;

    // Strictly valid 1-to-1 inverse-pour shuffle
    for (let step = 0; step < shuffleSteps; step++) {
      const candidates = [];

      for (let from = 0; from < totalShuffleTubes; from++) {
        const src = tubes[from];
        if (src.length === 0) continue;
        const { color, count } = getTopRun(src);

        const validKs = [];
        for (let k = 1; k <= count - 1; k++) validKs.push(k);
        if (count === src.length) validKs.push(src.length);
        if (validKs.length === 0) continue;

        for (let to = 0; to < totalShuffleTubes; to++) {
          if (to === from) continue;
          const dst = tubes[to];
          const space = capacity - dst.length;
          if (space <= 0) continue;
          if (from === lastTo && to === lastFrom) continue;
          // Crucial for exact forward invertibility: dst top color must NOT equal `color`
          if (dst.length > 0 && dst[dst.length - 1] === color) continue;

          for (const k of validKs) {
            if (k > space) continue;
            if (dst.length === 0 && k === src.length) continue;

            // Strongly prefer breaking full/multi-stacks & interleaving single layers for real puzzle depth!
            let weight = 1;
            if (isTubeComplete(src, capacity)) weight += 16;
            if (count >= 3) weight += 10;
            else if (count === 2) weight += 5;
            if (dst.length > 0) weight += 9;
            if (k === 1) weight += 8;
            else if (k === 2) weight += 2.2;
            if (dst.length === 0) weight += 1.2;
            candidates.push({ from, to, k, weight });
          }
        }
      }

      if (candidates.length === 0) break;

      let totalW = 0;
      for (const c of candidates) totalW += c.weight;
      let pick = rng() * totalW;
      let chosen = candidates[candidates.length - 1];
      for (const c of candidates) {
        pick -= c.weight;
        if (pick <= 0) {
          chosen = c;
          break;
        }
      }

      for (let i = 0; i < chosen.k; i++) {
        tubes[chosen.to].push(tubes[chosen.from].pop());
      }
      // Inverse of (from -> to) is forward move (to -> from)!
      reverseMoves.push({ from: chosen.to, to: chosen.from });
      lastFrom = chosen.from;
      lastTo = chosen.to;
    }

    // Compaction pass using ONLY strictly invertible reverse moves (dst top !== color!)
    // so we end with exact `shuffleEmptyCount` clean empty flasks AND keep exact solution validity!
    let guard = 0;
    const maxCompactGuard = Math.max(240, colorCount * capacity * 8);
    while (tubes.filter((t) => t.length === 0).length < shuffleEmptyCount && guard < maxCompactGuard) {
      guard++;
      const nonEmpty = tubes
        .map((t, idx) => ({ idx, len: t.length }))
        .filter((x) => x.len > 0)
        .sort((a, b) => a.len - b.len);

      let moved = false;
      for (const item of nonEmpty) {
        const from = item.idx;
        const src = tubes[from];
        const { color, count } = getTopRun(src);

        const validKs = [];
        if (count === src.length) validKs.push(src.length);
        for (let k = count - 1; k >= 1; k--) validKs.push(k);

        const targets = tubes
          .map((t, idx) => ({ idx, len: t.length, space: capacity - t.length }))
          .filter((x) => x.idx !== from && x.len > 0 && x.space > 0 && tubes[x.idx][x.len - 1] !== color)
          .sort((a, b) => b.len - a.len);

        for (const k of validKs) {
          for (const tgt of targets) {
            if (tgt.space < k) continue;
            for (let i = 0; i < k; i++) {
              tubes[tgt.idx].push(tubes[from].pop());
            }
            reverseMoves.push({ from: tgt.idx, to: from });
            moved = true;
            break;
          }
          if (moved) break;
        }
        if (moved) break;
      }
      if (!moved) break;
    }

    // Reorder tubes cleanly (shuffled non-empty first, then open empties) while remapping recorded solution indices!
    const nonEmptyEntries = [];
    const emptyEntries = [];
    for (let idx = 0; idx < tubes.length; idx++) {
      if (tubes[idx].length > 0) nonEmptyEntries.push({ oldIdx: idx, tube: tubes[idx] });
      else emptyEntries.push({ oldIdx: idx, tube: tubes[idx] });
    }
    for (let i = nonEmptyEntries.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [nonEmptyEntries[i], nonEmptyEntries[j]] = [nonEmptyEntries[j], nonEmptyEntries[i]];
    }

    const combined = [...nonEmptyEntries, ...emptyEntries];
    const indexMap = new Array(tubes.length);
    const orderedTubes = combined.map((entry, newIdx) => {
      indexMap[entry.oldIdx] = newIdx;
      return entry.tube;
    });

    // Append extra special empty flask (Rune-Sealed or Color-Filtered) when emptyCount > shuffleEmptyCount
    while (orderedTubes.length < colorCount + emptyCount) {
      orderedTubes.push([]);
    }

    const mappedSolution = [];
    for (let i = reverseMoves.length - 1; i >= 0; i--) {
      mappedSolution.push({
        from: indexMap[reverseMoves[i].from],
        to: indexMap[reverseMoves[i].to],
      });
    }

    const solvedCount = orderedTubes.filter((t) => isTubeComplete(t, capacity)).length;
    const actualEmpties = orderedTubes.filter((t) => t.length === 0).length;
    const transitions = countTransitions(orderedTubes);

    const sealedIndex = config.hasSealedFlask ? orderedTubes.length - 1 : -1;
    const filterTubeIndex = config.hasColorFilter ? orderedTubes.length - 1 : -1;
    const filterColor = config.hasColorFilter ? pickBuriedFilterColor(orderedTubes, chosenColors) : -1;
    const rules =
      sealedIndex >= 0 || filterTubeIndex >= 0 ? { sealedIndex, filterTubeIndex, filterColor } : null;

    const { useful } = getLegalMoves(orderedTubes, capacity, rules);
    if (isWinState(orderedTubes, capacity) || useful.length === 0) continue;

    const isIdeal = actualEmpties === emptyCount && solvedCount === 0;
    if (!isIdeal && bestCandidate && bestCandidate._ideal) continue;

    // Measure puzzle quality: penalize easy duplicate tops & long monochrome runs; reward color spread & traps!
    let longRunPenalty = 0;
    let topRunPenalty = 0;
    const topColorCounts = new Map();
    const colorTubeSets = new Map();

    for (const t of orderedTubes) {
      if (t.length === 0) continue;
      const topRun = getTopRun(t);
      if (topRun.count >= 2) topRunPenalty += (topRun.count - 1) * 24;
      topColorCounts.set(topRun.color, (topColorCounts.get(topRun.color) || 0) + 1);

      let run = 1;
      for (let i = 0; i < t.length; i++) {
        if (!colorTubeSets.has(t[i])) colorTubeSets.set(t[i], new Set());
        colorTubeSets.get(t[i]).add(t);
        if (i > 0) {
          if (t[i] === t[i - 1]) {
            run++;
            if (run >= Math.max(3, Math.ceil(capacity * 0.55))) longRunPenalty += 34;
          } else {
            run = 1;
          }
        }
      }
    }

    let duplicateTops = 0;
    for (const cnt of topColorCounts.values()) {
      if (cnt >= 2) duplicateTops += cnt - 1;
    }

    let colorSpread = 0;
    for (const set of colorTubeSets.values()) {
      colorSpread += Math.min(set.size, capacity);
    }

    // Run anti-autopilot greedy simulation on Level 2+ to ensure genuine puzzle tension!
    let trapRate = 0;
    if (playouts > 0 && isIdeal) {
      const sim = evaluateGreedyTrapRate(orderedTubes, capacity, rules, rng, playouts);
      trapRate = sim.trapRate;
    }

    const duplicatePenaltyWeight = levelNumber <= 2 ? 30 : 85;
    const quality =
      (isIdeal ? 4000 : actualEmpties * 220 - solvedCount * 500) +
      transitions * 24 +
      colorSpread * 16 +
      trapRate * 420 -
      duplicateTops * duplicatePenaltyWeight -
      topRunPenalty -
      longRunPenalty;

    if (quality > bestScore) {
      bestScore = quality;
      bestCandidate = {
        ...config,
        tubes: orderedTubes,
        colors: chosenColors,
        transitions,
        trapRate,
        sealedIndex,
        filterTubeIndex,
        filterColor,
        guaranteedSolvable: true,
        _ideal: isIdeal,
        _reverseSolution: mappedSolution,
      };
    }

    // Early accept once we find a deeply tangled, high-trap puzzle with zero easy opening pairs
    const targetTransitions = Math.floor(colorCount * (capacity - 1) * 0.74);
    const targetTrap = levelNumber <= 2 ? 0.35 : 0.7;
    if (
      isIdeal &&
      transitions >= targetTransitions &&
      longRunPenalty === 0 &&
      (levelNumber === 1 || (trapRate >= targetTrap && duplicateTops <= 1))
    ) {
      break;
    }
  }

  // Fallback safeguard (guaranteed valid solvable cyclic layout)
  if (!bestCandidate) {
    const fallbackTubes = [];
    for (let c = 0; c < colorCount; c++) {
      const t = [];
      for (let k = 0; k < capacity; k++) {
        t.push((c + k) % colorCount);
      }
      fallbackTubes.push(t);
    }
    for (let e = 0; e < emptyCount; e++) fallbackTubes.push([]);
    const sealedIndex = config.hasSealedFlask ? fallbackTubes.length - 1 : -1;
    const filterTubeIndex = config.hasColorFilter ? fallbackTubes.length - 1 : -1;
    const filterColor = config.hasColorFilter ? 0 : -1;
    bestCandidate = {
      ...config,
      tubes: fallbackTubes,
      colors: Array.from({ length: colorCount }, (_, i) => i),
      transitions: countTransitions(fallbackTubes),
      trapRate: 0.5,
      sealedIndex,
      filterTubeIndex,
      filterColor,
      guaranteedSolvable: true,
      _reverseSolution: null,
    };
  }

  const rules =
    bestCandidate.sealedIndex >= 0 || bestCandidate.filterTubeIndex >= 0
      ? {
          sealedIndex: bestCandidate.sealedIndex,
          filterTubeIndex: bestCandidate.filterTubeIndex,
          filterColor: bestCandidate.filterColor,
        }
      : null;

  // Find short optimal parMoves via bounded solver (fast on 4-10 colors), anchored cleanly by transitions on massive boards
  const solverBudget = colorCount >= 12 || capacity >= 7 ? 3500 : 10000;
  const sol = solvePuzzle(bestCandidate.tubes, capacity, solverBudget, rules);
  const estPar = Math.max(
    colorCount + 2,
    Math.round(bestCandidate.transitions + colorCount * 0.55)
  );
  const parMoves = sol ? sol.length : estPar;
  const moveLimit = config.hasMoveLimit
    ? parMoves + Math.max(5, Math.round(capacity * 0.95) + (levelNumber <= 20 ? 1 : 2))
    : null;

  // Strip internal `_ideal` while keeping `_verifiedSolution` available for QA/tests
  const { _ideal, _reverseSolution, ...publicData } = bestCandidate;
  const verifiedSolution =
    sol || (_reverseSolution && verifySolution(bestCandidate.tubes, _reverseSolution, capacity, rules) ? _reverseSolution : null);

  return {
    ...publicData,
    parMoves,
    moveLimit,
    verifiedSolution,
  };
}
