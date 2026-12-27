// Детерминированные движки: один и тот же код на сервере (проверка) и в клиенте (отрисовка).
export function rand(s: { rng: number }): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const ri = (s: { rng: number }, n: number) => Math.floor(rand(s) * n);

/* ---------- MERGE ---------- */
export type Merge = { rng: number; b: number[]; score: number; best: number; moves: number; won: boolean; over: boolean };
function spawn(s: Merge) {
  const free = s.b.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
  if (free.length) s.b[free[ri(s, free.length)]] = rand(s) < 0.9 ? 1 : 2;
}
export function newMerge(seed: number): Merge {
  const s: Merge = { rng: seed, b: Array(16).fill(0), score: 0, best: 1, moves: 0, won: false, over: false };
  spawn(s); spawn(s); return s;
}
const lines = (d: number) => [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) =>
  d === 0 ? c * 4 + r : d === 1 ? r * 4 + 3 - c : d === 2 ? (3 - c) * 4 + r : r * 4 + c)); // 0↑ 1→ 2↓ 3←
function slide(b: number[], d: number) {
  const out = b.slice(); let gained = 0; const merged: number[] = [];
  for (const line of lines(d)) {
    const v = line.map((i) => b[i]).filter(Boolean); const res: number[] = [];
    for (let i = 0; i < v.length; i++) {
      if (v[i] === v[i + 1]) { merged.push(line[res.length]); res.push(v[i] + 1); gained += 2 ** (v[i] + 1); i++; }
      else res.push(v[i]);
    }
    line.forEach((i, k) => (out[i] = res[k] || 0));
  }
  return { out, gained, merged, changed: out.some((x, i) => x !== b[i]) };
}
export function moveMerge(s: Merge, d: number) {
  if (s.over || ![0, 1, 2, 3].includes(d)) return null;
  const r = slide(s.b, d);
  if (!r.changed) return null;
  s.b = r.out; s.score += r.gained; s.moves++; s.best = Math.max(s.best, ...s.b);
  if (s.best >= 11) s.won = true;
  spawn(s);
  s.over = [0, 1, 2, 3].every((x) => !slide(s.b, x).changed);
  return r.merged;
}

/* ---------- MATCH-3 ---------- */
export const M = 7;
export type Match = { rng: number; b: number[]; kinds: number; level: number; score: number; target: number; moves: number; status: 'play' | 'won' | 'lost' };
function runs(b: number[]) {
  const hit = new Set<number>(); let bonus = 0;
  for (const horiz of [true, false]) for (let a = 0; a < M; a++) {
    let start = 0;
    const at = (k: number) => (horiz ? a * M + k : k * M + a);
    for (let k = 1; k <= M; k++) {
      if (k < M && b[at(k)] === b[at(start)]) continue;
      const len = k - start;
      if (len >= 3) {
        for (let j = start; j < k; j++) hit.add(at(j));
        if (len >= 4) { bonus += (len - 3) * 50; for (let j = 0; j < M; j++) hit.add(at(j)); } // 4+ сжигает всю линию
      }
      start = k;
    }
  }
  return { hit, bonus };
}
const swapped = (b: number[], a: number, c: number) => { const x = b.slice(); [x[a], x[c]] = [x[c], x[a]]; return x; };
const hasMove = (b: number[]) => b.some((_, i) =>
  (i % M < M - 1 && runs(swapped(b, i, i + 1)).hit.size > 0) || (i + M < M * M && runs(swapped(b, i, i + M)).hit.size > 0));
function fill(s: Match) {
  do {
    s.b = Array.from({ length: M * M }, () => ri(s, s.kinds));
  } while (runs(s.b).hit.size || !hasMove(s.b));
}
export function newMatch(seed: number, level: number, hard = 1): Match {
  const s: Match = { rng: seed, b: [], kinds: level > 3 || hard > 1 ? 6 : 5, level, score: 0,
    target: Math.round((600 + level * 200) * hard), moves: Math.max(14, 22 - Math.floor(level / 2)), status: 'play' };
  fill(s); return s;
}
export function moveMatch(s: Match, a: number, c: number): number[][] | null {
  const adj = Number.isInteger(a) && Number.isInteger(c) && a >= 0 && c >= 0 && a < M * M && c < M * M &&
    Math.abs((a % M) - (c % M)) + Math.abs(Math.floor(a / M) - Math.floor(c / M)) === 1;
  if (s.status !== 'play' || !adj) return null;
  let b = swapped(s.b, a, c); let found = runs(b);
  if (!found.hit.size) return null;
  const frames = [b.slice()]; let combo = 1;
  while (found.hit.size && combo < 30) {
    s.score += found.hit.size * 10 * combo + found.bonus;
    for (let col = 0; col < M; col++) {
      const keep: number[] = [];
      for (let r = M - 1; r >= 0; r--) if (!found.hit.has(r * M + col)) keep.push(b[r * M + col]);
      for (let r = M - 1; r >= 0; r--) b[r * M + col] = keep.length ? keep.shift()! : ri(s, s.kinds);
    }
    frames.push(b.slice()); found = runs(b); combo++;
  }
  s.b = b; s.moves--;
  if (s.score >= s.target) s.status = 'won';
  else if (s.moves <= 0) s.status = 'lost';
  else if (!hasMove(s.b)) { fill(s); frames.push(s.b.slice()); }
  return frames;
}

/* ---------- SNAKE ---------- */
export const SW = 15, SH = 17;
export type Snake = { rng: number; body: number[]; dir: number; food: number; gold: number; goldT: number; score: number; eaten: number; ticks: number; over: boolean };
const cell = (s: Snake) => { let c: number; do c = ri(s, SW * SH); while (s.body.includes(c) || c === s.food || c === s.gold); return c; };
export function newSnake(seed: number): Snake {
  const s: Snake = { rng: seed, body: [8 * SW + 7, 9 * SW + 7, 10 * SW + 7], dir: 0, food: -1, gold: -1, goldT: 0, score: 0, eaten: 0, ticks: 0, over: false };
  s.food = cell(s); return s;
}
export const snakeMs = (s: Snake, hard = 1) => Math.round(Math.max(75, 190 - s.eaten * 3) / Math.max(0.5, Math.min(2, hard)));
export function stepSnake(s: Snake, turn?: number) {
  if (s.over) return;
  if (turn !== undefined && [0, 1, 2, 3].includes(turn) && (turn + 2) % 4 !== s.dir) s.dir = turn;
  const h = s.body[0]; let x = h % SW, y = Math.floor(h / SW);
  x += [0, 1, 0, -1][s.dir]; y += [-1, 0, 1, 0][s.dir]; s.ticks++;
  const n = y * SW + x;
  const grow = n === s.food || n === s.gold;
  const body = grow ? s.body : s.body.slice(0, -1);
  if (x < 0 || y < 0 || x >= SW || y >= SH || body.includes(n)) { s.over = true; return; }
  s.body = [n, ...body];
  if (n === s.food) { s.eaten++; s.score += 10; s.food = cell(s); if (s.eaten % 5 === 0) { s.gold = cell(s); s.goldT = 40; } }
  else if (n === s.gold) { s.eaten++; s.score += 50; s.gold = -1; }
  if (s.gold >= 0 && --s.goldT <= 0) s.gold = -1;
}

/* ---------- BLOCKS ---------- */
export const BW = 10, BH = 18, BLOCK_MS = 50;
const SHAPES = [[[1, 1, 1, 1]], [[1, 1], [1, 1]], [[0, 1, 0], [1, 1, 1]], [[1, 0, 0], [1, 1, 1]], [[0, 0, 1], [1, 1, 1]], [[1, 1, 0], [0, 1, 1]], [[0, 1, 1], [1, 1, 0]]];
export type Blocks = { rng: number; b: number[]; p: number[][]; k: number; x: number; y: number; next: number; score: number; lines: number; ticks: number; fall: number; over: boolean };
const fits = (s: Blocks, p: number[][], x: number, y: number) => p.every((row, r) => row.every((v, c) =>
  !v || (x + c >= 0 && x + c < BW && y + r < BH && !s.b[(y + r) * BW + x + c])));
function take(s: Blocks) {
  s.k = s.next; s.next = ri(s, 7); s.p = SHAPES[s.k]; s.x = 3; s.y = 0; s.fall = 0;
  if (!fits(s, s.p, s.x, s.y)) s.over = true;
}
export function newBlocks(seed: number): Blocks {
  const s: Blocks = { rng: seed, b: Array(BW * BH).fill(0), p: [], k: 0, x: 0, y: 0, next: 0, score: 0, lines: 0, ticks: 0, fall: 0, over: false };
  s.next = ri(s, 7); take(s); return s;
}
function lock(s: Blocks) {
  s.p.forEach((row, r) => row.forEach((v, c) => { if (v) s.b[(s.y + r) * BW + s.x + c] = s.k + 1; }));
  let n = 0;
  for (let r = BH - 1; r >= 0; r--) {
    if (s.b.slice(r * BW, r * BW + BW).every(Boolean)) { s.b.splice(r * BW, BW); s.b.unshift(...Array(BW).fill(0)); n++; r++; }
  }
  s.lines += n; s.score += [0, 100, 300, 500, 800][n] * (1 + Math.floor(s.lines / 10)) + 5; take(s);
}
/** действия: 0 влево, 1 вправо, 2 поворот, 3 вниз, 4 сброс */
export function actBlocks(s: Blocks, a: number) {
  if (s.over) return;
  if (a === 0 && fits(s, s.p, s.x - 1, s.y)) s.x--;
  if (a === 1 && fits(s, s.p, s.x + 1, s.y)) s.x++;
  if (a === 2) {
    const q = s.p[0].map((_, c) => s.p.map((row) => row[c]).reverse());
    for (const dx of [0, -1, 1, -2, 2]) if (fits(s, q, s.x + dx, s.y)) { s.p = q; s.x += dx; break; }
  }
  if (a === 3 && fits(s, s.p, s.x, s.y + 1)) { s.y++; s.score++; }
  if (a === 4) { while (fits(s, s.p, s.x, s.y + 1)) { s.y++; s.score += 2; } lock(s); }
}
export function tickBlocks(s: Blocks, hard = 1) {
  if (s.over) return;
  s.ticks++;
  if (++s.fall >= Math.max(2, Math.round((14 - Math.floor(s.lines / 5)) / hard))) {
    s.fall = 0;
    if (fits(s, s.p, s.x, s.y + 1)) s.y++; else lock(s);
  }
}

/** Повтор партии по журналу ввода [[тик, команда], ...]. null — журнал некорректен. */
export function replay(game: 'snake' | 'blocks', seed: number, inputs: unknown, ticks: number, hard: number) {
  if (!Array.isArray(inputs) || !Number.isInteger(ticks) || ticks < 0 || ticks > 72000 || inputs.length > 20000) return null;
  let prev = 0;
  for (const e of inputs) {
    if (!Array.isArray(e) || !Number.isInteger(e[0]) || !Number.isInteger(e[1]) || e[0] < prev || e[0] > ticks) return null;
    prev = e[0];
  }
  const log = inputs as number[][]; let i = 0, ms = 0;
  if (game === 'snake') {
    const s = newSnake(seed);
    for (let t = 0; t < ticks && !s.over; t++) {
      let turn: number | undefined;
      while (i < log.length && log[i][0] <= t) turn = log[i++][1];
      ms += snakeMs(s, hard); stepSnake(s, turn);
    }
    return { score: s.score, progress: s.eaten, ms };
  }
  const s = newBlocks(seed);
  for (let t = 0; t <= ticks && !s.over; t++) {
    let n = 0;
    while (i < log.length && log[i][0] <= t) { if (++n > 6) return null; actBlocks(s, log[i++][1]); }
    if (t < ticks) { tickBlocks(s, hard); ms += BLOCK_MS; }
  }
  return { score: s.score, progress: s.lines, ms };
}
