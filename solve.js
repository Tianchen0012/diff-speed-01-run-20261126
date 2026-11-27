// solve.js — a faster drop-in for makefun-diff 1.0.0 (diff-speed-01-run-20261126).
//
// run(input) returns, for { old, new }, exactly the patch makefun-diff 1.0.0
// returns: the common prefix of lines is kept, then the common suffix of the
// lines left; between them Myers's greedy search from the first lines, which
// keeps on each diagonal the path reaching furthest into the old text and,
// when a deletion and an insertion reach the same point, the deletion's,
// never moves past either text's end, prunes no edge diagonal, and follows
// every run of lines equal in both as far as it goes; the first path to reach
// both ends is the script. The patch is the makefun-diff/1 header, then one
// hunk per group of change runs at most 6 kept lines apart, each hunk showing
// up to 3 kept lines before and after each run, deletions before insertions,
// and a "%" line after a line that ends its text with no newline.
//
// How this one is faster than the house baseline (which keeps a linked list
// of path components per diagonal and allocates several objects per diagonal
// visited): lines are interned once to small integer ids, so every comparison
// in the search is an integer comparison; the search itself is one forward
// Myers pass over a single flat Int32Array that holds every level's furthest
// x (level d lives at [d*d, d*d + 2d], so no per-level allocation and no
// per-diagonal object at all); the edit script is then recovered by walking
// that table backwards with the same tie-break the forward pass used. The
// only allocations per case are the two id arrays and the patch strings.
//
// Deterministic: no clock, no randomness, no environment reads; the same
// input always yields the same output bytes.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/** Lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** Interning tables, shared across the set's cases: one id per distinct line. */
const nlIds = new Map(); // part -> id, for lines that end with "\n"
const bareIds = new Map(); // part -> id, for a last line with no "\n"
let nextId = 0;

/**
 * The furthest-x table of the forward search. Level d occupies
 * [d*d, d*d + 2d]; entry d*d + k + d is the furthest old-line count reached
 * on diagonal k after d edits, or -1 when that diagonal is unreachable.
 * Grown as the search deepens, and reused across cases.
 */
let vs = new Int32Array(1 << 20);
function vsEnsure(d) {
  const need = (d + 1) * (d + 1);
  if (need <= vs.length) return;
  let cap = vs.length;
  while (cap < need) cap <<= 1;
  const grown = new Int32Array(cap);
  grown.set(vs);
  vs = grown;
}

/** The ids of a text's lines, in order (line i is parts[i]; line i ends with "\n" iff i < parts.length - 1). */
function lineIds(parts) {
  const last = parts.length - 1;
  const n = parts[last] === '' ? last : parts.length;
  const ids = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const part = parts[i];
    if (i < last) {
      let id = nlIds.get(part);
      if (id === undefined) {
        id = nextId++;
        nlIds.set(part, id);
      }
      ids[i] = id;
    } else {
      let id = bareIds.get(part);
      if (id === undefined) {
        id = nextId++;
        bareIds.set(part, id);
      }
      ids[i] = id;
    }
  }
  return ids;
}

/**
 * The edit script of a into b as runs [kind, count] (kind KEEP/DEL/INS),
 * by the rule in the header. a and b are the middle slices after the
 * common prefix and suffix have been trimmed, so a[0] !== b[0] and
 * a[a.length - 1] !== b[b.length - 1] unless one side is empty.
 */
function diffRuns(a, b) {
  const N = a.length;
  const M = b.length;
  if (N === 0) return M === 0 ? [] : [[INS, M]];
  if (M === 0) return [[DEL, N]];

  // ---- forward Myers, recording every level's furthest x -----------------
  // V is the table, held in a local so the hot loop below reads it from a
  // register; vsEnsure can regrow the table, so it is re-taken after it.
  let V = vs;
  let x = 0;
  while (x < N && x < M && a[x] === b[x]) x++;
  V[0] = x;
  let D = 0;
  if (x < N || x < M) {
    D = -1;
    search: for (let d = 1; ; d++) {
      vsEnsure(d);
      V = vs;
      const base = d * d;
      const pb = (d - 1) * (d - 1);
      // Diagonal k = -d: only an insertion can reach it, from diagonal -d+1.
      {
        const xq = V[pb];
        if (xq >= 0 && xq + d - 1 < M) {
          let xx = xq;
          let y = xx + d;
          while (xx < N && y < M && a[xx] === b[y]) {
            xx++;
            y++;
          }
          V[base] = xx;
          if (xx >= N && y >= M) {
            D = d;
            break search;
          }
        } else {
          V[base] = -1;
        }
      }
      // Interior diagonals: both a deletion (from k-1) and an insertion
      // (from k+1) are in range; the deletion wins ties, as the rule says.
      let iDel = pb;
      let iIns = pb + 2;
      let iw = base + 2;
      for (let k = -d + 2; k <= d - 2; k += 2, iDel += 2, iIns += 2, iw += 2) {
        const xp = V[iDel];
        const xq = V[iIns];
        const xd = xp >= 0 && xp < N ? xp + 1 : -2;
        const xi = xq >= 0 && xq - k - 1 < M ? xq : -2;
        if (xd === -2 && xi === -2) {
          V[iw] = -1;
          continue;
        }
        let xx = xd >= xi ? xd : xi;
        let y = xx - k;
        while (xx < N && y < M && a[xx] === b[y]) {
          xx++;
          y++;
        }
        V[iw] = xx;
        if (xx >= N && y >= M) {
          D = d;
          break search;
        }
      }
      // Diagonal k = d: only a deletion can reach it, from diagonal d-1.
      {
        const xp = V[pb + 2 * d - 2];
        if (xp >= 0 && xp < N) {
          let xx = xp + 1;
          let y = xx - d;
          while (xx < N && y < M && a[xx] === b[y]) {
            xx++;
            y++;
          }
          V[base + 2 * d] = xx;
          if (xx >= N && y >= M) {
            D = d;
            break search;
          }
        } else {
          V[base + 2 * d] = -1;
        }
      }
    }
  }

  // ---- walk the table backwards to recover the script --------------------
  const rev = [];
  x = N;
  let y = M;
  for (let d = D; d >= 1; d--) {
    const pb = (d - 1) * (d - 1);
    const k = x - y;
    const xp = k > -d ? V[pb + k + d - 2] : -1;
    const xq = k < d ? V[pb + k + d] : -1;
    const canDel = xp >= 0 && xp < N;
    const canIns = xq >= 0 && xq - k - 1 < M;
    // The same choice the forward pass made on this diagonal.
    const del = canDel && (!canIns || xp + 1 >= xq);
    let xs;
    let px;
    let py;
    if (del) {
      xs = xp + 1;
      px = xp;
      py = xp - k + 1;
    } else {
      xs = xq;
      px = xq;
      py = xq - k - 1;
    }
    const keep = x - xs;
    if (keep > 0) rev.push([KEEP, keep]);
    rev.push([del ? DEL : INS, 1]);
    x = px;
    y = py;
  }
  if (x > 0) rev.push([KEEP, x]);
  rev.reverse();
  const runs = [];
  for (let i = 0; i < rev.length; i++) {
    const kind = rev[i][0];
    const count = rev[i][1];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, part, hasNL) {
  return hasNL ? op + part + '\n' : op + part + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldParts = input.old.split('\n');
  const newParts = input.new.split('\n');
  const n = oldParts[oldParts.length - 1] === '' ? oldParts.length - 1 : oldParts.length;
  const m = newParts[newParts.length - 1] === '' ? newParts.length - 1 : newParts.length;
  const A = lineIds(oldParts);
  const B = lineIds(newParts);

  // The common prefix, then the common suffix of what is left.
  let pre = 0;
  while (pre < n && pre < m && A[pre] === B[pre]) pre++;
  let suf = 0;
  while (suf < n - pre && suf < m - pre && A[n - 1 - suf] === B[m - 1 - suf]) suf++;

  const runs = [];
  if (pre > 0) runs.push([KEEP, pre]);
  const mid = diffRuns(A.subarray(pre, n - suf), B.subarray(pre, m - suf));
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suf > 0) runs.push([KEEP, suf]);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const kind = runs[i][0];
    const count = runs[i][1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DEL) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const oldLast = oldParts.length - 1;
  const newLast = newParts.length - 1;
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(written('=', oldParts[at], at < oldLast));
      for (let i = 0; i < c.dels; i++) out.push(written('-', oldParts[c.o + i], c.o + i < oldLast));
      for (let i = 0; i < c.ins; i++) out.push(written('+', newParts[c.p + i], c.p + i < newLast));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', oldParts[at], at < oldLast));
  }
  return out.join('');
}
