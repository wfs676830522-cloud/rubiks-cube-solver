// main.ts — Rubik's Cube solver (Kociemba two-phase), single file, no deps.
// Run: node main.ts  (reads /input/i001..i010/cube.txt, writes /output/<id>/solution.txt)
// Deterministic: no clock reads, no randomness; fixed move order + fixed node budgets.
// Only JS/TS source in the repo; all pruning tables are generated in memory at startup.

import * as fs from "node:fs";
import * as path from "node:path";

// ================= Cube model (cubie) =================
// Corners: 0=URF 1=UFL 2=ULB 3=UBR 4=DFR 5=DLF 6=DBL 7=DRB
// Edges:   0=UR 1=UF 2=UL 3=UB 4=DR 5=DF 6=DL 7=DB 8=FR 9=FL 10=BL 11=BR
// Facelet order (Kociemba): U 0..8, R 9..17, F 18..26, D 27..35, L 36..44, B 45..53
// each face read row by row, top to bottom, left to right.

export const FACE_CH = "URFDLB";
const FACE_IDX: Record<string, number> = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };

const CORNER_FACELET: number[][] = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET: number[][] = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR: number[][] = [
  [0, 1, 2], [0, 2, 4], [0, 4, 5], [0, 5, 1],
  [3, 2, 1], [3, 4, 2], [3, 5, 4], [3, 1, 5],
];
const EDGE_COLOR: number[][] = [
  [0, 1], [0, 2], [0, 4], [0, 5], [3, 1], [3, 2],
  [3, 4], [3, 5], [2, 1], [2, 4], [5, 4], [5, 1],
];

// Basic clockwise quarter turns U,R,F,D,L,B (Kociemba tables).
const CP6: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const CO6: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const EP6: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const EO6: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

export type Cube = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

export function solvedCube(): Cube {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

// Composition: apply a, then b. (a*b).cp[i] = a.cp[b.cp[i]], etc.
export function multiplyCube(a: Cube, b: Cube): Cube {
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// 18 moves: m = face*3 + power, face order U,R,F,D,L,B; power 0=90CW, 1=180, 2=90CCW.
export const MOVE_NAMES = [
  "U", "U2", "U'", "R", "R2", "R'", "F", "F2", "F'",
  "D", "D2", "D'", "L", "L2", "L'", "B", "B2", "B'",
];
export const MOVE_INV = [2, 1, 0, 5, 4, 3, 8, 7, 6, 11, 10, 9, 14, 13, 12, 17, 16, 15];
export function moveFace(m: number): number { return (m / 3) | 0; }
export function moveAxis(m: number): number { return ((m / 3) | 0) % 3; }

const MOVE_CUBE: Cube[] = [];
for (let f = 0; f < 6; f++) {
  const basic: Cube = { cp: CP6[f].slice(), co: CO6[f].slice(), ep: EP6[f].slice(), eo: EO6[f].slice() };
  let cur = basic;
  for (let p = 0; p < 3; p++) {
    MOVE_CUBE.push(cur);
    cur = multiplyCube(cur, basic);
  }
}
export const MOVE_CP: number[][] = MOVE_CUBE.map((c) => c.cp);
export const MOVE_CO: number[][] = MOVE_CUBE.map((c) => c.co);
export const MOVE_EP: number[][] = MOVE_CUBE.map((c) => c.ep);
export const MOVE_EO: number[][] = MOVE_CUBE.map((c) => c.eo);

export function applyMove(c: Cube, m: number): Cube {
  return multiplyCube(c, MOVE_CUBE[m]);
}

export function isSolved(c: Cube): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

export function parseFacelets(s: string): Cube {
  const str = s.trim();
  if (str.length !== 54) throw new Error("facelet string must have 54 chars, got " + str.length);
  const f: number[] = new Array<number>(54);
  const count = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 54; i++) {
    const v = FACE_IDX[str[i]];
    if (v === undefined) throw new Error("bad facelet char " + str[i]);
    f[i] = v;
    count[v]++;
  }
  for (let k = 0; k < 6; k++) if (count[k] !== 9) throw new Error("face " + FACE_CH[k] + " count != 9");
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    const c0 = f[CORNER_FACELET[i][0]];
    const c1 = f[CORNER_FACELET[i][1]];
    const c2 = f[CORNER_FACELET[i][2]];
    let j = -1;
    for (let t = 0; t < 8; t++) {
      const cc = CORNER_COLOR[t];
      if ((cc[0] === c0 || cc[0] === c1 || cc[0] === c2) &&
          (cc[1] === c0 || cc[1] === c1 || cc[1] === c2) &&
          (cc[2] === c0 || cc[2] === c1 || cc[2] === c2)) { j = t; break; }
    }
    if (j < 0) throw new Error("bad corner at position " + i);
    cp[i] = j;
    const ud = CORNER_COLOR[j][0];
    co[i] = c0 === ud ? 0 : c1 === ud ? 1 : 2;
  }
  for (let i = 0; i < 12; i++) {
    const c0 = f[EDGE_FACELET[i][0]];
    const c1 = f[EDGE_FACELET[i][1]];
    let j = -1;
    for (let t = 0; t < 12; t++) {
      const ec = EDGE_COLOR[t];
      if ((ec[0] === c0 && ec[1] === c1) || (ec[0] === c1 && ec[1] === c0)) { j = t; break; }
    }
    if (j < 0) throw new Error("bad edge at position " + i);
    ep[i] = j;
    eo[i] = c0 === EDGE_COLOR[j][0] ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

export function toFacelets(c: Cube): string {
  const f = new Array<string>(54);
  // centers never move
  f[4] = "U"; f[13] = "R"; f[22] = "F"; f[31] = "D"; f[40] = "L"; f[49] = "B";
  for (let i = 0; i < 8; i++) {
    const j = c.cp[i];
    const o = c.co[i];
    for (let k = 0; k < 3; k++) {
      f[CORNER_FACELET[i][k]] = FACE_CH[CORNER_COLOR[j][(k - o + 3) % 3]];
    }
  }
  for (let i = 0; i < 12; i++) {
    const j = c.ep[i];
    const o = c.eo[i];
    for (let k = 0; k < 2; k++) {
      f[EDGE_FACELET[i][k]] = FACE_CH[EDGE_COLOR[j][(k + o) % 2]];
    }
  }
  return f.join("");
}

export function parseMoves(s: string): number[] {
  const out: number[] = [];
  for (const tok of s.trim().split(/\s+/)) {
    if (tok === "") continue;
    const idx = MOVE_NAMES.indexOf(tok);
    if (idx < 0) throw new Error("bad move token " + tok);
    out.push(idx);
  }
  return out;
}

export function movesToString(moves: number[]): string {
  return moves.map((m) => MOVE_NAMES[m]).join(" ");
}

export function invertMoves(moves: number[]): number[] {
  const out = new Array<number>(moves.length);
  for (let i = 0; i < moves.length; i++) out[moves.length - 1 - i] = MOVE_INV[moves[i]];
  return out;
}

// Independent verifier: apply the move list to the cube given by the facelet
// string; true iff the cube ends up solved.
export function verifySolution(facelets: string, moves: number[]): boolean {
  let c = parseFacelets(facelets);
  for (const m of moves) c = applyMove(c, m);
  return isSolved(c);
}

// ================= Coordinates (Kociemba) =================
// Phase 1: twist (3^7=2187), flip (2^11=2048), slice (C(12,4)*4!=11880).
// Phase 2 (inside G1): corner perm (8!=40320), edge perm of 8 UD edges (40320),
// slice perm (4!=24). Solved state is 0 in every coordinate.

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

const BINOM: number[][] = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push(new Array<number>(13).fill(0));
  BINOM[n][0] = 1;
  for (let k = 1; k <= n; k++) BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
}
function binom(n: number, k: number): number {
  if (k < 0 || k > n || n < 0) return 0;
  return BINOM[n][k];
}

// Factoradic (Lehmer code) encode/decode for a permutation of 0..n-1.
export function permIndex(p: number[]): number {
  let idx = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}
export function permFromIndex(idx: number, n: number): number[] {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = new Array<number>(n);
  let x = idx;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (x / f) | 0;
    x %= f;
    out[i] = avail[d];
    avail.splice(d, 1);
  }
  return out;
}

export function twistOf(c: Cube): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + c.co[i];
  return t;
}
export function flipOf(c: Cube): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + c.eo[i];
  return f;
}
// slice = comb*24 + perm, comb = 494 - sum_k C(pos_k, k+1); solved positions
// {8,9,10,11} give comb 0, so "in G1" (slice edges in slice) <=> slice < 24.
export function sliceOf(c: Cube): number {
  const pos: number[] = [];
  const vals: number[] = [];
  for (let i = 0; i < 12; i++) {
    if (c.ep[i] >= 8) { pos.push(i); vals.push(c.ep[i] - 8); }
  }
  let rank = 0;
  for (let k = 0; k < 4; k++) rank += binom(pos[k], k + 1);
  return (494 - rank) * 24 + permIndex(vals);
}
export function cornPermOf(c: Cube): number { return permIndex(c.cp); }
export function edgePerm8Of(c: Cube): number { return permIndex(c.ep.slice(0, 8)); }
export function slicePermOf(c: Cube): number {
  return permIndex([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8]);
}

export function coFromTwist(t: number): number[] {
  const co = new Array<number>(8).fill(0);
  let sum = 0;
  let x = t;
  for (let i = 6; i >= 0; i--) { co[i] = x % 3; sum += co[i]; x = (x / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
export function eoFromFlip(f: number): number[] {
  const eo = new Array<number>(12).fill(0);
  let sum = 0;
  let x = f;
  for (let i = 10; i >= 0; i--) { eo[i] = x % 2; sum += eo[i]; x = (x / 2) | 0; }
  eo[11] = (2 - (sum % 2)) % 2;
  return eo;
}
export function epFromSlice(s: number): number[] {
  const comb = (s / 24) | 0;
  const perm = s % 24;
  const rank = 494 - comb;
  const pos = new Array<number>(4);
  let r = rank;
  for (let k = 3; k >= 0; k--) {
    let p = k; // smallest possible position
    while (p + 1 <= 11 && binom(p + 1, k + 1) <= r) p++;
    pos[k] = p;
    r -= binom(p, k + 1);
  }
  const vals = permFromIndex(perm, 4);
  const ep = new Array<number>(12).fill(-1);
  for (let k = 0; k < 4; k++) ep[pos[k]] = 8 + vals[k];
  let u = 0;
  for (let i = 0; i < 12; i++) if (ep[i] < 0) { ep[i] = u; u++; }
  return ep;
}
export function cpFromPerm(p: number): number[] { return permFromIndex(p, 8); }
export function epFromPerm8(p: number): number[] {
  const v = permFromIndex(p, 8);
  return [v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], 8, 9, 10, 11];
}
export function epFromSlicePerm(sp: number): number[] {
  const v = permFromIndex(sp, 4);
  return [0, 1, 2, 3, 4, 5, 6, 7, 8 + v[0], 8 + v[1], 8 + v[2], 8 + v[3]];
}

// G1 moves (phase 2): U,U2,U',R2,F2,D,D2,D',L2,B2
export const G1_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];

export const TWIST_MOVE = new Uint16Array(2187 * 18);
export const FLIP_MOVE = new Uint16Array(2048 * 18);
export const SLICE_MOVE = new Uint16Array(11880 * 18);
export const CP_MOVE = new Uint16Array(40320 * 10);
export const EP_MOVE = new Uint16Array(40320 * 10);
export const SP_MOVE = new Uint8Array(24 * 10);

export function buildCoordMoveTables(): void {
  for (let t = 0; t < 2187; t++) {
    const c = solvedCube();
    c.co = coFromTwist(t);
    for (let m = 0; m < 18; m++) TWIST_MOVE[t * 18 + m] = twistOf(applyMove(c, m));
  }
  for (let f = 0; f < 2048; f++) {
    const c = solvedCube();
    c.eo = eoFromFlip(f);
    for (let m = 0; m < 18; m++) FLIP_MOVE[f * 18 + m] = flipOf(applyMove(c, m));
  }
  for (let s = 0; s < 11880; s++) {
    const c = solvedCube();
    c.ep = epFromSlice(s);
    for (let m = 0; m < 18; m++) SLICE_MOVE[s * 18 + m] = sliceOf(applyMove(c, m));
  }
  for (let p = 0; p < 40320; p++) {
    const c = solvedCube();
    c.cp = cpFromPerm(p);
    for (let mi = 0; mi < 10; mi++) CP_MOVE[p * 10 + mi] = cornPermOf(applyMove(c, G1_MOVES[mi]));
  }
  for (let p = 0; p < 40320; p++) {
    const c = solvedCube();
    c.ep = epFromPerm8(p);
    for (let mi = 0; mi < 10; mi++) EP_MOVE[p * 10 + mi] = edgePerm8Of(applyMove(c, G1_MOVES[mi]));
  }
  for (let sp = 0; sp < 24; sp++) {
    const c = solvedCube();
    c.ep = epFromSlicePerm(sp);
    for (let mi = 0; mi < 10; mi++) SP_MOVE[sp * 10 + mi] = slicePermOf(applyMove(c, G1_MOVES[mi]));
  }
}

// ================= Pruning tables (BFS, generated at startup) =================
// Phase 1: twistFlip (2187*2048) + slice (11880).
// Phase 2: cpSp (40320*24) + epSp (40320*24), over the 10 G1 moves.

export const TWIST_FLIP_PRUN = new Uint8Array(2187 * 2048);
export const SLICE_PRUN = new Uint8Array(11880);
export const CP_SP_PRUN = new Uint8Array(40320 * 24);
export const EP_SP_PRUN = new Uint8Array(40320 * 24);

export function buildPruningTables(): { twistFlipMax: number; sliceMax: number; cpSpMax: number; epSpMax: number } {
  let twistFlipMax = 0;
  {
    const table = TWIST_FLIP_PRUN;
    table.fill(255);
    const queue = new Int32Array(2187 * 2048);
    let head = 0, tail = 0;
    table[0] = 0;
    queue[tail++] = 0;
    while (head < tail) {
      const cur = queue[head++];
      const d = table[cur];
      const tw = (cur / 2048) | 0;
      const fl = cur - tw * 2048;
      const baseT = tw * 18;
      const baseF = fl * 18;
      for (let m = 0; m < 18; m++) {
        const nxt = TWIST_MOVE[baseT + m] * 2048 + FLIP_MOVE[baseF + m];
        if (table[nxt] === 255) {
          table[nxt] = d + 1;
          if (d + 1 > twistFlipMax) twistFlipMax = d + 1;
          queue[tail++] = nxt;
        }
      }
    }
  }
  let sliceMax = 0;
  {
    const table = SLICE_PRUN;
    table.fill(255);
    const queue = new Int32Array(11880);
    let head = 0, tail = 0;
    table[0] = 0;
    queue[tail++] = 0;
    while (head < tail) {
      const cur = queue[head++];
      const d = table[cur];
      const base = cur * 18;
      for (let m = 0; m < 18; m++) {
        const nxt = SLICE_MOVE[base + m];
        if (table[nxt] === 255) {
          table[nxt] = d + 1;
          if (d + 1 > sliceMax) sliceMax = d + 1;
          queue[tail++] = nxt;
        }
      }
    }
  }
  let cpSpMax = 0;
  {
    const table = CP_SP_PRUN;
    table.fill(255);
    const queue = new Int32Array(40320 * 24);
    let head = 0, tail = 0;
    table[0] = 0;
    queue[tail++] = 0;
    while (head < tail) {
      const cur = queue[head++];
      const d = table[cur];
      const cp = (cur / 24) | 0;
      const sp = cur - cp * 24;
      const baseC = cp * 10;
      const baseS = sp * 10;
      for (let mi = 0; mi < 10; mi++) {
        const nxt = CP_MOVE[baseC + mi] * 24 + SP_MOVE[baseS + mi];
        if (table[nxt] === 255) {
          table[nxt] = d + 1;
          if (d + 1 > cpSpMax) cpSpMax = d + 1;
          queue[tail++] = nxt;
        }
      }
    }
  }
  let epSpMax = 0;
  {
    const table = EP_SP_PRUN;
    table.fill(255);
    const queue = new Int32Array(40320 * 24);
    let head = 0, tail = 0;
    table[0] = 0;
    queue[tail++] = 0;
    while (head < tail) {
      const cur = queue[head++];
      const d = table[cur];
      const ep = (cur / 24) | 0;
      const sp = cur - ep * 24;
      const baseE = ep * 10;
      const baseS = sp * 10;
      for (let mi = 0; mi < 10; mi++) {
        const nxt = EP_MOVE[baseE + mi] * 24 + SP_MOVE[baseS + mi];
        if (table[nxt] === 255) {
          table[nxt] = d + 1;
          if (d + 1 > epSpMax) epSpMax = d + 1;
          queue[tail++] = nxt;
        }
      }
    }
  }
  return { twistFlipMax, sliceMax, cpSpMax, epSpMax };
}

// ================= Search (two-phase, best-first) =================
// Outer loop enumerates the phase-1 depth d1 from the lower bound upward.
// Each phase-1 tree is enumerated ONCE. At every G1 node, phase-2 runs with
// iterative deepening but only accepts a solution strictly shorter than the
// best found so far (cap = bestTotal - d1 - 1); before any solution exists
// the cap is seedTotal - d1. The loop stops when d1 reaches bestTotal
// (no shorter solution is possible) or the deterministic node budget runs
// out. A deep fallback search guarantees a valid solution.

export interface SolverOptions {
  nodeBudget?: number;
  maxD1?: number;
  seedTotal?: number;
  fallbackTotal?: number;
  fallbackBudget?: number;
  onD1?: (d1: number, nodes: number, bestTotal: number) => void;
}
export interface SolveResult {
  moves: number[] | null;
  length: number;
  level: number;
  nodes: number;
  budgetHit: boolean;
  g1Nodes: number;
  phase1Nodes: number;
  phase2Nodes: number;
  phase2Calls: number;
}

export class TwoPhaseSolver {
  private twist = 0;
  private flip = 0;
  private slice = 0;
  private initCp: number[] = [];
  private initEp: number[] = [];
  private path1: number[] = new Array<number>(32).fill(0);
  private path2: number[] = new Array<number>(32).fill(0);
  private solution1len = 0;
  private solution2len = 0;
  private nodes = 0;
  private nodeBudget = 0;
  private aborted = false;
  private g1Nodes = 0;
  private phase1Nodes = 0;
  private phase2Nodes = 0;
  private phase2Calls = 0;
  private scratchCp = new Array<number>(8);
  private scratchEp = new Array<number>(12);
  private tmpCp = new Array<number>(8);
  private tmpEp = new Array<number>(12);
  private tmpEp8 = new Array<number>(8);
  private tmpSp = new Array<number>(4);
  private bestTotal = Infinity;
  private bestMoves: number[] | null = null;
  private capTotal = 22;
  private curD1 = 0;

  solve(cube: Cube, opts: SolverOptions = {}): SolveResult {
    const nodeBudget = opts.nodeBudget ?? 2000000;
    const maxD1 = opts.maxD1 ?? 14;
    this.capTotal = opts.seedTotal ?? 22;
    const fallbackTotal = opts.fallbackTotal ?? 24;
    const fallbackBudget = opts.fallbackBudget ?? 10000000;
    this.twist = twistOf(cube);
    this.flip = flipOf(cube);
    this.slice = sliceOf(cube);
    this.initCp = cube.cp.slice();
    this.initEp = cube.ep.slice();
    const h1root = phase1Heuristic(this.twist, this.flip, this.slice);
    this.nodes = 0;
    this.nodeBudget = nodeBudget;
    this.aborted = false;
    this.g1Nodes = 0;
    this.phase1Nodes = 0;
    this.phase2Nodes = 0;
    this.phase2Calls = 0;
    this.bestTotal = Infinity;
    this.bestMoves = null;
    let budgetHit = false;
    for (let d1 = h1root; d1 <= maxD1 && !this.aborted; d1++) {
      if (this.bestMoves !== null && d1 >= this.bestTotal) break;
      if (this.bestMoves === null && d1 > this.capTotal) break;
      this.curD1 = d1;
      this.phase1Exact(0, d1, -1);
      if (opts.onD1) opts.onD1(d1, this.nodes, this.bestTotal);
    }
    if (this.aborted) budgetHit = true;
    let spentNodes = this.nodes;
    if (this.bestMoves === null) {
      // Safety net: plain deep search, first solution wins.
      this.nodes = 0;
      this.nodeBudget = fallbackBudget;
      this.aborted = false;
      this.capTotal = fallbackTotal;
      for (let d1 = h1root; d1 <= fallbackTotal && !this.aborted; d1++) {
        this.curD1 = d1;
        this.phase1Exact(0, d1, -1);
        if (this.bestMoves !== null) break;
      }
      if (this.aborted) budgetHit = true;
      spentNodes += this.nodes;
    }
    return {
      moves: this.bestMoves,
      length: this.bestMoves ? this.bestMoves.length : -1,
      level: this.bestTotal === Infinity ? -1 : this.bestTotal,
      nodes: spentNodes,
      budgetHit,
      g1Nodes: this.g1Nodes,
      phase1Nodes: this.phase1Nodes,
      phase2Nodes: this.phase2Nodes,
      phase2Calls: this.phase2Calls,
    };
  }

  solveFacelets(facelets: string, opts: SolverOptions = {}): SolveResult {
    return this.solve(parseFacelets(facelets), opts);
  }

  // Phase-1 DFS limited to depth exactly d1. At depth d1, if in G1, try
  // phase-2 (shortest first, only better than the current best).
  private phase1Exact(depth: number, d1: number, prevMove: number): boolean {
    this.nodes++;
    this.phase1Nodes++;
    if (this.nodes > this.nodeBudget) { this.aborted = true; return false; }
    if (this.aborted) return false;
    if (depth === d1) {
      if (this.twist === 0 && this.flip === 0 && this.slice < 24) {
        this.g1Nodes++;
        this.solution1len = depth;
        this.tryPhase2(prevMove);
      }
      return false;
    }
    const rem = d1 - depth;
    const baseT = this.twist * 18;
    const baseF = this.flip * 18;
    const baseS = this.slice * 18;
    const prevAxis = prevMove >= 0 ? moveAxis(prevMove) : -1;
    const prevFace = prevMove >= 0 ? moveFace(prevMove) : -1;
    for (let m = 0; m < 18; m++) {
      if (prevMove >= 0 && moveAxis(m) === prevAxis) {
        if (moveFace(m) === prevFace) continue;
        if (m < prevMove) continue;
      }
      const nt = TWIST_MOVE[baseT + m];
      const nf = FLIP_MOVE[baseF + m];
      const ns = SLICE_MOVE[baseS + m];
      // Cheap heuristic first (2 lookups); full heuristic only if it passes.
      let h = TWIST_FLIP_PRUN[nt * 2048 + nf];
      const hs = SLICE_PRUN[ns];
      if (hs > h) h = hs;
      if (h > rem - 1) continue;
      const hst = SLICE_TWIST_PRUN[ns * 2187 + nt];
      if (hst > h) h = hst;
      const hsf = SLICE_FLIP_PRUN[ns * 2048 + nf];
      if (hsf > h) h = hsf;
      if (h > rem - 1) continue;
      const ot = this.twist;
      const of = this.flip;
      const os = this.slice;
      this.twist = nt;
      this.flip = nf;
      this.slice = ns;
      this.path1[depth] = m;
      this.phase1Exact(depth + 1, d1, m);
      this.twist = ot;
      this.flip = of;
      this.slice = os;
      if (this.aborted) return false;
    }
    return false;
  }

  // Try phase-2 from the current G1 node (path1 replayed). Only accepts a
  // solution strictly shorter than the current best; iterative deepening
  // finds the shortest phase-2 length for this G1 state.
  private tryPhase2(prevMove: number): void {
    this.phase2Calls++;
    const d1 = this.curD1;
    const d2cap = this.bestTotal === Infinity
      ? this.capTotal - d1
      : this.bestTotal - d1 - 1;
    if (d2cap < 0) return;
    const cp = this.scratchCp;
    const ep = this.scratchEp;
    for (let i = 0; i < 8; i++) cp[i] = this.initCp[i];
    for (let i = 0; i < 12; i++) ep[i] = this.initEp[i];
    for (let i = 0; i < this.solution1len; i++) {
      const m = this.path1[i];
      const mc = MOVE_CP[m];
      const me = MOVE_EP[m];
      for (let j = 0; j < 8; j++) this.tmpCp[j] = cp[mc[j]];
      for (let j = 0; j < 8; j++) cp[j] = this.tmpCp[j];
      for (let j = 0; j < 12; j++) this.tmpEp[j] = ep[me[j]];
      for (let j = 0; j < 12; j++) ep[j] = this.tmpEp[j];
    }
    for (let j = 0; j < 8; j++) this.tmpEp8[j] = ep[j];
    this.tmpSp[0] = ep[8] - 8;
    this.tmpSp[1] = ep[9] - 8;
    this.tmpSp[2] = ep[10] - 8;
    this.tmpSp[3] = ep[11] - 8;
    const cpi = permIndex(cp);
    const epi = permIndex(this.tmpEp8);
    const spi = permIndex(this.tmpSp);
    if (cpi === 0 && epi === 0 && spi === 0) {
      if (d1 < this.bestTotal) {
        this.bestTotal = d1;
        this.bestMoves = this.path1.slice(0, d1);
      }
      return;
    }
    const h2 = Math.max(CP_SP_PRUN[cpi * 24 + spi], EP_SP_PRUN[epi * 24 + spi]);
    for (let d2 = h2; d2 <= d2cap; d2++) {
      if (this.phase2(cpi, epi, spi, 0, d2, prevMove)) {
        const total = d1 + this.solution2len;
        if (total < this.bestTotal) {
          this.bestTotal = total;
          this.bestMoves = this.path1
            .slice(0, d1)
            .concat(this.path2.slice(0, this.solution2len));
        }
        return;
      }
      if (this.aborted) return;
    }
  }

  private phase2(cp: number, ep: number, sp: number, depth: number, maxDepth: number, prevMove: number): boolean {
    this.nodes++;
    this.phase2Nodes++;
    if (this.nodes > this.nodeBudget) { this.aborted = true; return false; }
    if (this.aborted) return false;
    if (cp === 0 && ep === 0 && sp === 0) { this.solution2len = depth; return true; }
    if (depth === maxDepth) return false;
    const rem = maxDepth - depth;
    const baseC = cp * 10;
    const baseE = ep * 10;
    const baseS = sp * 10;
    const prevAxis = prevMove >= 0 ? moveAxis(prevMove) : -1;
    const prevFace = prevMove >= 0 ? moveFace(prevMove) : -1;
    for (let mi = 0; mi < 10; mi++) {
      const m = G1_MOVES[mi];
      if (prevMove >= 0 && moveAxis(m) === prevAxis) {
        if (moveFace(m) === prevFace) continue;
        if (m < prevMove) continue;
      }
      const ncp = CP_MOVE[baseC + mi];
      const nep = EP_MOVE[baseE + mi];
      const nsp = SP_MOVE[baseS + mi];
      if (Math.max(CP_SP_PRUN[ncp * 24 + nsp], EP_SP_PRUN[nep * 24 + nsp]) > rem - 1) continue;
      this.path2[depth] = m;
      if (this.phase2(ncp, nep, nsp, depth + 1, maxDepth, m)) return true;
      if (this.aborted) return false;
    }
    return false;
  }
}

// ================= Phase-1 extra pruning tables =================
// sliceTwist (11880*2187) and sliceFlip (11880*2048): exact distance to reach
// (slice edges in slice AND twist 0) / (slice edges in slice AND flip 0).
// These make the phase-1 search orders of magnitude smaller than
// twistFlip+slice alone. Generated at startup by BFS.

export const SLICE_TWIST_PRUN = new Uint8Array(11880 * 2187);
export const SLICE_FLIP_PRUN = new Uint8Array(11880 * 2048);

export function buildPhase1ExtraTables(): { sliceTwistMax: number; sliceFlipMax: number } {
  let sliceTwistMax = 0;
  {
    const table = SLICE_TWIST_PRUN;
    table.fill(255);
    const queue = new Int32Array(11880 * 2187);
    let head = 0, tail = 0;
    table[0] = 0;
    queue[tail++] = 0;
    while (head < tail) {
      const cur = queue[head++];
      const d = table[cur];
      const sl = (cur / 2187) | 0;
      const tw = cur - sl * 2187;
      const baseS = sl * 18;
      const baseT = tw * 18;
      for (let m = 0; m < 18; m++) {
        const nxt = SLICE_MOVE[baseS + m] * 2187 + TWIST_MOVE[baseT + m];
        if (table[nxt] === 255) {
          table[nxt] = d + 1;
          if (d + 1 > sliceTwistMax) sliceTwistMax = d + 1;
          queue[tail++] = nxt;
        }
      }
    }
  }
  let sliceFlipMax = 0;
  {
    const table = SLICE_FLIP_PRUN;
    table.fill(255);
    const queue = new Int32Array(11880 * 2048);
    let head = 0, tail = 0;
    table[0] = 0;
    queue[tail++] = 0;
    while (head < tail) {
      const cur = queue[head++];
      const d = table[cur];
      const sl = (cur / 2048) | 0;
      const fl = cur - sl * 2048;
      const baseS = sl * 18;
      const baseF = fl * 18;
      for (let m = 0; m < 18; m++) {
        const nxt = SLICE_MOVE[baseS + m] * 2048 + FLIP_MOVE[baseF + m];
        if (table[nxt] === 255) {
          table[nxt] = d + 1;
          if (d + 1 > sliceFlipMax) sliceFlipMax = d + 1;
          queue[tail++] = nxt;
        }
      }
    }
  }
  return { sliceTwistMax, sliceFlipMax };
}

// Phase-1 heuristic: max of all four tables (all are exact distances to a
// necessary condition for being in G1, hence valid lower bounds).
export function phase1Heuristic(twist: number, flip: number, slice: number): number {
  let h = TWIST_FLIP_PRUN[twist * 2048 + flip];
  const s = SLICE_PRUN[slice];
  if (s > h) h = s;
  const st = SLICE_TWIST_PRUN[slice * 2187 + twist];
  if (st > h) h = st;
  const sf = SLICE_FLIP_PRUN[slice * 2048 + flip];
  if (sf > h) h = sf;
  return h;
}

// ================= main: /input -> /output =================
// Reads /input/i001..i010/cube.txt (54-letter facelet strings), solves each
// cube, writes /output/<id>/solution.txt (space-separated moves, no trailing
// newline, <= 1024 bytes). Deterministic: fixed node budgets, fixed move
// order, no clock reads, no randomness.

const IDS = ["i001", "i002", "i003", "i004", "i005", "i006", "i007", "i008", "i009", "i010"];

export function main(): void {
  buildCoordMoveTables();
  buildPruningTables();
  buildPhase1ExtraTables();
  const solver = new TwoPhaseSolver();
  for (const id of IDS) {
    const facelets = fs
      .readFileSync(path.join(process.env.MAKEFUN_INPUT_DIR ?? "/input", id, "cube.txt"), "utf8")
      .trim();
    let res = solver.solveFacelets(facelets, { nodeBudget: 2500000, maxD1: 13, seedTotal: 22 });
    if (!res.moves) {
      // Extremely unlikely safety net: one retry with a much larger budget.
      res = solver.solveFacelets(facelets, {
        nodeBudget: 5000000, maxD1: 14, seedTotal: 24,
        fallbackTotal: 26, fallbackBudget: 20000000,
      });
    }
    if (!res.moves) throw new Error("no solution found for " + id);
    const outDir = path.join(process.env.MAKEFUN_OUTPUT_DIR ?? "/output", id);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, "solution.txt"), movesToString(res.moves), "utf8");
  }
}

const isMain =
  typeof process !== "undefined" &&
  process.argv[1] != null &&
  process.argv[1].endsWith("/main.ts");
if (isMain) main();
