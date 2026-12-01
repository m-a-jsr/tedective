// Puzzle generator (port of build_pool in gen/clues.py and generate in gen/generate.py).
//
// Variant A: a card's statement is revealed only after the card is solved.
// Variant B: every statement is visible from the start.
// Pick a random solution, simulate the bounded player; whenever it gets stuck, give some card a new
// true statement that unblocks it. Finally drop every statement the puzzle can do without.
// Difficulty (skala-obtiznosti.md) is steered only through the choice of statements: no statement
// that settles a person on its own (except the first one), few "…, mj. X" statements, varied kinds.

import {
  Buddy, Compare, CompareLines, Connected, ConnectedCount, Count, EachLine, Intersect, Is, LineSum, Most, NamedIn,
  NeighConnected, Odd, Only, cnt, group,
} from "./clues.js";
import { initial } from "./czech.js";
import { Grid } from "./grid.js";
import { Player, activeStatements } from "./player.js";

// Relative frequency of clue kinds (split among each kind's instances, see buildPool).
export const KIND_WEIGHTS = {
  count_neigh: 2.0, count_row: 1.0, count_col: 1.0, count_edge: 0.4, count_corner: 0.3,
  count_all: 0.4, count_between: 0.7, count_common: 0.8, count_role: 1.5, count_letter: 1.0,
  count_dir: 1.2,
  named_in: 0.8, intersect: 1.5, intersect_edge: 1.0, intersect_nn: 1.2, intersect_rev: 1.2,
  compare_gt: 1.2, compare_eq: 0.8, cmp_lines_gt: 0.8, cmp_lines_eq: 0.6,
  cmp_roles_gt: 0.7, cmp_roles_eq: 0.6, each_line: 0.6, line_sum: 0.7, buddy: 0.7,
  connected: 0.8, connected_count: 0.8, most: 0.6, only: 0.5, odd: 0.6, is: 0.15,
  neigh_connected: 0.6,
};

// Generation settings per difficulty: statements a step may combine, preference for statements that
// only bite in combination, statements that settle someone alone (k1: allowed; k1p: max "…, mj. X"),
// max statements of one kind (soft).
export const TIERS = {
  intro: { maxK: 1, prefer: false, k1: true, k1p: 99, kindCap: 99 },
  mid: { maxK: 2, prefer: true, k1: false, k1p: 3, kindCap: 3 },
  hard: { maxK: 3, prefer: true, k1: false, k1p: 1, kindCap: 2 },
  // book tiers (kept for older stored puzzles)
  veryhard: { maxK: 3, prefer: true, k1: false, k1p: 1, kindCap: 2 },
  max: { maxK: 3, prefer: true, k1: false, k1p: 1, kindCap: 2 },
};
const TRIES = 80, KEEP = 8, VARIETY = 1.5;

/** Seeded PRNG (mulberry32) with the helpers the generator needs. */
export class Rng {
  constructor(seed) { this.a = seed >>> 0; }
  random() {
    let t = (this.a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  uniform(a, b) { return a + (b - a) * this.random(); }
  randrange(n) { return Math.floor(this.random() * n); }
  choice(arr) { return arr[this.randrange(arr.length)]; }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) { const j = this.randrange(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }
  sample(arr, k) { return this.shuffle([...arr]).slice(0, k); }
  weighted(weights) {
    let total = 0;
    for (const w of weights) total += w;
    let x = this.random() * total;
    for (let i = 0; i < weights.length; i++) { x -= weights[i]; if (x < 0) return i; }
    return weights.length - 1;
  }
}

/** All clue instances that are true for the given solution.
 *  `names` and `roles` (one per cell) enable clues about shared roles and initials;
 *  `neighConnected` adds "connected among someone's neighbours" (6x9 only). */
export function buildPool(grid, sol, rng, { maxPairs = 400, names = null, roles = null, kinds = null, neighConnected = false } = {}) {
  const rows = [...Array(grid.rows).keys()].map(r => group("row", grid.row(r), r));
  const cols = [...Array(grid.cols).keys()].map(c => group("col", grid.col(c), c));
  const neigh = [...Array(grid.n).keys()].map(p => group("neigh", grid.neighbors[p], p));
  const edge = group("edge", grid.edge);
  const dirs = [];
  for (let p = 0; p < grid.n; p++) {
    const [c, r] = grid.pos(p);
    const range = (a, b) => Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i);
    for (const [d, cells] of [["below", range(r + 1, grid.rows).map(rr => grid.idx(c, rr))],
      ["above", range(0, r).map(rr => grid.idx(c, rr))],
      ["left", range(0, c).map(cc => grid.idx(cc, r))],
      ["right", range(c + 1, grid.cols).map(cc => grid.idx(cc, r))]])
      if (cells.length >= 2) dirs.push(group("dir", cells, p, -1, d));
  }
  const groups = [...rows, ...cols, ...neigh, ...dirs, edge, group("corner", grid.corners),
    group("all", [...Array(grid.n).keys()])];
  const roleGroups = [];
  for (const [attr, kind] of [[roles, "role"], [names ? names.map(initial) : null, "letter"]]) {
    if (!attr) continue;
    for (const v of [...new Set(attr)].sort()) {
      const cells = [...Array(grid.n).keys()].filter(i => attr[i] === v);
      if (cells.length >= 2 && cells.length < grid.n) {
        const g = group(kind, cells, -1, -1, v);
        groups.push(g);
        if (kind === "role") roleGroups.push(g);
      }
    }
  }
  const pairs = [];
  for (let a = 0; a < grid.n; a++) for (let b = a + 1; b < grid.n; b++) pairs.push([a, b]);
  rng.shuffle(pairs);
  for (const [a, b] of pairs.slice(0, maxPairs)) {
    const bt = grid.between(a, b);
    if (bt && bt.length) groups.push(group("between", bt, a, b));
    const cm = grid.commonNeighbors(a, b);
    if (cm.length >= 2) groups.push(group("common", cm, a, b));
  }
  const inter = (g, h) => { const hs = new Set(h.cells); return g.cells.filter(i => hs.has(i)); };

  const out = [];
  for (const s of [0, 1]) {
    for (const g of groups) {
      const c = cnt(g.cells, s, sol);
      out.push(new Count(g, s, c));
      if (c >= 1 && c < g.cells.length && ["neigh", "row", "col", "common"].includes(g.kind))
        out.push(new Count(g, s, Math.max(1, c - 1), true));
      if (["row", "col", "neigh"].includes(g.kind) && c % 2 === 1) out.push(new Odd(g, s));
    }
    for (const g of [...neigh, ...roleGroups]) {
      const c = cnt(g.cells, s, sol);
      for (const q of g.cells) if (sol[q] === s) out.push(new NamedIn(g, q, s, c));
    }
    // intersections: someone's neighbours with a line, the edge or another person's neighbours
    for (const g of neigh) {
      const c = cnt(g.cells, s, sol);
      if (c < 2) continue;
      const hs = [...rows, ...cols, edge, ...neigh.filter(h => h.a !== g.a && inter(h, g).length >= 2)];
      for (const h of hs) {
        const x = inter(g, h);
        if (x.length >= 2 && x.length < g.cells.length) out.push(new Intersect(g, h, s, c, cnt(x, s, sol)));
      }
    }
    // ... and the other way round: a line or the edge, split by someone's neighbourhood
    for (const g of [...rows, ...cols, edge]) {
      const c = cnt(g.cells, s, sol);
      if (c < 2) continue;
      for (const h of neigh) {
        const x = inter(g, h);
        if (x.length >= 2 && x.length < g.cells.length) out.push(new Intersect(g, h, s, c, cnt(x, s, sol)));
      }
    }
    for (const line of [...rows, ...cols]) {
      if (new Connected(line, s).holds(sol)) {
        out.push(new Connected(line, s));
        const k = cnt(line.cells, s, sol);
        if (k >= 2) out.push(new ConnectedCount(line, s, k));
      }
      const b = new Buddy(line, line.cells.map(i => [...grid.neighbors[i]]), s);
      if (b.holds(sol)) out.push(b);
    }
    for (const lines of [rows, cols, roleGroups]) {
      for (const g of lines) {
        const others = lines.filter(o => o !== g);
        if (!others.length) continue;
        const m = new Most(g, others, s);
        if (m.holds(sol)) out.push(m);
        const o = new Only(g, others, s, cnt(g.cells, s, sol));
        if (g.kind !== "role" && o.holds(sol)) out.push(o);
      }
    }
    // comparisons and sums of lines / groups
    const cmpBoth = (g, h) => {
      for (const [a, b] of [[g, h], [h, g]]) {
        const gt = new CompareLines(a, b, s, "gt");
        if (gt.holds(sol)) out.push(gt);
      }
      const eq = new CompareLines(g, h, s, "eq");
      if (eq.holds(sol)) out.push(eq);
    };
    for (const lines of [rows, cols, roleGroups]) {
      for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
        const g = lines[i], h = lines[j];
        cmpBoth(g, h);
        if (g.kind !== "role") out.push(new LineSum(g, h, s, cnt([...g.cells, ...h.cells], s, sol)));
      }
    }
    for (const r of rows) for (const c of cols) cmpBoth(r, c);
    for (const lines of [rows, cols]) {
      const k = Math.min(...lines.map(g => cnt(g.cells, s, sol)));
      if (k >= 1) out.push(new EachLine(lines, s, k));
    }
    for (const [p, q] of pairs.slice(0, maxPairs)) {
      const np = new Set(grid.neighbors[p]);
      if (grid.neighbors[q].some(i => np.has(i)) || Math.abs(p - q) <= grid.cols * 2) {
        for (const [a, b] of [[p, q], [q, p]]) {
          const cmp = new Compare(a, b, neigh[a], neigh[b], s, "gt");
          if (cmp.holds(sol)) out.push(cmp);
        }
        const eq = new Compare(p, q, neigh[p], neigh[q], s, "eq");
        if (eq.holds(sol)) out.push(eq);
      }
    }
    if (neighConnected) {
      for (const g of neigh) {
        const adj = [];
        for (let i = 0; i < g.cells.length; i++) for (let j = i + 1; j < g.cells.length; j++) {
          const [xc, xr] = grid.pos(g.cells[i]), [yc, yr] = grid.pos(g.cells[j]);
          if (Math.abs(xc - yc) + Math.abs(xr - yr) === 1) adj.push([g.cells[i], g.cells[j]]);
        }
        const nc = new NeighConnected(g, adj, s);
        const c = cnt(g.cells, s, sol);
        if (nc.holds(sol) && c >= 2 && c < g.cells.length) out.push(nc);
      }
    }
  }
  for (let q = 0; q < grid.n; q++) out.push(new Is(q, sol[q]));

  const pool = kinds ? out.filter(c => kinds.has(c.kind) || c.kind === "is") : out;
  // weight per kind, split among its instances, so kinds with many instances don't crowd out the rest
  const perKind = {};
  for (const c of pool) perKind[c.kind] = (perKind[c.kind] ?? 0) + 1;
  for (const c of pool) c.weight = (KIND_WEIGHTS[c.kind] ?? 1.0) / perKind[c.kind];
  if (!pool.every(c => c.holds(sol))) throw new Error("pool contains a false clue");
  return pool;
}

/** Cheap check: "K1" if the clue settles people on its own and says nothing more, "K1+" if it settles
 *  someone and carries more, else null (gen/generate.py quick_cat). */
export function quickCat(c) {
  if (c instanceof Is) return "K1";
  if (c instanceof NamedIn) return "K1+";
  if (c instanceof Count) {
    const len = c.g.cells.length;
    if (c.atLeast) return c.k >= len ? "K1" : null;
    return c.k === 0 || c.k === len ? "K1" : null;
  }
  if (c instanceof Intersect) {
    const x = c.inter().length, rest = c.g.cells.length - x;
    return c.m === 0 || c.m === x || c.k - c.m === 0 || c.k - c.m === rest ? "K1+" : null;
  }
  if (c instanceof ConnectedCount) return 2 * c.k > c.g.cells.length ? "K1+" : null;
  if (c instanceof LineSum) return c.k === 0 || c.k === c.g.cells.length + c.h.cells.length ? "K1" : null;
  if (c instanceof Only) return c.k === 0 || c.k === c.g.cells.length ? "K1+" : null;
  if (c instanceof EachLine) return c.k >= c.lines[0].cells.length ? "K1" : null;
  return null;
}

export function score(p) {
  const avgWidth = (p.cols * p.rows - 1) / Math.max(1, p.steps.length);
  return p.steps.length + p.levels.reduce((s, lv) => s + ({ 1: 0, 2: 2, 3: 5, 4: 9 }[lv] ?? 9), 0) - avgWidth;
}

/** One puzzle, or null when this seed does not work out.
 *  `fixed` (Map cell -> state) pins cells; `kinds` limits the clue kinds. */
export function generate({ cols, rows, variant, seed, tier = "hard", names = null, roles = null, fixed = null, kinds = null }) {
  const rng = new Rng(seed);
  const cfg = TIERS[tier];
  const grid = new Grid(cols, rows);
  const n = grid.n;
  const density = rng.uniform(0.3, 0.6);
  const sol = Array.from({ length: n }, () => (rng.random() < density ? 1 : 0));
  for (const [i, v] of fixed ?? []) sol[i] = v;
  const pool = buildPool(grid, sol, rng, { names, roles, kinds, neighConnected: cols * rows >= 54 })
    .filter(c => c.kind !== "is" || cfg.k1);
  const cats = pool.map(quickCat);
  const pl = new Player(grid, pool, cfg.maxK);
  const weights = pool.map(c => c.weight);

  const start = rng.randrange(n);
  let statements = new Map();
  const known = new Map([[start, sol[start]]]);
  const order = [start];
  const used = new Set();
  const kindUsed = {};
  let k1pUsed = 0;

  while (known.size < n) {
    const active = activeStatements(variant, statements, known);
    const [, f] = pl.step(active, known);
    if (f.size) {
      for (const [i, v] of f) known.set(i, v);
      order.push(...rng.shuffle([...f.keys()].sort((a, b) => a - b)));
      continue;
    }
    // stuck: hand a new statement to a card that has none yet
    let slots;
    if (variant === "A") {
      slots = order.filter(c => !statements.has(c));
      if (slots.length && rng.random() < 0.6) slots = slots.slice(-3);   // favour recently solved cards
    } else {
      slots = [...Array(n).keys()].filter(c => !statements.has(c));
    }
    if (!slots.length) return null;
    const slot = rng.choice(slots);
    const first = !statements.size && variant === "A";     // the start card's own statement opens the puzzle

    const allowed = (j, strict) => {
      const cat = cats[j];
      if (cat === "K1" && !(first || cfg.k1)) return false;
      if (cat === "K1+" && !first && k1pUsed >= cfg.k1p) return false;
      const capK = pool[j].kind === "neigh_connected" ? 1 : cfg.kindCap;
      return !(strict && (kindUsed[pool[j].kind] ?? 0) >= capK);
    };
    // Cheap pre-filter (monotonic): a statement that settles nothing new even together with all
    // active ones cannot help any small combination; cells already settled by the active statements
    // are left out. If nothing turns up, the unfiltered pass runs.
    const unknown = [...Array(n).keys()].filter(c => !known.has(c));
    const settled = active.length ? pl.r.forced(active.map(j => pool[j]), known, unknown) : new Map();
    const rest = unknown.filter(c => !settled.has(c));
    const useful = [];
    const tested = new Map();
    for (const filt of rest.length ? [true, false] : [false]) {
      for (const strict of [true, false]) {
        // vary the clue kinds: each use of a kind makes it less likely next time
        const w = weights.map((wt, j) => (allowed(j, strict) ? wt / (1 + VARIETY * (kindUsed[pool[j].kind] ?? 0)) : 0));
        if (!w.some(x => x > 0)) continue;
        const seen = new Set();
        for (let t = 0; t < TRIES; t++) {
          const j = rng.weighted(w);
          if (used.has(j) || seen.has(j)) continue;
          seen.add(j);
          if (filt && !pl.r.forced([...active, j].map(x => pool[x]), known, rest).size) continue;
          if (!tested.has(j)) tested.set(j, pl.step([...active, j], known, j));
          const [lvJ, fJ] = tested.get(j);
          if (fJ.size) {
            useful.push([j, lvJ, fJ.size]);
            if (useful.length >= (cfg.prefer ? KEEP : 3)) break;
          }
        }
        if (useful.length) break;
      }
      if (useful.length) break;
    }
    if (!useful.length) return null;
    let j;
    if (cfg.prefer) {
      // prefer statements that only bite in combination, and unlock little at once
      const keyed = useful.map(u => [u, rng.random()]);
      keyed.sort((x, y) => y[0][1] - x[0][1] || x[0][2] - y[0][2] || y[1] - x[1]);
      j = keyed[0][0][0];
    } else {
      j = rng.choice(useful)[0];
    }
    used.add(j);
    kindUsed[pool[j].kind] = (kindUsed[pool[j].kind] ?? 0) + 1;
    if (cats[j] === "K1+" && !first) k1pUsed++;
    statements.set(slot, j);
  }

  // prune statements the puzzle can do without
  for (const cell of rng.shuffle([...statements.keys()].sort((a, b) => a - b))) {
    if (cell === start && variant === "A") continue;
    const trial = new Map([...statements].filter(([k]) => k !== cell));
    if (pl.simulate(variant, trial, start, sol).solved) statements = trial;
  }

  const sim = pl.simulate(variant, statements, start, sol);
  if (!sim.solved || !pl.r.isUnique([...statements.values()].map(j => pool[j]), new Map([[start, sol[start]]])))
    throw new Error("generated puzzle is not uniquely solvable");

  // ★ card: a cell that only becomes provable in the very last step, preferably without a statement
  const last = [...sim.steps[sim.steps.length - 1].keys()].filter(c => c !== start);
  let star = null;
  if (last.length) {
    const quiet = last.filter(c => !statements.has(c));
    star = rng.choice(quiet.length ? quiet : last);
    if (!pl.simulate(variant, statements, start, sol, star).solved) star = null;
  }
  if (tier !== "intro" && star === null) return null;

  const p = {
    cols, rows, variant, seed, tier, sol, start, star,
    statements: new Map([...statements].map(([c, j]) => [c, pool[j]])),
    steps: sim.steps.map(f => [...f.keys()].sort((a, b) => a - b)),
    levels: sim.levels,
  };
  p.score = score(p);
  return p;
}
