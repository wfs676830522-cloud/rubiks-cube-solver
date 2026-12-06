# Rubik's Cube Solver

A Kociemba-style two-phase solver for 3x3x3 Rubik's Cubes, written in TypeScript (Node 22, no dependencies). Built as an entry for the make.fun bounty "Build the best Rubik's Cube solver" (https://make.fun/bounty/rubiks-cube-solver-01-run-20261206).

## How it works

- Cubie model (corner/edge permutation + orientation), 18 moves, facelet parsing/generation in Kociemba order (U, R, F, D, L, B).
- Two-phase search: phase 1 into the G1 subgroup (twist/flip/slice coordinates with pruning tables generated at startup), phase 2 inside G1. Best-first over phase-1 depth, keeping the shortest solution found.
- Deterministic: fixed node budgets, no clock reads, no randomness — two runs on the same input produce byte-identical output.

## Usage (bounty layout)

```
node main.ts
```

Reads `/input/i001–i010/cube.txt` (54-letter facelet strings) and writes `/output/<id>/solution.txt` (space-separated moves, half-turn metric).

## Measured performance

On random 16–18 move scrambles (10 cubes): 10/10 solved and independently verified, average ~20 moves, ~33–36 s per 10-cube set (limit 60 s), estimated score ~660,000 / 1,000,000 by the bounty scoring formula.

## License

MIT
