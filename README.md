[![diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Tianchen0012/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Tianchen0012/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-speed-01-run-20261126

A faster drop-in for makefun-diff 1.0.0: `solve.js` returns, for each case's
`{ old, new }`, exactly the patch makefun-diff 1.0.0 returns, as one JSON
string. `main.ts` reads the cases from `/input/cases.json`, answers each with
`run`, and writes `/output/answers.json`.

How it is faster: lines are interned once to integer ids, so the search
compares integers; the Myers search is one forward pass over a single flat
`Int32Array` holding every level's furthest x (no object per diagonal); the
edit script is recovered by walking that table backwards with the same
tie-break (a deletion wins when it reaches as far as an insertion).

Entry for the make.fun bounty
[diff-speed-01-run-20261126](https://make.fun/bounty/diff-speed-01-run-20261126).
