// Clue templates: truth check, constraint forms (search primitives and CNF, see solver.js) and Czech text
// (port of gen/clues.py; English/Spanish texts exist only in the book's finale, which ships its texts).
// A solution is an array of 0/1 per cell; 1 is the theme's marked state.
// Text style: short, every named person carries the cell, e.g. "Adam (B5)".

import { COL_LETTERS } from "./grid.js";
import { ins, nom, words } from "./czech.js";

// ---------- groups ----------

export const group = (kind, cells, a = -1, b = -1, label = "") => ({ kind, cells: [...cells], a, b, label });

export function cnt(cells, state, sol) {
  let s = 0;
  for (const i of cells) s += sol[i];
  return state ? s : cells.length - s;
}

// ---------- text helpers (gen/clues.py Ctx) ----------

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const nm = (ctx, i) => `${ctx.names[i]} (${ctx.grid.label(i)})`;
const n = (ctx, state, k, atLeast = false) => (atLeast ? "aspoň " : "") + nom(words(ctx.theme, state), k);

/** 'Řádek 3' / 'sloupec B'. */
function line(g, capital = true) {
  const s = g.kind === "row" ? `řádek ${g.a + 1}` : `sloupec ${COL_LETTERS[g.a]}`;
  return capital ? cap(s) : s;
}

/** Heading of a count clue ('Řádek 3', 'Pod Adam (B2)', 'Skupina rodinka'). */
function area(g, ctx, speaker = null) {
  if (g.kind === "row" || g.kind === "col") return line(g);
  const me = speaker === g.a;
  switch (g.kind) {
    case "dir": return {
      below: me ? "Pode mnou" : `Pod ${nm(ctx, g.a)}`, above: me ? "Nade mnou" : `Nad ${nm(ctx, g.a)}`,
      left: me ? "Vlevo ode mě" : `Vlevo od ${nm(ctx, g.a)}`, right: me ? "Vpravo ode mě" : `Vpravo od ${nm(ctx, g.a)}`,
    }[g.label];
    case "edge": return "Okraj mřížky";
    case "corner": return "Rohy";
    case "all": return "Celkem";
    case "between": return `Mezi ${nm(ctx, g.a)} a ${nm(ctx, g.b)}`;
    case "common": return `Společní sousedé ${nm(ctx, g.a)} a ${nm(ctx, g.b)}`;
    case "role": return `Skupina ${g.label}`;
    case "letter": return `Jména na ${g.label}`;
  }
  throw new Error(g.kind);
}

/** 'Adam (B5) sousedí se 2 zločinci' / 'Sousedím s 1 zločincem' / 'Adam (B5) nesousedí s žádným zločincem'. */
function neighCount(g, ctx, state, k, speaker, atLeast = false, tail = "") {
  const phrase = (atLeast ? "aspoň " : "") + ins(words(ctx.theme, state), k);
  const yes = k > 0 || atLeast;
  if (speaker === g.a) return `${yes ? "Sousedím" : "Nesousedím"} ${phrase}${tail}.`;
  return `${nm(ctx, g.a)} ${yes ? "sousedí" : "nesousedí"} ${phrase}${tail}.`;
}

/** 's Adam (B5)' / 'se Sabina (B2)' (se before s, z, š, ž). */
const withName = who => (/^[szšž]/i.test(who.replace(/^„/, "")) ? "se " : "s ") + who;

/** Tail of an intersect clue: ', z toho 1 v řádku 2' / ', 2 z nich i s Adam (B5)'. */
function where(ctx, h, speaker, m, state, gNeigh) {
  const none = words(ctx.theme, state).none1;
  if (h.kind === "neigh") {
    const target = speaker === h.a ? "se mnou" : withName(nm(ctx, h.a));
    if (gNeigh) return m === 0 ? `, ${none} z nich ${target}` : `, ${m} z nich i ${target}`;
    return m === 0 ? `, ${none} z nich nesousedí ${target}` : `, ${m} z nich sousedí ${target}`;
  }
  const place = h.kind === "edge" ? "na okraji" : h.kind === "row" ? `v řádku ${h.a + 1}` : `ve sloupci ${COL_LETTERS[h.a]}`;
  return `, z toho ${m === 0 ? none : m} ${place}`;
}

// ---------- primitives (fast search in solver.js) ----------
// card: lo <= #marked(cells) <= hi;  neq: #marked != v;  cmp: count_s(a) >|= count_s(b);
// odd: count_s(cells) is odd;  conn: state-s cells of the (ordered) line form one non-empty run;
// buddy: some cell of `cells` is s, and every s-cell has an s-cell among its `nbrs`;
// test: a full check of `cells` once all of them are known (`ok(val)`).

function countPrim(cells, state, k, atLeast = false) {
  const len = cells.length;
  if (state) return { t: "card", cells, lo: k, hi: atLeast ? len : k };
  return { t: "card", cells, lo: atLeast ? 0 : len - k, hi: len - k };   // count of state 0 = n - #marked
}
const fixPrim = (q, state) => ({ t: "card", cells: [q], lo: state, hi: state });

// ---------- clue classes ----------

class Clue {
  prims() { return this._prims ??= this.makePrims(); }
}

export class Count extends Clue {
  constructor(g, state, k, atLeast = false) { super(); Object.assign(this, { g, state, k, atLeast }); this.kind = `count_${g.kind}`; }
  holds(sol) { const c = cnt(this.g.cells, this.state, sol); return this.atLeast ? c >= this.k : c === this.k; }
  makePrims() { return [countPrim(this.g.cells, this.state, this.k, this.atLeast)]; }
  cnf(enc, e) {
    if (this.atLeast) enc.require(e, enc.ge(this.g.cells, this.state, this.k));
    else enc.eq(e, this.g.cells, this.state, this.k);
  }
  text(ctx, speaker = null) {
    if (this.g.kind === "neigh") return neighCount(this.g, ctx, this.state, this.k, speaker, this.atLeast);
    return `${area(this.g, ctx, speaker)}: ${n(ctx, this.state, this.k, this.atLeast)}.`;
  }
  scope() { return new Set(this.g.cells); }
}

/** Person q is one of exactly k state-cells of g (neighbours or a role group). */
export class NamedIn extends Clue {
  constructor(g, q, state, k) { super(); Object.assign(this, { g, q, state, k }); this.kind = "named_in"; }
  holds(sol) { return sol[this.q] === this.state && cnt(this.g.cells, this.state, sol) === this.k; }
  makePrims() { return [fixPrim(this.q, this.state), countPrim(this.g.cells, this.state, this.k)]; }
  cnf(enc, e) { enc.require(e, enc.cell(this.q, this.state)); enc.eq(e, this.g.cells, this.state, this.k); }
  text(ctx, speaker = null) {
    const who = speaker === this.q ? "já" : nm(ctx, this.q);
    const tail = this.k > 1 ? `, mj. ${who}` : `: ${who}`;
    if (this.g.kind === "neigh") return neighCount(this.g, ctx, this.state, this.k, speaker, false, tail);
    return `${area(this.g, ctx, speaker)}: ${n(ctx, this.state, this.k)}${tail}.`;
  }
  scope() { return new Set(this.g.cells); }
}

/** Exactly k state-cells in g, of which exactly m are also in h.
 *  g: neighbours, row, column or edge; h: row, column, edge or someone's neighbours. */
export class Intersect extends Clue {
  constructor(g, h, state, k, m) {
    super(); Object.assign(this, { g, h, state, k, m });
    this.kind = g.kind !== "neigh" ? "intersect_rev"
      : h.kind === "row" || h.kind === "col" ? "intersect" : h.kind === "edge" ? "intersect_edge" : "intersect_nn";
  }
  inter() { const hs = new Set(this.h.cells); return this.g.cells.filter(i => hs.has(i)); }
  holds(sol) { return cnt(this.g.cells, this.state, sol) === this.k && cnt(this.inter(), this.state, sol) === this.m; }
  makePrims() { return [countPrim(this.g.cells, this.state, this.k), countPrim(this.inter(), this.state, this.m)]; }
  cnf(enc, e) { enc.eq(e, this.g.cells, this.state, this.k); enc.eq(e, this.inter(), this.state, this.m); }
  text(ctx, speaker = null) {
    const tail = where(ctx, this.h, speaker, this.m, this.state, this.g.kind === "neigh");
    if (this.g.kind === "neigh") return neighCount(this.g, ctx, this.state, this.k, speaker, false, tail);
    return `${area(this.g, ctx, speaker)}: ${n(ctx, this.state, this.k)}${tail}.`;
  }
  scope() { return new Set(this.g.cells); }
}

/** Neighbour counts of p and q: p has more (gt) or the same number (eq). */
export class Compare extends Clue {
  constructor(p, q, gp, gq, state, op) { super(); Object.assign(this, { p, q, gp, gq, state, op }); this.kind = `compare_${op}`; }
  holds(sol) {
    const a = cnt(this.gp.cells, this.state, sol), b = cnt(this.gq.cells, this.state, sol);
    return this.op === "gt" ? a > b : a === b;
  }
  makePrims() { return [{ t: "cmp", a: this.gp.cells, b: this.gq.cells, s: this.state, op: this.op }]; }
  cnf(enc, e) {
    if (this.op === "gt") enc.gt(e, this.gp.cells, this.gq.cells, this.state);
    else enc.same(e, this.gp.cells, this.gq.cells, this.state);
  }
  text(ctx, speaker = null) {
    const w = words(ctx.theme, this.state);
    const P = speaker === this.p ? "já" : nm(ctx, this.p), Q = speaker === this.q ? "já" : nm(ctx, this.q);
    if (this.op === "gt") {
      if (speaker === this.p) return `Sousedím s více ${w.ins} než ${Q}.`;
      return `${P} sousedí s více ${w.ins} než ${Q}.`;
    }
    if (speaker === this.p || speaker === this.q)
      return `${nm(ctx, speaker === this.p ? this.q : this.p)} a já sousedíme se stejným počtem ${w.gen}.`;
    return `${P} a ${Q} sousedí se stejným počtem ${w.gen}.`;
  }
  scope() { return new Set([...this.gp.cells, ...this.gq.cells]); }
}

/** All state-cells of a line form one contiguous run (and there is at least one). */
export class Connected extends Clue {
  constructor(g, state) { super(); Object.assign(this, { g, state }); this.kind = "connected"; }
  holds(sol) {
    const hits = [];
    this.g.cells.forEach((i, j) => { if (sol[i] === this.state) hits.push(j); });
    return hits.length > 0 && hits[hits.length - 1] - hits[0] + 1 === hits.length;
  }
  makePrims() { return [{ t: "conn", cells: this.g.cells, s: this.state }]; }
  cnf(enc, e) {
    const y = this.g.cells.map(i => enc.cell(i, this.state));
    enc.add([-e, ...y]);
    for (let a = 0; a < y.length; a++)
      for (let b = a + 1; b < y.length; b++)
        for (let c = b + 1; c < y.length; c++) enc.add([-e, -y[a], -y[c], y[b]]);
  }
  text(ctx) { return `${line(this.g)}: ${words(ctx.theme, this.state).all} tvoří jeden úsek.`; }
  scope() { return new Set(this.g.cells); }
}

/** Exactly k (>= 2) state-cells in the line, forming one contiguous run. */
export class ConnectedCount extends Connected {
  constructor(g, state, k) { super(g, state); this.k = k; this.kind = "connected_count"; }
  holds(sol) { return super.holds(sol) && cnt(this.g.cells, this.state, sol) === this.k; }
  makePrims() { return [...super.makePrims(), countPrim(this.g.cells, this.state, this.k)]; }
  cnf(enc, e) { super.cnf(enc, e); enc.eq(e, this.g.cells, this.state, this.k); }
  text(ctx) { return `${line(this.g)}: ${n(ctx, this.state, this.k)}, v jednom úseku.`; }
}

/** Line (or group) g has strictly more state-cells than every other one of its kind. */
export class Most extends Clue {
  constructor(g, others, state) { super(); Object.assign(this, { g, others, state }); this.kind = "most"; }
  holds(sol) { const a = cnt(this.g.cells, this.state, sol); return this.others.every(o => a > cnt(o.cells, this.state, sol)); }
  makePrims() { return this.others.map(o => ({ t: "cmp", a: this.g.cells, b: o.cells, s: this.state, op: "gt" })); }
  cnf(enc, e) { for (const o of this.others) enc.gt(e, this.g.cells, o.cells, this.state); }
  text(ctx) {
    const pl = words(ctx.theme, this.state).gen;
    if (this.g.kind === "role") return `Skupina ${this.g.label} má víc ${pl} než každá jiná skupina.`;
    return `${line(this.g)} má víc ${pl} než každý jiný ${this.g.kind === "row" ? "řádek" : "sloupec"}.`;
  }
  scope() { const s = new Set(this.g.cells); for (const o of this.others) for (const i of o.cells) s.add(i); return s; }
}

/** Line g is the only line of its kind with exactly k state-cells. */
export class Only extends Clue {
  constructor(g, others, state, k) { super(); Object.assign(this, { g, others, state, k }); this.kind = "only"; }
  holds(sol) {
    return cnt(this.g.cells, this.state, sol) === this.k && this.others.every(o => cnt(o.cells, this.state, sol) !== this.k);
  }
  makePrims() {
    return [countPrim(this.g.cells, this.state, this.k),
      ...this.others.map(o => ({ t: "neq", cells: o.cells, v: this.state ? this.k : o.cells.length - this.k }))];
  }
  cnf(enc, e) {
    enc.eq(e, this.g.cells, this.state, this.k);
    for (const o of this.others) enc.neq(e, o.cells, this.state, this.k);
  }
  text(ctx) {
    const w = words(ctx.theme, this.state);
    const what = this.k === 0 ? `bez ${w.gen}` : ins(w, this.k);
    return `Jediný ${this.g.kind === "row" ? "řádek" : "sloupec"} ${what}: ${line(this.g, false)}.`;
  }
  scope() { const s = new Set(this.g.cells); for (const o of this.others) for (const i of o.cells) s.add(i); return s; }
}

export class Odd extends Clue {
  constructor(g, state) { super(); Object.assign(this, { g, state }); this.kind = "odd"; }
  holds(sol) { return cnt(this.g.cells, this.state, sol) % 2 === 1; }
  makePrims() { return [{ t: "odd", cells: this.g.cells, s: this.state }]; }
  cnf(enc, e) { enc.odd(e, this.g.cells, this.state); }
  text(ctx, speaker = null) {
    const pl = words(ctx.theme, this.state).gen;
    if (this.g.kind === "neigh")
      return speaker === this.g.a ? `Sousedím s lichým počtem ${pl}.` : `${nm(ctx, this.g.a)} sousedí s lichým počtem ${pl}.`;
    return `${area(this.g, ctx, speaker)}: lichý počet ${pl}.`;
  }
  scope() { return new Set(this.g.cells); }
}

export class Is extends Clue {
  constructor(q, state) { super(); Object.assign(this, { q, state }); this.kind = "is"; }
  holds(sol) { return sol[this.q] === this.state; }
  makePrims() { return [fixPrim(this.q, this.state)]; }
  cnf(enc, e) { enc.require(e, enc.cell(this.q, this.state)); }
  text(ctx) { return `${nm(ctx, this.q)} je ${words(ctx.theme, this.state).sg}.`; }
  scope() { return new Set([this.q]); }
}

/** Two lines (rows/columns) or two role groups: g has more (gt) or the same number (eq). */
export class CompareLines extends Clue {
  constructor(g, h, state, op) {
    super(); Object.assign(this, { g, h, state, op });
    this.kind = `cmp_${g.kind === "role" ? "roles" : "lines"}_${op}`;
  }
  holds(sol) {
    const a = cnt(this.g.cells, this.state, sol), b = cnt(this.h.cells, this.state, sol);
    return this.op === "gt" ? a > b : a === b;
  }
  makePrims() { return [{ t: "cmp", a: this.g.cells, b: this.h.cells, s: this.state, op: this.op }]; }
  cnf(enc, e) {
    if (this.op === "gt") enc.gt(e, this.g.cells, this.h.cells, this.state);
    else enc.same(e, this.g.cells, this.h.cells, this.state);
  }
  text(ctx) {
    const pl = words(ctx.theme, this.state).gen;
    if (this.g.kind === "role") {
      const a = this.g.label, b = this.h.label;
      return this.op === "gt" ? `Skupina ${a} má víc ${pl} než skupina ${b}.` : `Skupiny ${a} a ${b} mají stejně ${pl}.`;
    }
    const A = line(this.g), b = line(this.h, false);
    return this.op === "gt" ? `${A} má víc ${pl} než ${b}.` : `${A} a ${b} mají stejně ${pl}.`;
  }
  scope() { return new Set([...this.g.cells, ...this.h.cells]); }
}

/** Every row (or every column) has at least k state-cells. */
export class EachLine extends Clue {
  constructor(lines, state, k) { super(); Object.assign(this, { lines, state, k }); this.kind = "each_line"; }
  holds(sol) { return this.lines.every(g => cnt(g.cells, this.state, sol) >= this.k); }
  makePrims() { return this.lines.map(g => countPrim(g.cells, this.state, this.k, true)); }
  cnf(enc, e) { for (const g of this.lines) enc.require(e, enc.ge(g.cells, this.state, this.k)); }
  text(ctx) {
    return `${this.lines[0].kind === "row" ? "Každý řádek" : "Každý sloupec"}: ${n(ctx, this.state, this.k, true)}.`;
  }
  scope() { const s = new Set(); for (const g of this.lines) for (const i of g.cells) s.add(i); return s; }
}

/** Two parallel lines together hold exactly k state-cells. */
export class LineSum extends Clue {
  constructor(g, h, state, k) { super(); Object.assign(this, { g, h, state, k }); this.kind = "line_sum"; }
  cells() { return [...this.g.cells, ...this.h.cells]; }
  holds(sol) { return cnt(this.cells(), this.state, sol) === this.k; }
  makePrims() { return [countPrim(this.cells(), this.state, this.k)]; }
  cnf(enc, e) { enc.eq(e, this.cells(), this.state, this.k); }
  text(ctx) {
    const row = this.g.kind === "row";
    const lab = g => (row ? String(g.a + 1) : COL_LETTERS[g.a]);
    return `${row ? "Řádky" : "Sloupce"} ${lab(this.g)} a ${lab(this.h)}: celkem ${n(ctx, this.state, this.k)}.`;
  }
  scope() { return new Set(this.cells()); }
}

/** Every state-cell in line g (there is at least one) has a state-neighbour somewhere. */
export class Buddy extends Clue {
  constructor(g, nbrs, state) { super(); Object.assign(this, { g, nbrs, state }); this.kind = "buddy"; }
  holds(sol) {
    const hits = [];
    this.g.cells.forEach((i, j) => { if (sol[i] === this.state) hits.push(j); });
    return hits.length > 0 && hits.every(j => this.nbrs[j].some(x => sol[x] === this.state));
  }
  makePrims() { return [{ t: "buddy", cells: this.g.cells, nbrs: this.nbrs, s: this.state }]; }
  cnf(enc, e) {
    enc.add([-e, ...this.g.cells.map(i => enc.cell(i, this.state))]);
    this.g.cells.forEach((i, j) => enc.add([-e, -enc.cell(i, this.state), ...this.nbrs[j].map(x => enc.cell(x, this.state))]));
  }
  text(ctx) {
    const w = words(ctx.theme, this.state);
    const at = this.g.kind === "row" ? `v řádku ${this.g.a + 1}` : `ve sloupci ${COL_LETTERS[this.g.a]}`;
    return `${cap(w.every)} ${w.sg} ${at} sousedí s jiným ${w.ins1}.`;
  }
  scope() { const s = new Set(this.g.cells); for (const nb of this.nbrs) for (const i of nb) s.add(i); return s; }
}

/** The state-cells among p's neighbours (at least one) are connected orthogonally. */
export class NeighConnected extends Clue {
  constructor(g, adj, state) { super(); Object.assign(this, { g, adj, state }); this.kind = "neigh_connected"; }
  ok(chosen) {
    if (!chosen.size) return false;
    const seen = new Set(), todo = [chosen.values().next().value];
    while (todo.length) {
      const x = todo.pop();
      if (seen.has(x)) continue;
      seen.add(x);
      for (const [a, b] of this.adj) {
        if (a === x && chosen.has(b)) todo.push(b);
        if (b === x && chosen.has(a)) todo.push(a);
      }
    }
    return seen.size === chosen.size;
  }
  holds(sol) { return this.ok(new Set(this.g.cells.filter(i => sol[i] === this.state))); }
  makePrims() {
    const cells = this.g.cells, s = this.state;
    return [{ t: "test", cells, ok: val => this.ok(new Set(cells.filter(i => val[i] === s))) }];
  }
  cnf(enc, e) {
    const cells = this.g.cells;
    for (let bits = 0; bits < 1 << cells.length; bits++) {
      const chosen = new Set(cells.filter((_, j) => (bits >> j) & 1));
      if (!this.ok(chosen))   // forbid exactly this pattern
        enc.add([-e, ...cells.map(c => (chosen.has(c) ? -enc.cell(c, this.state) : enc.cell(c, this.state)))]);
    }
  }
  text(ctx, speaker = null) {
    const who = speaker === this.g.a ? "mými sousedy" : `sousedy ${nm(ctx, this.g.a)}`;
    return `${cap(words(ctx.theme, this.state).all)} mezi ${who} tvoří jeden úsek.`;
  }
  scope() { return new Set(this.g.cells); }
}

// ---------- machine-readable form (gen/build_book.py clue_dict) ----------

const G = x => group(x.kind, x.cells, x.a, x.b, x.label);
const D = g => ({ kind: g.kind, cells: [...g.cells], a: g.a, b: g.b, label: g.label });

/** Rebuild a clue from the machine-readable form written by gen/build_book.py (clue_dict). */
export function clueFromDict(d) {
  switch (d.type) {
    case "Count": return new Count(G(d.g), d.state, d.k, d.at_least);
    case "NamedIn": return new NamedIn(G(d.g), d.q, d.state, d.k);
    case "Intersect": return new Intersect(G(d.g), G(d.h), d.state, d.k, d.m);
    case "Compare": return new Compare(d.p, d.q, G(d.gp), G(d.gq), d.state, d.op);
    case "Connected": return new Connected(G(d.g), d.state);
    case "ConnectedCount": return new ConnectedCount(G(d.g), d.state, d.k);
    case "Most": return new Most(G(d.g), d.others.map(G), d.state);
    case "Only": return new Only(G(d.g), d.others.map(G), d.state, d.k);
    case "Odd": return new Odd(G(d.g), d.state);
    case "Is": return new Is(d.q, d.state);
    case "CompareLines": return new CompareLines(G(d.g), G(d.h), d.state, d.op);
    case "EachLine": return new EachLine(d.lines.map(G), d.state, d.k);
    case "LineSum": return new LineSum(G(d.g), G(d.h), d.state, d.k);
    case "Buddy": return new Buddy(G(d.g), d.nbrs.map(x => [...x]), d.state);
    case "NeighConnected": return new NeighConnected(G(d.g), d.adj.map(x => [...x]), d.state);
  }
  throw new Error(`unknown clue type ${d.type}`);
}

/** Inverse of clueFromDict (same field names as the Python build), for storing generated puzzles. */
export function clueToDict(c) {
  // subclasses first
  if (c instanceof ConnectedCount) return { type: "ConnectedCount", g: D(c.g), state: c.state, k: c.k };
  if (c instanceof Count) return { type: "Count", g: D(c.g), state: c.state, k: c.k, at_least: c.atLeast };
  if (c instanceof NamedIn) return { type: "NamedIn", g: D(c.g), q: c.q, state: c.state, k: c.k };
  if (c instanceof Intersect) return { type: "Intersect", g: D(c.g), h: D(c.h), state: c.state, k: c.k, m: c.m };
  if (c instanceof Compare) return { type: "Compare", p: c.p, q: c.q, gp: D(c.gp), gq: D(c.gq), state: c.state, op: c.op };
  if (c instanceof Connected) return { type: "Connected", g: D(c.g), state: c.state };
  if (c instanceof Most) return { type: "Most", g: D(c.g), others: c.others.map(D), state: c.state };
  if (c instanceof Only) return { type: "Only", g: D(c.g), others: c.others.map(D), state: c.state, k: c.k };
  if (c instanceof Odd) return { type: "Odd", g: D(c.g), state: c.state };
  if (c instanceof Is) return { type: "Is", q: c.q, state: c.state };
  if (c instanceof CompareLines) return { type: "CompareLines", g: D(c.g), h: D(c.h), state: c.state, op: c.op };
  if (c instanceof EachLine) return { type: "EachLine", lines: c.lines.map(D), state: c.state, k: c.k };
  if (c instanceof LineSum) return { type: "LineSum", g: D(c.g), h: D(c.h), state: c.state, k: c.k };
  if (c instanceof Buddy) return { type: "Buddy", g: D(c.g), nbrs: c.nbrs.map(x => [...x]), state: c.state };
  if (c instanceof NeighConnected) return { type: "NeighConnected", g: D(c.g), adj: c.adj.map(x => [...x]), state: c.state };
  throw new Error("unknown clue");
}

/** The people a clue counts or compares (highlighted when its card is tapped). */
export function focusCells(c) {
  if (c instanceof Most || c instanceof Only || c instanceof Buddy) return [...c.g.cells];
  return [...c.scope()];
}

/** People a clue talks about by name (for highlighting them on the grid). */
export function namedPeople(c) {
  const out = new Set();
  const add = i => { if (i != null && i >= 0) out.add(i); };
  const grp = g => { if (["neigh", "dir", "between", "common"].includes(g.kind)) { add(g.a); add(g.b); } };
  for (const k of ["g", "h", "gp", "gq"]) if (c[k]) grp(c[k]);
  add(c.q); add(c.p);
  return [...out];
}
